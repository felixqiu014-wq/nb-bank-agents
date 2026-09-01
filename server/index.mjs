// v3 微后端:BFF 数据回写服务
// 职责:接收 FastGPT 工作流回调(AI 算出的数值),存库,供前端轮询/SSE 实时取回
// 零依赖:仅用 Node 原生 http,node >= 18 直接运行,客户本地化部署最容易
//
// 启动:node server/index.mjs
// 端口:环境变量 PORT,默认 8787;回调校验:环境变量 CALLBACK_TOKEN(可选)

import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8787);
const TOKEN = process.env.CALLBACK_TOKEN || ''; // 空则不校验(仅内网开发用)
const FASTGPT_BASE_URL = (process.env.FASTGPT_BASE_URL || 'https://cloud.fastgpt.cn').replace(/\/$/, '');
const FASTGPT_API_KEY = process.env.FASTGPT_API_KEY || '';
const FASTGPT_CHAT_PATH = '/api/v1/chat/completions';
const FASTGPT_PRESIGN_PATH = '/api/core/chat/file/presignChatFilePostUrl';

// ---------- 存储:JSON 文件(生产可换 SQLite/数据库) ----------
const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));
const DATA_FILE = `${DATA_DIR}state.json`;

function loadDb() {
  if (!existsSync(DATA_FILE)) return { records: {} };
  try { return JSON.parse(readFileSync(DATA_FILE, 'utf8')); } catch { return { records: {} }; }
}
function saveDb() { mkdirSync(DATA_DIR, { recursive: true }); writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
const db = loadDb();

// ---------- SSE 订阅者 ----------
const subscribers = new Map(); // chatId -> Set<res>

function broadcast(chatId) {
  const payload = JSON.stringify({ chatId, state: db.records[chatId] || null });
  const set = subscribers.get(chatId);
  if (!set) return;
  for (const res of set) res.write(`data: ${payload}\n\n`);
}

// ---------- 工具函数 ----------
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 2 * 1024 * 1024) { reject(new Error('body too large')); req.destroy(); } });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}
function sendJson(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

/**
 * 生产环境 FastGPT 代理：前端始终请求当前域名 /api/fastgpt/*，密钥只在服务端注入。
 * response.body 直接 pipe，保留 FastGPT 的 SSE 分片与结束事件，不把流读取成 JSON。
 */
async function proxyFastGPT(req, res, upstreamPath) {
  if (!FASTGPT_API_KEY) return sendJson(res, 503, { error: 'FASTGPT_API_KEY 未配置' });
  const body = await readBody(req);
  const headers = { 'Content-Type': req.headers['content-type'] || 'application/json', Authorization: `Bearer ${FASTGPT_API_KEY}` };
  const upstream = await fetch(`${FASTGPT_BASE_URL}${upstreamPath}`, {
    method: req.method,
    headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body
  });
  res.writeHead(upstream.status, {
    'content-type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
    'cache-control': upstream.headers.get('cache-control') || 'no-cache',
    connection: 'keep-alive'
  });
  if (!upstream.body) {
    res.end();
    return;
  }
  for await (const chunk of upstream.body) res.write(Buffer.from(chunk));
  res.end();
}

// ---------- 路由 ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const { pathname } = url;
  const method = req.method;

  try {
    // 健康检查
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, records: Object.keys(db.records).length });
    }

    // ① 前端 AI 代理：聊天、审核、文档解析、字段标注共用 chat-completions 入口。
    if (method === 'POST' && pathname === '/api/fastgpt/chat/completions') {
      return proxyFastGPT(req, res, FASTGPT_CHAT_PATH);
    }
    // ② 前端文件上传预签名代理；拿到 signed URL 后由浏览器直传文件，不经过本服务。
    if (method === 'POST' && pathname === '/api/core/chat/file/presignChatFilePostUrl') {
      return proxyFastGPT(req, res, FASTGPT_PRESIGN_PATH);
    }

    // ③ FastGPT 工作流回调:AI 把算出的数值写进来
    //    工作流 HTTP 节点:POST http://<本服务>/api/callback/fastgpt
    //    body: { chatId: "会话ID", token?: "回调令牌", updates: { 建议额度: "500万", 风险等级: "中" } }
    if (method === 'POST' && pathname === '/api/callback/fastgpt') {
      const body = JSON.parse(await readBody(req));
      if (TOKEN && body.token !== TOKEN) return sendJson(res, 401, { error: 'invalid token' });
      const { chatId, updates } = body;
      if (!chatId || typeof updates !== 'object') return sendJson(res, 400, { error: 'need chatId and updates' });

      db.records[chatId] = { ...(db.records[chatId] || {}), ...updates, updatedAt: new Date().toISOString() };
      saveDb();
      broadcast(chatId); // 推送所有订阅该会话的前端
      return sendJson(res, 200, { ok: true, state: db.records[chatId] });
    }

    // ④ 前端轮询:取某会话的最新状态
    if (method === 'GET' && pathname.startsWith('/api/state/')) {
      const chatId = decodeURIComponent(pathname.slice('/api/state/'.length));
      return sendJson(res, 200, { chatId, state: db.records[chatId] || null });
    }

    // ⑤ 前端 SSE 实时订阅:AI 一回调,页面立即收到
    if (method === 'GET' && pathname.startsWith('/api/events/')) {
      const chatId = decodeURIComponent(pathname.slice('/api/events/'.length));
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive'
      });
      res.write(`data: ${JSON.stringify({ chatId, state: db.records[chatId] || null })}\n\n`);
      if (!subscribers.has(chatId)) subscribers.set(chatId, new Set());
      subscribers.get(chatId).add(res);
      req.on('close', () => { subscribers.get(chatId)?.delete(res); });
      return; // 长连接,不结束响应
    }

    sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    sendJson(res, 500, { error: String(e?.message || e) });
  }
});

server.listen(PORT, () => {
  console.log(`✅ v3 微后端已启动: http://127.0.0.1:${PORT}`);
  console.log(`   FastGPT 回调: POST /api/callback/fastgpt`);
  console.log(`   前端查询:    GET  /api/state/:chatId`);
  console.log(`   前端实时:    GET  /api/events/:chatId (SSE)`);
  console.log(`   数据文件:    ${DATA_FILE}`);
});
