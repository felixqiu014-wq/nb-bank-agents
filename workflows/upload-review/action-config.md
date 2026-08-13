# 上传审阅场景 · Workflow 与前端 Action 配置备注

## 结论

上传审阅不是一个“机器人直接改表”的场景，而是两个独立的 AI 处理能力：

```text
表格字段标注
  columns(name/value)
  → 字段映射 Agent + 字段知识库
  → field_mapping_collection
  → 前端 tag → canonical key
  → 人工确认

文档元数据抽取
  Section(text)
  → Section Agent + 字段知识库
  → document_metadata_collection
  → 前端 evidence 校验与字段归一
  → 人工确认
```

两个协议不能长期共用一个“字段归一化双协议 Tool”。当前工作区的 `Ai辅助字段标注.json` 是复合历史版本，适合作为行为参考，不适合作为前端长期唯一绑定的 Workflow。

## 1. 工作流资产解析

### 1.1 `Ai辅助字段标注.json`

当前流程包含：

1. `代码运行` 从 `userChatInput` 提取 JSON，判断 `field_annotation` / `document_metadata`。
2. 表格链路使用“字段映射 Agent”调用字段知识库和“字段归一化（双协议）” Tool。
3. 文档链路把 `sections` 拆为并行任务。
4. 每个 Section 由“Section 元数据标注 Agent”调用知识库和同一个双协议 Tool。
5. 通过内部变量保存最新 schema，并用 `answerNode` 返回。
6. 用文件名 / task ID 和历史清理控制连续对话污染。

问题：

- 一个 Workflow 同时承载表格和文档两种业务协议，测试、版本和 App 绑定难以独立演进。
- 文件类型分流条件检查 `qbjLPS` 是否包含 `field`，与实际 `.xlsx/.csv` 扩展名并不一致，不能作为可靠的表格判断。
- 文档 Section 分支使用并行容器，适合批量处理，但当前前端已经按单文档调用 `extractDocumentMetadata()`，架构上重复。
- 文档 Tool 仍使用表格字段归一资源 ID，语义上混用。
- `latestSchema` / `latestFilename` 是 Workflow 内部状态；前端已经拥有 session、documentId 和当前文件状态，不应再依赖 FastGPT 内部跨轮变量作为业务真相。

### 1.2 `画布辅助字段标注.json`

这是更接近当前 v3 的“单 Section 请求”模型：

```text
前端一个 Section
  → 解析 action/target/tableId/sectionId/content
  → 判断是否切换 Section
  → Section Agent + 字段知识库
  → 画布抽取 Tool
  → 返回当前 Section 结果
```

优点：

- 前端控制循环、取消和生命周期；与 `extractActiveDocumentMetadata()` 的边界一致。
- 通过 `filename::sectionId` 清理历史，避免跨 Section 污染。
- 不需要 FastGPT 内部并行容器。

问题：

- `sectionId` 被限制为 `1 / 1.1 / 1.1.2`，而 v3 文档模型使用 `section-<documentId>-<序号>`。
- Tool 输出为 `{ result: { sectionId, annotations } }`，当前 `document-metadata.service.ts` 期望 `document_metadata_collection`。
- 输入要求 `target` 只接受 `financing/forecast/analysis/audit`，但 metadata 还可能服务其他上传目标；应由前端 metadata registry 约束目标。

## 2. Tool 契约分类

### 表格 Tool

`field-annotation/tools/excel归一.json`：

```text
输入：sheetName + columns
输出：schema.templateType = field_mapping_collection
```

它会根据列顺序生成：

- `columnIndex / absoluteColumnIndex`
- `sourceHeader`
- `key / label`
- `action: map | ignore | manual_review`
- `confidence / reason / requiresReview`
- `target.sheetName`
- `reviewFields / lowConfidenceFields / emptyFields`

这个输出形态与 `upload-review-annotation-actions.ts` 的 `schemaColumns()`、`applySchemaToActiveTable()` 基本匹配。

### 文档 Tool

`document-metadata/tools/docx归一.json`：

