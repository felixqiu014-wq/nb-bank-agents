# 上传审阅 · 文档 Section 元数据

## 资产

- `workflows/画布辅助字段标注.json`：单 Section 编排参考。
- `tools/docx归一.json`：旧版文档元数据结果 Tool。
- `tools/画布抽取.json`：旧版画布 Section 结果 Tool。
- `analysis/`：对应清洗副本。

## 推荐链路

```text
前端生成 documentId + sectionId + Section text
  → 单 Section FastGPT Workflow
  → 字段映射知识库
  → document_metadata_collection
  → 前端验证 sectionId / quote / blockId
  → MetadataExtractionResult
  → 人工确认
```

## 前端绑定

| 层 | 当前实现 |
|---|---|
| Service | `fastgpt.documentMetadata` |
| Config | `FASTGPT_DOCUMENT_METADATA_CONFIG` |
| 页面入口 | `runAutoAlignForActiveTable()` 的文档分支 / `extractActiveDocumentMetadata()` |
| 结果消费 | `createUploadReviewDocumentMetadataActions()` |
| 证据校验 | 当前文档 Block 集合重新定位 quote；无法定位标记 `needs_review` |

## 已确认的契约缺口

- v3 Section ID 是 `section-<documentId>-<序号>`；旧画布 Tool 只接受数字层级编号。
- `画布抽取` 输出 `{ result: { sectionId, annotations } }`，当前 Service 需要 `document_metadata_collection`。
- `docx归一` 虽然输出 `document_metadata_collection`，但会丢失 `evidence`，无法支持正文定位。
- 旧 Workflow 内部清理历史依赖 `filename::sectionId`，前端已有更可靠的 `documentId + session token`，不应重复依赖 FastGPT history。

## 下一步 Action 候选

```text
upload-review.document.metadata.suggest
  → 对当前文档或当前 Section 生成元数据候选

upload-review.document.evidence.review
  → 列出无法定位或低置信度的证据

upload-review.document.metadata.apply
  → 用户确认后写入当前审阅状态
```

这些动作均属于草案 / 审阅，不直接写融资台账或审核确认快照。
