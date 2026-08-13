# 上传审阅 · 复合 Workflow

## 资产

- `workflows/Ai辅助字段标注.json`
- `analysis/Ai辅助字段标注.cleaned.json`
- `analysis/Ai辅助字段标注_flowchart.md`

## 定位

这是历史复合编排，同时承载：

- 表格字段映射：列名 / 样例值 → 字段 Agent → `field_mapping_collection`。
- 文档 Section 元数据：Section → 并行 Agent → `document_metadata_collection`。

## 架构结论

该文件保留为行为和 Prompt 参考，不作为 v3 长期唯一生产 Workflow。两个协议的输入、并发策略、输出 Schema、错误兜底和人工确认时机不同，应拆成：

```text
field-annotation Workflow
  → field_mapping_collection

document-metadata Workflow
  → document_metadata_collection
```

前端目前已经具备拆分后的 Service 边界：

- `fastgpt.fieldAnnotation`
- `fastgpt.documentMetadata`

## 迁移注意

- 不再依赖 Workflow 内部 `latestSchema` / `latestFilename` 作为前端状态真相。
- 不再使用扩展名包含 `field` 的模糊条件做协议分流；由前端显式传入业务协议。
- 文档多 Section 的并发和取消优先由前端 Session 管理，避免 Workflow 内并行和前端并行重复。
- 双协议 Tool `字段归一化` 仅作为过渡资源。
