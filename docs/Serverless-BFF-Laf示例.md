# Serverless BFF —— Laf 云函数示例(v3 智能体场景)

> 本文档把 v3 现在由 `vite.config.js` 承担的开发代理逻辑,改写成可在 **Sealos Laf** 上部署的云函数 BFF。
> 用途:客户有云底座(私有 Sealos / 公有云 Laf)时,用这套替代"仅开发环境可用"的 vite proxy,
> 实现生产可用的:密钥注入 + SSE 流式 + 文件上传三通道。

---

## 1. 它替换掉什么

对照 `vite.config.js` 的两条代理规则:

| v3 前端请求 | vite proxy 现在做的事 | Laf 函数做的事 |
|---|---|---|
| `POST /api/fastgpt/chat/completions` | 改写路径 + 注入密钥 | 转发 + 注入密钥 + **SSE 流式直通** |
| `POST /api/core/chat/file/presignChatFilePostUrl` | 透传 + 注入密钥 | 转发 + 注入密钥 + **存储地址重写** |

前端代码**一行不用改**:请求仍然发向"当前域名下的 `/api/fastgpt/*`",只是这个域名从 Vite dev server 变成 Laf 函数网关。

---

## 2. 部署步骤(Sealos 上)

1. 打开 Sealos 云平台 → 应用市场 → 安装 **Laf**(或直接用已开通的 Laf 应用)。
2. 在 Laf 控制台创建应用,进入"函数"页。
3. 新建云函数,名字建议 `bff`,粘贴第 3 节代码,保存发布。
4. 在"设置 → 环境变量"里配置:

| 环境变量 | 示例值 | 说明 |
|---|---|---|
| `FASTGPT_BASE_URL` | `http://fastgpt:3000` | 内网 FastGPT 地址;云底座里可填服务名 |
| `FASTGPT_API_KEY` | `fastgpt-xxxx` | 真实密钥,只存在于服务端 |
| `REWRITE_STORAGE_HOST` | `https://bff.xxx.com/upload-proxy` | 可选:存储地址重写,见第 5 节 |

5. 在 Laf 的"HTTP 触发/路由"中配置两条路径映射(平台具体入口以当前 Laf 版本为准):

```
POST /api/fastgpt/chat/completions        → 函数 bff
POST /api/core/chat/file/presignChatFilePostUrl → 函数 bff
```

> 若 Laf 版本不支持自定义路径映射,可用单函数入口:把前端 baseUrl 指向 `https://<app>.laf.dev/bff`,函数内按 `url.pathname` 分发(代码已内置该逻辑)。

---

## 3. 云函数完整代码

```ts
// Laf 云函数:BFF —— v3 智能体三通道
// 依赖:无(纯 fetch,零 npm 包)

import cloud from '@lafjs/cloud';

const UPSTREAM_BASE = (process.env.FASTGPT_BASE_URL || 'https://cloud.fastgpt.cn').replace(/\/$/, '');
const UPSTREAM_KEY = process.env.FASTGPT_API_KEY || '';

export default async function (ctx: FunctionContext) {
  const url = new URL(ctx.request.url);
  const path = url.pathname;
  const method = ctx.method || 'GET';

  // —— ① 路径映射:前端请求路径 → 上游 FastGPT 路径 ——
  const routeMap: Record<string, string> = {
    '/api/fastgpt/chat/completions': '/api/v1/chat/completions',
    '/api/core/chat/file/presignChatFilePostUrl': '/api/core/chat/file/presignChatFilePostUrl'
  };
  const upstreamPath = routeMap[path] || path;

  // —— ② 组装上游请求:保留请求体,注入密钥 ——
  const headers = new Headers(ctx.headers || {});
  if (UPSTREAM_KEY) headers.set('Authorization', `Bearer ${UPSTREAM_KEY}`);
  headers.set('Host', new URL(UPSTREAM_BASE).host);   // 内网集群走服务名时按需保留

  const upstreamRes = await fetch(`${UPSTREAM_BASE}${upstreamPath}`, {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : ctx.body,
    duplex: 'half'
  });

  // —— ③ presign 响应:重写对象存储地址(本地化关键) ——
  if (upstreamPath.includes('/presignChatFilePostUrl')) {
    const raw = await upstreamRes.text();
    const rewritten = rewriteStorageHost(raw, url.origin);
    ctx.status = upstreamRes.status;
    ctx.headers = { 'content-type': upstreamRes.headers.get('content-type') || 'application/json' };
    ctx.body = rewritten;
    return;
  }

  // —— ④ 其余(含 chat/completions):流式透传,绝不禁缓冲 ——
  ctx.status = upstreamRes.status;
  const passHeaders = ['content-type', 'content-encoding', 'cache-control', 'x-request-id', 'x-ratelimit-*'];
  ctx.headers = Object.fromEntries(
    [...upstreamRes.headers].filter(([k]) => passHeaders.some(p => k.toLowerCase().startsWith(p.toLowerCase())))
  );
  ctx.body = upstreamRes.body;   // SSE 流直通:上游吐一个字,浏览器收一个字
}

// —— ⑤ 存储地址重写:把 presign 返回的内网 MinIO 地址改成浏览器可达地址 ——
function rewriteStorageHost(body: string, bffOrigin: string): string {
  const host = process.env.REWRITE_STORAGE_HOST;
  if (!host) return body;                       // 未配置则不重写(Sealos 存储有公网地址时直接可用)
  try {
    const data = JSON.parse(body);
    const rewrite = (u?: string) => {
      if (!u || !u.startsWith('http')) return u;
      return `${host}?target=${encodeURIComponent(u)}`;   // 改走 BFF 中转
    };
    if (data?.data?.url) data.data.url = rewrite(data.data.url);
    if (data?.data?.previewUrl) data.data.previewUrl = rewrite(data.data.previewUrl);
    return JSON.stringify(data);
  } catch {
    return body;
  }
}
```

