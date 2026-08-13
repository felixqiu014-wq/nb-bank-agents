# v3 · Vue 财资智能体矩阵

v3 是 v2 的 Vue 迁移工作区，采用 Vue 3 + Vite + Vue Router 的最小前端结构。

## 当前进度

- Vue/Vite 壳层、Hash Router 和首页 `HomeView` 已完成。
- 当前重点是融资管理与申请辅助审核；两者作为共享架构和高复用解耦的样板场景。
- 资金预测、融资管理、经营分析、申请辅助审核已迁移为真实 Vue View；发票报销仍为占位页，暂不扩展。
- 统一上传审阅已接入真实 `UploadReviewView.vue`：Vue 负责宿主 DOM 和生命周期；文档模型、文本画布、事件 Controller、文档解析、元数据、字段标注、小型交互动作及 loader 已迁移为 TypeScript，资料包增强层和 Bootstrap 等复杂 legacy DOM 逻辑仍保留 JS，避免破坏跨窗口和 `window.*` 协议。
- 上传页支持 `target/source/scene/drawer/embedded/audit-bridge` 路由参数，融资上传抽屉和审核 iframe 已指向该宿主。
- FastGPT、存储、文档解析和字段标注的 TypeScript 服务边界已建立；上传审阅新增 `types/upload-review.ts`，统一 Page API、DocumentModel、元数据证据和 iframe Bridge；融资 Store、上传审阅剩余 legacy、BotRuntime 通过 adapter/composable 接入。
- 已抽取 `AgentRail`、`ToastNotice`、`useToast`、`useAgentBot`、`useEventListeners` 等共享基础能力。
- 场景验证排在架构验证之后；每次迁移前后仍以 v2 页面作为文字、字体、视觉和行为基线。

## 启动

```bash
cd v3
npm install
npm run dev
```

默认访问：`http://127.0.0.1:5173/#/`

## 构建与质量检查

```bash
npm run build
npm run preview
npm run check
```

### AI 能力测试

默认自动化测试使用 mock 验证 FastGPT 请求、SSE 流式回答、文件上传、字段标注、文档元数据抽取、申请辅助审核、融资报告 AI 改写和融资机器人上下文，不会消耗线上额度。需要联调真实 FastGPT 工作流时，先在终端设置密钥，再执行：

```bash
FASTGPT_API_KEY=你的Key npm run test:ai
```

也可以只测试某几个能力：

```bash
FASTGPT_API_KEY=你的Key FASTGPT_SMOKE_CASES=chat,audit npm run test:ai
```

可选环境变量：

- `FASTGPT_BASE_URL`：FastGPT 服务地址，默认 `https://cloud.fastgpt.cn`；
- `FASTGPT_SMOKE_BASE_URL`：仅覆盖 AI 冒烟测试地址；
- `FASTGPT_SMOKE_PATH`：默认 `/api/v1/chat/completions`；
- `FASTGPT_CHAT_APP_ID`、`FASTGPT_AUDIT_APP_ID`、`FASTGPT_ANNOTATION_APP_ID`、`FASTGPT_METADATA_APP_ID`、`FASTGPT_REPORTEDIT_APP_ID`：覆盖对应工作流 App ID；
- `FASTGPT_SMOKE_REQUIRED=1`：未配置密钥时让测试以失败退出，适合 CI；
- `FASTGPT_SMOKE_TIMEOUT_MS`：单个工作流超时时间，默认 45 秒。

页面真实联调仍通过 Vite 代理执行：

```bash
FASTGPT_API_KEY=你的Key npm run dev
```

不要把 API Key 写入 `.env` 后提交，也不要把真实业务文件发送给未确认的工作流。

页面没有已确认业务数据时显示空状态；自动化测试夹具位于 `tests/fixtures/`，手工上传材料备份位于 `tests/manual-fixtures/financing/`，两者都不会被生产页面默认加载。当前第一条端到端验证场景为融资管理，闭环说明见 `docs/融资场景闭环与存储层设计.md`，手工验收步骤见 `tests/manual-fixtures/README.md`。

迁移职责和目录边界见：`docs/迁移职责.md`。
