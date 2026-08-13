# 审核 Tool 契约审查

## 当前状态

`AI辅助合同审核.json` 内的 `审批匹配` 节点引用：

```text
pluginId = 6a718ba283df617b9dca22f9
```

工作区没有同名独立 Tool 导出，因此目前不能确认其正式输入输出契约。

## 必须补齐的最小契约

```text
输入：
- sectionId：前端原样传入
- annotations：当前 Section 的 tag / values / annotation / evidence

输出：
- templateType: audit_review_collection 或明确的 evidence_collection
- documentId
- sectionId
- items / annotations
- evidence
- ruleReference（若声称制度审核）
- requiresReview
```

在 Tool 导出补齐前：

- 不把 `pluginId` 写入前端 Action；
- 不把当前 `document_metadata_collection` 兼容结构当作最终审核结论；
- 不在 `AuditView` 中新增绕过 `validateAuditReviewDraft()` 的写入路径。