```text
输入：sectionId + annotations
输出：document_metadata_collection
```

但当前输出只保留 `tag/values`，没有 annotation/evidence。当前 v3 元数据处理需要 evidence 来定位正文 Block，因此不应把该旧 Tool 作为最终版本。

### 旧画布 Tool

`document-metadata/tools/画布抽取.json`：

```text
输入：层级 sectionId + annotations
输出：{ sectionId, annotations }
```

这是早期前端直接回填协议，不是当前 `MetadataExtractionResult` 的最终领域模型。

### 双协议 Tool

`shared/tools/字段归一化.json`：

```text
输入：type + sectionId/annotations 或 filename/sheetName/columns
输出：统一 schema
```

它可以减少 FastGPT 资源数量，但把两个不一样的生命周期和错误协议耦合在一起。只建议在迁移期间保留。

## 3. 当前前端 Action 对照

| 前端入口 | Action ID / Page API | AI Service | Workflow 结果 | 人工门禁 |
|---|---|---|---|---|
| 点击“AI辅助对齐” | `review.annotateCurrentField` → `runAutoAlignForActiveTable` | `fastgpt.fieldAnnotation` 或 `fastgpt.documentMetadata` | 表格 mapping 或文档 extraction | 字段状态为 `ai-review/ai-empty` 时必须人工确认 |
| 机器人“检查未标注字段” | `review.listUnmappedFields` | 无 | 本地字段列表 | 无，纯读取 |
| 机器人询问当前列 | `prompt` / `fastgpt.fieldAnnotation` | 当前复用字段标注 Service | 普通文本 | 无，纯读取 |
| 机器人“重新解析文档” | 建议新增 `agent` Action | `fastgpt.documentParse` | DocumentModel / Sections | 解析结果需人工确认 |
| 机器人“提取当前文档元数据” | 建议新增 `agent` Action | `fastgpt.documentMetadata` | `MetadataExtractionResult` | 字段值和 evidence 需人工确认 |
| 确认审阅 | `UploadReviewPageApi.confirmReviewAction` | 无 | Confirmed Snapshot | 用户显式点击 |

## 4. 建议的 Action 定义

### 现有 Action

```text
review.annotateCurrentField
  category: AI 审阅
  risk: medium
  confirmation: always
  params: {}
  execute: 调用当前表格或文档的 AI 对齐入口

review.listUnmappedFields
  category: 查看
  risk: read
  confirmation: auto
  params: {}
  execute: 读取当前表格未标注字段
```

### 下一步可设计 Action

```text
upload-review.document.parse
  label: 重新解析当前文件
  risk: medium
  confirmation: always
  params: { fileScope: current | all }

upload-review.metadata.extract
  label: 提取当前文档元数据
  risk: medium
  confirmation: always
  params: { documentScope: current | all }

upload-review.mapping.apply
  label: 应用字段映射建议
  risk: high
  confirmation: always
  params: { reviewAll: boolean }
```

上述 Action 的 handler 必须调用已有 Page API / Use Case，不能让 FastGPT 直接返回或执行 DOM 操作。

## 5. 前端绑定注意事项

- 当前 `UploadReviewPageApi.runAutoAlignForActiveTable()` 仍按当前表格和文档状态自行决定调用哪种 AI 能力；下一步应把 `source`、`tableId`、`documentId`、`scope` 显式写入输入契约。
- `FieldAnnotationPayload` 的 `target/tableId` 是前端路由信息，不应原样传给旧 Tool；传给 Workflow 的 AI Input 应单独归一。
- 当前表格 `sectionId` / 文档 `sectionId` 不要交给模型生成；必须由前端保留并做证据校验。
- `field_mapping_collection` 的 `key` 仍只能视为候选值。最终 canonical key 必须由 `metadataRegistry.matchField()` 决定。
- `document_metadata_collection` 的 evidence 必须通过当前文档 Block 集合重新验证；无法定位的结果标记 `needs_review`。
- Upload Review 的 Tool 不写融资 Store，也不写审核确认快照。
