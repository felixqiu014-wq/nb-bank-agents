# 下一步 Action 设计队列

> 当前工作流解析和归档已完成；下一步设计 Action 前，先按本表选择一个明确动作，不同时展开多个动作。

## 推荐顺序

### A. 上传审阅：表格字段映射建议

```text
Action ID: upload-review.mapping.suggest
触发：对当前 Sheet 执行 AI 字段辅助标注
输入：当前 file / sheet / table scope + columns(name/value/tag)
FastGPT：字段映射 Workflow
Tool：field-annotation/tools/excel归一.json（迁移期）
输出：field_mapping_collection
前端：normalize → tag 匹配 metadataRegistry → 标记 ai-review / ai-empty
门禁：建议结果必须由用户确认后进入审阅确认
```

为什么建议先做：

- 前端已有 `fastgpt.fieldAnnotation`、`FieldAnnotationPayload`、`applySchemaToActiveTable()` 和测试基础。
- Workflow 与前端结果形态最接近。
- 不涉及审核决定和业务 Store 变更，风险低于融资修改和审核结论。
- 可以先冻结“AI 返回候选 tag，前端决定 canonical key”的边界。

### B. 上传审阅：文档 Section 元数据建议

```text
Action ID: upload-review.document.metadata.suggest
触发：提取当前文档元数据
输入：documentId + 前端 sectionId + Section text
FastGPT：document-metadata Workflow
Tool：document-metadata/tools/docx归一.json（迁移期）
输出：document_metadata_collection
前端：校验 sectionId / quote / blockId → MetadataExtractionResult
门禁：字段值和证据必须人工确认
```

前置条件：先解决 Section ID、evidence 和 `document_metadata_collection` 外壳不一致。

### C. 申请辅助审核：证据草稿

```text
Action ID: audit.review.generateEvidenceDraft
触发：AI 辅助审批
输入：documentId + sections + 明确规则来源
FastGPT：审核证据 Workflow
输出：evidence_collection 或 audit_review_collection 草稿
前端：映射 AuditConclusion，但不直接决定最终结论
门禁：人工修改 → confirmAuditReview()
```

前置条件：补齐 `审批匹配` Tool 导出，并确认制度知识库 / ruleRef。

### D. 申请辅助审核：审核决定草稿

```text
Action ID: audit.review.generateDecisionDraft
触发：基于已整理证据生成 pass/warn/fail 建议
FastGPT：独立规则检查 / 决定 Workflow
输出：audit_review_collection
前端：严格校验 status、ruleReference、evidence、requiresReview
门禁：永远不能绕过人工确认快照
```

该动作不应早于 C。

## 不建议现在设计

- 让 FastGPT 直接修改 FinancingStore。
- 让 FastGPT 直接执行导出。
- 用一个 Agent 同时处理字段映射、文档抽取和审核结论。
- 让 Action Plan 返回 `pluginId / serviceKey / configKey / handlerName`。
- 在未确定稳定主键前开放“修改第一笔贷款”等自然语言变更。

## Action 与 Workflow 的固定关系

```text
Action ID
  = 前端白名单和用户意图

Service Key
  = 前端服务执行入口

Config Key
  = FastGPT App / Proxy 绑定

pluginId
  = FastGPT 平台资源标识，仅供资产登记

Tool
  = 结构化输出适配，不是业务写入器

Workflow
  = AI 解析、检索、判断或生成候选

Use Case / Store
  = 最终业务状态写入和确认门禁
```