配套:存储中转函数(可选,当存储地址完全内网不可达时,浏览器把文件 PUT 给 BFF,BFF 再转 PUT 给真实存储):

```ts
// Laf 云函数:upload-proxy —— 浏览器 PUT 到这里,BFF 转 PUT 到真实对象存储
export default async function (ctx: FunctionContext) {
  const target = new URL(ctx.request.url).searchParams.get('target');
  if (!target) { ctx.status = 400; ctx.body = 'missing target'; return; }

  const upstream = await fetch(target, {
    method: 'PUT',
    headers: {
      'content-type': (ctx.headers as any)['content-type'] || 'application/octet-stream'
    },
    body: ctx.body,
    duplex: 'half'
  });
  ctx.status = upstream.status;
  ctx.body = '';
}
```

---

## 4. 前端如何切换过去(v3,3 行代码)

v3 的配置中心支持运行时覆盖(`src/services/fastgpt/config-loader.ts` 的 `setFastGPTConfig`),
无需改任何页面代码。在应用启动处(如 `main.ts` 或 `App.vue`)加:

```ts
import { setFastGPTConfig } from './services/fastgpt/config-loader';

// 生产:切到 Laf BFF(路径与 vite 代理完全一致,前端其他代码零感知)
if (import.meta.env.PROD) {
  const bffOrigin = import.meta.env.VITE_BFF_ORIGIN || window.location.origin;
  setFastGPTConfig('FASTGPT_CONFIG', { baseUrl: bffOrigin });
  setFastGPTConfig('FASTGPT_DOCUMENT_PARSE_CONFIG', { baseUrl: bffOrigin });
  setFastGPTConfig('FASTGPT_DOCUMENT_METADATA_CONFIG', { baseUrl: bffOrigin });
  setFastGPTConfig('FASTGPT_AI_ANNOTATION_CONFIG', { baseUrl: bffOrigin });
  setFastGPTConfig('FASTGPT_AUDIT_REVIEW_CONFIG', { baseUrl: bffOrigin });
  setFastGPTConfig('FASTGPT_SCENE_AGENT_CONFIG', { baseUrl: bffOrigin });
}
```

要点:

- `baseUrl` 只影响 `config.baseUrl + config.path` 拼接,6 个智能体配置的 `path` 保持不变;
- 6 个配置的 `appId` 保持原值,无需动;
- 开发环境(`import.meta.env.DEV`)继续走 vite proxy,行为不变。

---

## 5. 三个通道的处理说明

| 通道 | 处理方式 | 为什么 |
|---|---|---|
| 聊天 SSE(`chat/completions`) | `ctx.body = upstream.body` 流式直通 | 上游流式返回,函数不做任何缓冲;若平台强制缓冲,打字机效果会消失 |
| 预签名(`presignChatFilePostUrl`) | 转发 + 注入密钥 | 拿签名这个动作本身必须带密钥,浏览器不能直接做 |
| 文件直传(`PUT signed.url`) | 默认直传;内网不可达时开 `REWRITE_STORAGE_HOST` 走中转 | 浏览器直传最省资源;但本地化时存储地址常为内网 IP,浏览器无法访问 |

**SSE 流式与超时提醒:**

- FastGPT 工作流(文档解析、审核)可能跑数分钟;Laf 函数默认超时与内存上限在控制台可调,长任务请调大超时;
- 若平台对单函数响应有缓冲,可改为"函数轮询 + 前端重连"兜底,但优先用流式直通。

---

## 6. 与"本地化"两种客户形态的对应

| 客户形态 | 中间层方案 | 本示例适用性 |
|---|---|---|
| 单机内网(一台服务器) | Nginx 反代(见架构评审文档) | 不用 Laf,杀鸡不用牛刀 |
| 有云底座(私有 Sealos / K8s) | **Laf 云函数 BFF** | ✅ 本示例直接可用 |
| 无自建服务器 | Laf 公有云(cloud.laf.dev) | ✅ 本示例直接可用 |

---

## 7. 遗留注意事项

- [ ] 上线前在 Laf 控制台确认:函数超时上限、流式响应支持、路由映射配置方式(不同 Laf 版本入口不同);
- [ ] `FASTGPT_API_KEY` 只放环境变量,严禁写进函数代码或前端;
- [ ] 限流:在 Laf 网关或函数内按 IP 做简单限流(生产多人使用时必须);
- [ ] 审计:Laf 自带调用日志,如需业务审计(谁、何时、调了哪个智能体)可在函数内补一行结构化日志;
- [ ] 直传通道若走中转,注意 Laf 函数请求体大小上限与内存(大文件可改分片)。
