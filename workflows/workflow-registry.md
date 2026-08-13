# Workflow / Tool 注册表与前端绑定备注

> 这份表是当前工作区导出物的架构登记，不是 FastGPT 导入 Manifest。App ID、Tool ID、Service Key 和 Action ID 分属不同层级，禁止混用。

## 1. 场景分层

```text
上传审阅 Upload Review
├── 表格字段标注：列头/样例值 → AI 选择中文 tag → Tool 生成 mapping schema
├── 文档元数据：Section 正文 → AI 选择中文 tag + 原文值 + evidence → Tool 生成 metadata collection
└── 文档解析：文件 → Markdown / DocumentModel（当前 Workflow 导出物未包含独立解析 App）

申请辅助审核 Audit
├── 材料上传与文档解析：复用 Upload Review 宿主
├── AI 审核：Section + 制度规则/知识库 → audit_review_collection 草案
├── 人工修改：前端结论卡 Action
└── 确认快照 → 报告预览 / 导出
```

## 2. 原始资产登记

| 资产 | FastGPT 类型 | 关键节点 / Tool | 结果外壳 | 前端建议绑定 |
|---|---|---|---|---|
| `upload-review/composite/workflows/Ai辅助字段标注.json` | `advanced` | 两个 Agent、两个知识库搜索、两个 `pluginModule`、并行 Section | 表格 `field_mapping_collection` + 文档 `document_metadata_collection`（通过同一个双协议 Tool） | 仅作为历史复合流程参考；不要同时绑定 `fastgpt.fieldAnnotation` 和 `fastgpt.documentMetadata` |
| `upload-review/document-metadata/workflows/画布辅助字段标注.json` | `advanced` | 单 Section Agent + 知识库搜索 + `画布抽取` Tool | `{ sectionId, annotations }` | 可改造成 `fastgpt.documentMetadata` 的单 Section Workflow；当前 `document-metadata.service.ts` 不能直接消费旧 `result` 外壳 |
| `upload-review/shared/tools/字段归一化.json` | `plugin` | Code `双协议 Schema 拼接` | 按 `type` 输出字段映射或文档 metadata | 迁移兼容，不作为长期 canonical Tool |
| `upload-review/field-annotation/tools/excel归一.json` | `plugin` | Code Schema 拼接 | `field_mapping_collection` | `fastgpt.fieldAnnotation` 的 Tool 结果适配器 |
| `upload-review/document-metadata/tools/docx归一.json` | `plugin` | Code 合并 Section 标注 | `document_metadata_collection` | `fastgpt.documentMetadata` 的旧结果适配器；缺 evidence 字段 |
| `upload-review/document-metadata/tools/画布抽取.json` | `plugin` | Code 合并 Section 标注 | `{ result: { sectionId, annotations } }` | 旧版画布适配器；需要前端或 Workflow 增加外壳归一化 |
| `audit/application-review/workflows/AI辅助合同审核.json` | `advanced` | 并行 Section、合同审核 Agent、知识库搜索、`审批匹配` Tool | 当前节点命名为 schema，但实际依赖 `pluginId=6a718ba283df617b9dca22f9` | 暂不直接绑定当前 `streamAuditReview()`；需新建审核输出契约 |

## 3. 当前前端 Service 绑定

| 前端 Service Key | 当前 Config Key | 当前职责 | 应绑定的 Workflow / Tool |
|---|---|---|---|
| `fastgpt.chat` | `FASTGPT_CONFIG` | 机器人普通只读问答 | 页面专用 Chat Workflow；短期可复用旧通用 App |
| `fastgpt.documentParse` | `FASTGPT_DOCUMENT_PARSE_CONFIG` | PDF / Word / 非表格文档转 Markdown / Sections | 工作区当前没有独立导出物，保留现有 App，后续单独归档 |
| `fastgpt.documentMetadata` | `FASTGPT_DOCUMENT_METADATA_CONFIG` | Section → tag/value/evidence | `画布辅助字段标注` 的简化生产版方向；不要绑定双协议 App |
| `fastgpt.fieldAnnotation` | `FASTGPT_AI_ANNOTATION_CONFIG` | 表格列 → field mapping schema | `Ai辅助字段标注` 的表格分支 + `excel归一`，后续拆成独立 Workflow |
| `audit.review`（待补齐） | `FASTGPT_AUDIT_REVIEW_CONFIG` | Section + 规则 → 审核结论草案 | `AI辅助合同审核` 重构后的 `audit_review_collection` Workflow |
| `financing.reportEdit`（建议注册） | `FASTGPT_FINANCING_REPORT_EDIT_CONFIG` | 报告候选改写 | 当前代码已调用 `FASTGPT_CONFIG`，需与通用聊天分离 |

## 4. 资源 ID 登记

| 资源 | ID | 备注 |
|---|---|---|
| `fastgpt.fieldAnnotation` 历史双协议 Tool | `6a55d5216186e2b7cb424f69` | 同时被表格和文档复合 Workflow 使用；需要拆分或用独立版本 |
| `fastgpt.documentMetadata` 当前前端配置 App | `6a703a672cd48dc6df8d3374` | 当前与字段标注配置共用，存在职责和 App ID 重叠 |
| `audit.review` 当前前端配置 App | `6a71895979d0eaf9ea6c1e69` | 输出仍按旧 `collectAuditItems()` 兼容解析，需补正式 Schema |
| 合同审核 Workflow 内 `审批匹配` Tool | `6a718ba283df617b9dca22f9` | 工作区未提供对应独立 Tool 导出，需补档或在 FastGPT 中确认版本 |
| 画布 Section Tool | `6a69cd1087e2a1198f7fc639` | 输出为旧 `result` 外壳，不是当前 metadata Service 的 canonical 出参 |

## 5. 绑定规则

- Action ID 只在前端页面白名单中使用，例如 `financing.report.edit`、`audit.review.generate`。
- Service Key 只在前端 Service Registry 使用，例如 `fastgpt.fieldAnnotation`。
- Config Key 只选择 FastGPT App / Proxy 配置，例如 `FASTGPT_DOCUMENT_METADATA_CONFIG`。
- FastGPT `pluginId` 只用于平台资源定位，不下发给 AI，不写入 Action Plan。
- Action Plan 只能返回 `actionId + params`，不能返回 `serviceKey`、`configKey`、`pluginId`、URL 或 `execute`。
