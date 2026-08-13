# 上传审阅 · 表格字段标注

## 资产

- `tools/excel归一.json`：确定性 Schema 拼接 Tool。
- `analysis/excel归一.cleaned.json`：Tool 的清洗阅读副本。
- 复合参考：`../composite/workflows/Ai辅助字段标注.json`。

## 业务链路

```text
当前 Sheet
  → 前端收集列头与样例值
  → FastGPT 字段映射 Agent + 字段知识库
  → excel归一 Tool
  → field_mapping_collection
  → 前端 tag → metadataRegistry canonical key
  → 低置信度 / 未匹配字段人工确认
```

## 前端绑定

| 层 | 当前实现 |
|---|---|
| Service | `fastgpt.fieldAnnotation` |
| Config | `FASTGPT_AI_ANNOTATION_CONFIG`（后续改名为 `FASTGPT_FIELD_ANNOTATION_CONFIG`） |
| 页面入口 | `review.annotateCurrentField` → `runAutoAlignForActiveTable()` |
| 结果消费 | `createUploadReviewAnnotationActions().applySchemaToActiveTable()` |
| 最终写入 | 用户确认审阅后进入 Confirmed Snapshot，不由 Workflow 直接写入业务 Store |

## Tool 输出约束

`excel归一` 只做确定性拼接和去重，不负责：

- 识别中文字段语义；
- 访问 canonical metadata；
- 直接决定融资业务表；
- 修改 Vue / legacy DOM；
- 写入 FinancingStore。

它当前生成 `tableId = current`，因此该值只能视为 Tool 内部占位，不能覆盖前端显式的 `target/tableId` 作用域。

## 下一步 Action 候选

```text
upload-review.mapping.suggest
  → 只生成当前 Sheet 的字段映射建议

upload-review.mapping.review
  → 汇总未匹配 / 低置信度列

upload-review.mapping.apply
  → 用户确认后应用到当前表格
```

Action Plan 只能返回 Action ID 和业务参数；字段 `key` 最终仍由前端 `metadataRegistry` 解析。
