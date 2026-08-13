// FastGPT 真实 AI 冒烟测试：只读取环境变量，不把密钥写入仓库或输出日志。

const DEFAULT_APPS = {
  chat: '6a4f4746aebdf656a81e7e4a',
  annotation: '6a703a672cd48dc6df8d3374',
  metadata: '6a703a672cd48dc6df8d3374',
  audit: '6a71895979d0eaf9ea6c1e69',
  reportEdit: '6a4f4746aebdf656a81e7e4a'
};

const apiKey = process.env.FASTGPT_API_KEY || '';
const baseUrl = (process.env.FASTGPT_SMOKE_BASE_URL || process.env.FASTGPT_BASE_URL || 'https://cloud.fastgpt.cn').replace(/\/$/, '');
const path = process.env.FASTGPT_SMOKE_PATH || '/api/v1/chat/completions';
const timeoutMs = Number(process.env.FASTGPT_SMOKE_TIMEOUT_MS || 45_000);
const selectedCases = (process.env.FASTGPT_SMOKE_CASES || 'chat,audit,annotation,metadata,report-edit')
  .split(',')
  .map(value => value.trim())
  .filter(Boolean);

if (!apiKey) {
  console.warn('跳过真实 FastGPT AI 冒烟测试：未设置 FASTGPT_API_KEY。');
  console.warn('需要执行时：FASTGPT_API_KEY=你的Key npm run test:ai --prefix v3');
  if (process.env.FASTGPT_SMOKE_REQUIRED === '1') process.exitCode = 1;
} else {
  await runSmokeTests();
}

async function runSmokeTests() {
  const cases = {
    chat: () => runCase('chat', appId('chat'), '请根据以下融资快照摘要，列出一个需要人工复核的风险点。\n融资总额：12800 万元；加权成本率：4.35%；未来 90 天到期本金：1800 万元。'),
    audit: () => runCase('audit', appId('audit'), JSON.stringify({
      documentId: 'smoke-audit-document',
      filename: '申请辅助审核冒烟材料.docx',
      target: 'audit',
      sections: [{ sectionId: 'basic-info', text: '借款主体：甲公司。申请金额：1000万元。请判断是否存在明显缺失项，并返回人工复核建议。' }]
    })),
    annotation: () => runCase('annotation', appId('annotation'), JSON.stringify({
      filename: '融资台账冒烟材料.xlsx',
      sheetName: '融资台账',
      columns: ['业务单位', '金融机构名称', '融资金额', '利率', '到期日'],
      sampleRows: [['甲公司', '测试银行', '1000万元', '4.2%', '2026-12-31']]
    })),
    metadata: () => runCase('metadata', appId('metadata'), JSON.stringify({
      type: 'document_metadata',
      action: 'extract_document_metadata',
      documentId: 'smoke-metadata-document',
      filename: '申请辅助审核冒烟材料.docx',
      target: 'audit',
      sections: [{
        sectionId: 'basic-info',
        titlePath: ['基本信息'],
        pageRange: [1],
        text: '借款主体：甲公司。申请金额：1000万元。'
      }]
    })),
    'report-edit': () => runCase('report-edit', appId('reportEdit'), JSON.stringify({
      action: 'edit_financing_report',
      instruction: '把利率风险写得更保守，并保留所有业务数字。',
      currentReport: '当前存量融资 12800 万元，加权平均成本率 4.35%。',
      context: { source: 'v3-ai-smoke', snapshotId: 'smoke-report-snapshot' }
    }))
  };

  const unknownCases = selectedCases.filter(name => !cases[name]);
  if (unknownCases.length) throw new Error(`未知 AI 测试场景：${unknownCases.join(', ')}`);
  if (!selectedCases.length) throw new Error('没有选择 AI 测试场景');

  let failed = 0;
  for (const name of selectedCases) {
    try {
      const result = await cases[name]();
      console.log(`PASS ${name}: HTTP ${result.status}，收到 ${result.answerLength} 个 AI 字符，${result.eventCount} 个事件`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${name}: ${errorMessage(error)}`);
    }
  }

  if (failed) {
    process.exitCode = 1;
    console.error(`AI 冒烟测试失败：${failed}/${selectedCases.length}`);
    return;
  }
  console.log(`AI 冒烟测试通过：${selectedCases.length}/${selectedCases.length}`);
}

async function runCase(name, appIdValue, content) {
  if (!appIdValue) throw new Error(`${name} 缺少 appId`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        chatId: `ai-smoke-${name}-${Date.now()}`,
        appId: appIdValue,
        stream: true,
        detail: true,
        messages: [{ role: 'user', content }],
        variables: { source: 'v3-ai-smoke', scenario: name }
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status}${body ? `：${body.slice(0, 240)}` : ''}`);
    }
    const streamResult = await readSseResponse(response);
    if (!streamResult.answerLength && !streamResult.hasStructuredEvent) {
      throw new Error('响应没有可识别的 AI 文本或结构化事件');
    }
    return { status: response.status, ...streamResult };
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`请求超时（${timeoutMs}ms）`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readSseResponse(response) {
  if (!response.body) throw new Error('响应没有 stream body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer = '';
  let eventCount = 0;
  let hasStructuredEvent = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const parsed = parseDataLine(line);
        if (!parsed) continue;
        eventCount += 1;
        if (isRecord(parsed)) {
          const delta = parsed.choices?.[0]?.delta?.content;
          if (typeof delta === 'string') answer += delta;
          hasStructuredEvent ||= Boolean(parsed.responseData || parsed.data || parsed.result || parsed.schema);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  const final = parseDataLine(buffer);
  if (final) {
    eventCount += 1;
    if (isRecord(final)) {
      const delta = final.choices?.[0]?.delta?.content;
      if (typeof delta === 'string') answer += delta;
      hasStructuredEvent ||= Boolean(final.responseData || final.data || final.result || final.schema);
    }
  }
  return { answerLength: answer.length, eventCount, hasStructuredEvent };
}

function parseDataLine(line) {
  const value = String(line || '').trim();
  if (!value.startsWith('data:')) return null;
  const payload = value.slice(5).trim();
  if (!payload || payload === '[DONE]') return null;
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

function appId(name) {
  return process.env[`FASTGPT_${name.toUpperCase()}_APP_ID`] || DEFAULT_APPS[name] || '';
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error || '未知错误');
}
