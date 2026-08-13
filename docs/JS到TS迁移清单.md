# JS → TypeScript 文件迁移清单

状态说明：

- `基线`：继续保留 JS，不改动；
- `类型层`：已建立对应类型，尚未迁移实现；
- `下一批`：下一轮允许迁移；
- `待页面`：等 Vue 页面接管后迁移；
- `最后`：复杂 DOM 或跨窗口逻辑，最后处理。

## 第一批：类型层与服务边界

| v2/v3 JS 文件 | TS 目标 | 状态 | 依赖类型 |
|---|---|---|---|
| `src/utils/storage.js` | `src/utils/storage.ts` | 已完成 | `types/storage.ts` |
| `src/services/storage/review-dataset-store.js` | `src/services/storage/review-dataset-store.ts` | 已完成 | `types/review-dataset.ts` |
| `src/services/fastgpt/sse-parser.js` | `src/services/fastgpt/sse-parser.ts` | 已完成 | `types/fastgpt.ts` |
| `src/services/fastgpt/config-loader.js` | `src/services/fastgpt/config-loader.ts` | 已完成 | `types/fastgpt.ts` |
| `src/services/fastgpt/fastgpt-client.js` | `src/services/fastgpt/fastgpt-client.ts` | 已完成 | `types/fastgpt.ts` |
| `src/services/fastgpt/chat.service.js` | `src/services/fastgpt/chat.service.ts` | 已完成 | `types/fastgpt.ts`、registry |
| `src/services/fastgpt/file-upload.js` | `src/services/fastgpt/file-upload.ts` | 已完成 | `types/fastgpt.ts` |
| `src/services/fastgpt/file-upload.service.js` | `src/services/fastgpt/file-upload.service.ts` | 已完成 | `types/fastgpt.ts`、registry |

## 第二批：文档和字段协议

| JS 文件 | TS 目标 | 状态 | 依赖类型 |
|---|---|---|---|
| `document-parse.service.js` | `document-parse.service.ts` | 已完成 | `types/document.ts` |
| `document-metadata.service.js` | `document-metadata.service.ts` | 已完成 | `types/document.ts` |
| `field-annotation.service.js` | `field-annotation.service.ts` | 已完成 | `types/field-mapping.ts` |
| `upload-review-document-model.js` | `upload-review-document-model.ts` | 已完成 | `types/upload-review.ts`、运行时 unknown 归一化 |
| `upload-review-text-canvas.js` | `upload-review-text-canvas.ts` | 已完成 | DOM 类型、文档模型 |
| `upload-review-document-metadata-actions.js` | `upload-review-document-metadata-actions.ts` | 已完成 | `types/upload-review.ts`、元数据证据 |
| `upload-review-annotation-actions.js` | `upload-review-annotation-actions.ts` | 已完成 | `types/upload-review.ts`、Field Annotation Schema |
| `upload-review-document-actions.js` | `upload-review-document-actions.ts` | 已完成 | `types/document.ts`、vendor / Workflow 边界 |

## 第三批：纯函数业务能力

| JS 文件 | TS 目标 | 状态 |
|---|---|---|
| `cash-forecast-engine.js` | `cash-forecast-engine.ts` | 待服务层完成 |
| `financing-engine.js` | `financing-engine.ts` | 待服务层完成 |
| `report-renderer.js` | `report-renderer.ts` | 待报告模型完成 |
| `report-exporter.js` | `report-exporter.ts` | 待 vendor 类型完成 |
| `metadata-tag.js` | `metadata-tag.ts` | 待元数据类型完成 |
| `date.js`、`text.js`、`file.js` | 对应 `.ts` | 全部已完成 |

## 第四批：机器人协议

| JS 文件 | TS 目标 | 状态 |
|---|---|---|
| `bots.config.js` | `bots.config.ts` | 已完成 | `types/bot.ts` |
| `registry.js` | `registry.ts` | 已完成 | `types/bot.ts`、`bots.config.ts` |
| `actions.js` | `actions.ts` | 已完成 | `types/bot.ts`、registry |
| `runtime.js` | `runtime.ts` | 待 Vue 组件接管 DOM | `types/bot.ts` 已提供 `BotRuntimeLike` |
| `template.js`、`styles.js` | 保留 JS 或组件化 | 最后 |

## 第五批：页面层

| 页面 | 目标 | 状态 |
|---|---|---|
| 首页 | `HomeView.vue` | 已完成 |
| 资金预测 | `ForecastView.vue` | 已完成 |
| 融资管理 | `FinancingView.vue` | 已完成 |
| 经营分析 | `AnalysisView.vue` | 已完成 |
| 申请辅助审核 | `AuditView.vue` | 已完成 |
| AI 配置页 | `AiConfigView.vue` | 基础已完成，暂停扩展 |
| 上传审阅 | `UploadReviewView.vue` | Vue 宿主已完成；document-model、text-canvas、controller、document/metadata/annotation、小型交互 actions、loader 及 Bootstrap 状态/DOM/生命周期契约已迁移 TS，Bootstrap / enhancements 的复杂实现仍保留 JS |
| 任务队列 | `TaskQueueView.vue` | 待定（非 agent 场景） |
| 发票报销 | `ReimburseView.vue` | 待迁移（当前为占位页） |

## 每个文件迁移的完成标准

1. 先找到该文件在 v2 的输入、输出和副作用。
2. 为外部输入定义 `unknown` 到业务类型的归一化函数。
3. TS 实现保持原有行为，不改变页面文字、字体、布局和交互。
4. 原 JS 调用方切换到 TS 后，才能删除 JS 文件；不能双份长期维护。
5. 运行 `npm run typecheck` 和 `npm run build`；当前 v3 已配置这两个命令。
6. 页面任务必须额外做 v2/v3 文字与字体对比。
