# v3 微后端 —— FastGPT 数值回写服务

> 零依赖 Node 服务,实现"FastGPT 修改前端数值"的完整链路:
> FastGPT 工作流算出数值 → HTTP 回调写入微后端 → 前端轮询/SSE 实时拿到 → 页面更新。
> 已实测通过(见文末验证记录)。

## 启动

```bash
cd v3
node server/index.mjs          # 默认 127.0.0.1:8787
PORT=8787 CALLBACK_TOKEN=xxx node server/index.mjs   # 生产建议带回调令牌
```

## API 一览

| 方法 | 路径 | 用途 | 调用方 |
|---|---|---|---|
| POST | `/api/callback/fastgpt` | 写入/更新会话状态 | **FastGPT 工作流 HTTP 节点** |
| GET | `/api/state/:chatId` | 查询会话最新状态 | 前端(轮询) |
| GET | `/api/events/:chatId` | SSE 实时订阅,回调即推 | 前端(实时) |
| GET | `/api/health` | 健康检查 | 运维 |

回调请求体:

```json
{
  "chatId": "demo-001",
  "token": "可选,与 CALLBACK_TOKEN 一致才接受",
  "updates": { "建议额度": "500万", "风险等级": "中", "通过率": 0.87 }
}
```

数据落盘:`v3/data/state.json`(生产可换 SQLite/数据库)。

## 一、FastGPT 工作流侧对接(2 步)

1. **前端调 FastGPT 时把会话 ID 传给工作流**:

```ts
await chatWithFastGPT({
  configKey: 'FASTGPT_SCENE_AGENT_CONFIG',
  variables: { chatId: 'demo-001' }   // 工作流用全局变量引用
});
```

2. **工作流里加"HTTP 请求"节点**,放在 AI 节点之后,把 AI 算出的结果 POST 给微后端:

```
URL:  http://<微后端地址>:8787/api/callback/fastgpt
方法: POST
Body: {
  "chatId": "{{全局变量.chatId}}",
  "updates": {
    "建议额度": "{{AI节点.建议额度}}",
    "风险等级": "{{AI节点.风险等级}}"
  }
}
```

> 节点字段名以 FastGPT 实际版本的 HTTP 节点配置为准;要点是:AI 节点输出结构化结果 → HTTP 节点转发 → 微后端落库 → 前端收到。

## 二、v3 前端接入(composable,轮询 + SSE 双通道)

`src/composables/useAiState.ts`:

```ts
import { ref, onUnmounted } from 'vue';

/** 订阅微后端里的 AI 会话状态;数值一变,页面自动更新 */
export function useAiState(chatId: string, baseUrl = 'http://127.0.0.1:8787') {
  const state = ref<Record<string, unknown> | null>(null);

  // 实时通道:AI 回调瞬间推送到页面
  let es: EventSource | null = null;
  function connect() {
    es?.close();
    es = new EventSource(`${baseUrl}/api/events/${chatId}`);
    es.onmessage = e => { state.value = JSON.parse(e.data).state; };
  }

  // 兜底通道:轮询(SSE 被代理掐断时可用)
  async function poll() {
    const r = await fetch(`${baseUrl}/api/state/${chatId}`);
    state.value = (await r.json()).state;
  }

  connect();
  onUnmounted(() => es?.close());
  return { state, connect, poll };
}
```

页面用法(示例):

```vue
<script setup lang="ts">
import { useAiState } from '../composables/useAiState';
const { state } = useAiState('demo-001');
</script>

<template>
  <div>AI 建议额度:{{ state?.['建议额度'] ?? '计算中…' }}</div>
  <div>风险等级:{{ state?.['风险等级'] ?? '-' }}</div>
</template>
```

## 三、与前面讨论的部署形态关系

| 形态 | 微后端怎么放 |
|---|---|
| 单机本地化 | 与 Nginx、FastGPT 同机部署,Nginx 加一条 `/api/` 反代 |
| 云底座(Sealos/Laf) | 微后端可部署为 Laf 函数或应用容器,逻辑不变 |
| 生产增强 | 存储换 SQLite/数据库;回调加 token 校验;SSE 走 Nginx 需关缓冲(见架构文档坑 1) |

## 验证记录(2026-08-12 实测)

- [x] FastGPT 回调写入 → 返回最新 state
- [x] 前端查询接口返回一致数据
- [x] 二次回调增量合并(建议额度 500万 → 600万)
- [x] SSE 订阅后回调,推送在秒级到达(两次 data 事件)
- [x] 数据落盘 `v3/data/state.json`
