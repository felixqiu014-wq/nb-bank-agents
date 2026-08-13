# v3 从 JS 原型到 TypeScript 的迁移梳理

## 1. 结论

v2 不是一个适合“全部文件改名为 `.ts`”的项目。它同时包含：

- 页面内联脚本和 DOM 事件控制器；
- 可复用业务引擎；
- FastGPT 请求与 SSE 传输；
- 文件上传、文档解析、字段标注；
- localStorage 持久化协议；
- ECharts、XLSX、docx、marked 等浏览器全局 vendor；
- 通过 `window.*` 形成的跨文件隐式契约。

因此 v3 采用**边界优先、逐层迁移、禁止机械改名**的策略：先定义类型契约，再迁移服务；先让外部数据经过 `unknown` 和归一化，再进入业务模型；最后才迁移 Vue 页面。

## 2. v2 现状盘点

| 区域 | v2 现状 | TypeScript 迁移判断 |
|---|---|---|
| 页面 HTML | 9 个独立页面，内联脚本较多 | 最后迁移为 Vue View，不先改成 `.ts` |
| `src/services/fastgpt` | 10 个 JS 文件，约 700 行 | 第一优先级，服务边界最清晰、复用价值最高 |
| `src/services/storage` | localStorage 读写和数据归一化 | 第一优先级，适合用泛型和显式数据类型约束 |
| `src/engines` | 资金预测、融资计算 | 第二优先级，先抽取输入/输出模型，再迁移纯函数 |
| `src/features/report` | 报告渲染、Word/Excel 导出 | 第三优先级，先给表格和报告数据建模 |
| `src/bot` | 配置、Runtime、DOM 模板、动作分发 | 分成“配置/协议”和“DOM Runtime”两段迁移 |
| `src/pages` | 大量 `document.*`、`window.*`、页面 API | 最后迁移；Vue 页面接管状态后删除 DOM 控制器 |
| `scripts` | 全局注册表、Mock、入口桥接 | 暂作为 legacy bridge，不进入新类型核心层 |
| `src/schemas` | 已有 JSON Schema，但部分字段允许额外属性 | 作为外部契约基线，不等同于完整 TS 类型 |

## 3. v3 当前问题

### 3.1 已有 Vue 页面和旧 JS 服务并存

当前 v3 已有 `HomeView.vue`、`AiConfigView.vue`，但同时复制了大部分 v2 JS 文件。这样可以短期复用，却形成两套页面范式：

- Vue 页面使用响应式状态；
- 旧 JS 页面模块仍依赖 DOM、`window.pageApi` 和 `innerHTML`。

后续不能继续把旧 Controller 直接接到 Vue View。每个页面迁移时应采用：

```text
v2 页面行为基线
  ↓
页面状态模型 + 页面服务契约
  ↓
Vue View / Composable
  ↓
删除该页面的 DOM Controller 和 window PageApi
```

### 3.2 当前 v3 还没有真正启用 TypeScript

当前 TS 文件为类型基础文件，业务代码仍是 JS。已建立：

- `tsconfig.json`：严格模式、禁止 JS 混入 TS 检查；
- `src/types/fastgpt.ts`；
- `src/types/document.ts`；
- `src/types/field-mapping.ts`；
- `src/types/review-dataset.ts`；
- `src/types/bot.ts`；
- `src/types/storage.ts`；
- `src/types/vendor.d.ts`；
- `src/env.d.ts`。

这一步的目的不是假装完成 TS 化，而是先固定服务边界。

## 4. 类型设计原则

### 4.1 外部数据一律从 `unknown` 开始

FastGPT、localStorage、JSON 文件、vendor 全局对象都不能直接断言为业务类型：

```ts
const raw: unknown = await response.json();
const result = normalizeFastGPTResponse(raw);
```

禁止在服务边界使用：

```ts
const result = (await response.json()) as FastGPTResult;
```

类型断言只能用于已经完成运行时判断的局部位置。

### 4.2 用联合类型表达真实分支

FastGPT 消息内容不是单一字符串，至少有文本和文件两种片段：

```ts
export type FastGPTContent = string | Array<FastGPTTextPart | FastGPTFilePart>;
```

SSE 正常事件和解析失败事件也应是联合类型，而不是 `any`：

```ts
export type FastGPTSseEvent = FastGPTStreamEvent | FastGPTSseParseError;
```

### 4.3 配置、请求、响应、页面状态分开

不要用一个“大而全”的 `FastGPTData`：

```text
FastGPTConfig       运行配置
FastGPTChatOptions  调用入参
FastGPTChatResult   服务标准出参
FastGPTStreamEvent  原始流事件
ReviewDataset       页面确认后的持久化数据
```

### 4.4 页面 API 不成为长期类型边界

`window.forecastPageApi`、`window.uploadReviewPageApi` 是 v2 过渡协议，不应把它们完整写成新的核心服务接口。迁移时应将其拆成：

- 页面状态；
- 页面动作；
- 服务调用；
- Vue composable 返回值。

只在 `legacy-bridge.d.ts` 中临时声明必要的兼容字段，并为每个字段标记删除目标。

### 4.5 运行时类型校验与 TS 类型互补

JSON Schema 负责运行时数据形状，TypeScript 负责源码编译期约束：

```text
JSON Schema → 外部请求/响应校验
TypeScript   → 项目内部调用和重构约束
Vue          → 页面状态和模板绑定约束
```

不能把 JSON Schema 或 TS 接口当成运行时校验的替代品。

## 5. 推荐迁移顺序

### 阶段 0：梳理和冻结契约（当前阶段）

- 保留 v2 作为视觉、文字和行为基线；
- 收集 JSON Schema、localStorage key、FastGPT 配置和 vendor 全局对象；
- 建立 `src/types/`；
- 建立 JS → TS 文件清单；
- 不继续扩展 AI 配置页，不新增页面内容。

### 阶段 1：纯工具和存储

目标文件：

```text
src/utils/text.ts
src/utils/file.ts
src/utils/date.ts
src/utils/storage.ts
src/services/storage/review-dataset-store.ts
```

原因：副作用少，能先验证 `strict`、泛型、`unknown` 归一化和持久化协议。

### 阶段 2：FastGPT 传输层

目标文件：

```text
src/services/fastgpt/config-loader.ts
src/services/fastgpt/sse-parser.ts
src/services/fastgpt/fastgpt-client.ts
src/services/fastgpt/file-upload.ts
src/services/fastgpt/chat.service.ts
src/services/fastgpt/file-upload.service.ts
```

要求：

- 请求参数使用 `FastGPTChatOptions`；
- 内容片段使用联合类型；
- SSE 事件使用 `unknown` 解析后归一化；
- `Response.json()` 不直接断言；
- `AbortSignal`、`File`、`Response` 等 DOM 类型显式声明；
- service registry 的 `execute` 使用泛型或明确的输入/输出定义。

### 阶段 3：文档解析和字段标注

目标文件：

```text
src/services/fastgpt/document-parse.service.ts
src/services/fastgpt/document-metadata.service.ts
src/services/fastgpt/field-annotation.service.ts
```

以现有 schema 为准：

```text
DocumentParseInput / Output
DocumentMetadataExtractionInput / Output
FieldAnnotationInput / Output
FieldNormalizationInput / Output
```

AI 只返回字段标签，前端根据标签和元数据注册表匹配 key，这一业务约束要在类型和函数命名中体现，不能用宽泛对象掩盖。

### 阶段 4：业务引擎和报告数据

目标文件：

```text
src/engines/cash-forecast-engine.ts
src/engines/financing-engine.ts
src/features/report/report-renderer.ts
src/features/report/report-exporter.ts
```

先定义：

- 预测周期和沙盘条件；
- 融资台账行和授信行；
- KPI；
- 报告章节；
- 结构化表格；
- 图表配置输入。

ECharts、XLSX、docx 先通过 `vendor.d.ts` 保持最小类型，不能让 vendor 的宽泛类型反向污染业务模型。

### 阶段 5：机器人协议

目标文件：

```text
src/bot/bots.config.ts
src/bot/registry.ts
src/bot/actions.ts
src/bot/runtime.ts
```

顺序是：

```text
BotConfig 类型
  → registry 类型
  → action union
  → runtime adapter 类型
  → 最后处理 DOM Runtime
```

`BotRuntime` 依赖大量 DOM API，迁移时不应和纯配置、FastGPT 服务一起改。先让 Runtime 的输入输出有类型，再逐步把 UI 模板替换成 Vue 组件。

### 阶段 6：Vue 页面和 composables

页面顺序按业务复杂度而不是 HTML 行数：

```text
任务队列 → 首页/AI配置剩余部分 → 融资管理 → 资金预测
→ 经营分析 → 申请审核 → 发票报销 → 上传审阅
```

上传审阅页最后迁移，原因是它同时承载文件、文档模型、表格、元数据、证据定位、拖拽和跨窗口消息。

## 6. JS 文件处理规则

### 保留 JS 的情况

- 尚未迁移的页面 Controller；
- 只供 v2 原型运行的脚本；
- 依赖页面内联 `window.*` 的 legacy bridge；
- 暂时使用全局 vendor 且没有稳定类型的代码。

### 必须转 TS 的情况

- 被两个以上页面调用的服务；
- FastGPT 请求、响应和文件上传边界；
- localStorage 数据读写和归一化；
- 纯函数业务引擎；
- 迁移后的 Vue 页面 composable；
- 需要长期维护的配置和数据注册表。

### 不允许的迁移方式

```text
禁止：批量把 .js 改名为 .ts
禁止：全项目先加 any 让构建通过
禁止：用一个 LegacyState 接口包住所有 window 数据
禁止：把页面 DOM API 类型化后继续维持同样的隐式耦合
禁止：为了类型通过而改变 v2 页面文字、字体、布局和交互
```

## 7. 当前类型目录职责

| 文件 | 职责 |
|---|---|
| `src/types/fastgpt.ts` | FastGPT 配置、消息、SSE、上传协议 |
| `src/types/document.ts` | 文档解析、元数据抽取、证据 |
| `src/types/field-mapping.ts` | 字段标注和归一输入/输出 |
| `src/types/review-dataset.ts` | 上传审阅确认缓存和统计 |
| `src/types/bot.ts` | 机器人配置、动作和能力 |
| `src/types/storage.ts` | JSON 和浏览器存储边界 |
| `src/types/vendor.d.ts` | ECharts、XLSX、marked、docx 最小声明 |
| `src/env.d.ts` | Vue/Vite 和过渡期 Window 声明 |

## 8. 下一次实际编码任务

在本梳理完成后，第一批实际改造只允许选择以下之一：

1. 将 `src/utils/storage.js` 和 `src/services/storage/review-dataset-store.js` 按现有行为迁移为 TS；或
2. 将 `src/services/fastgpt/sse-parser.js` 迁移为 TS，并补充事件归一化测试。

推荐先做第 1 项，因为它不改变网络行为，也不涉及页面视觉。
