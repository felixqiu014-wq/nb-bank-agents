# 上传审阅 · 迁移期共享 Tool

## 资产

- `tools/字段归一化.json`
- `analysis/字段归一化.cleaned.json`

## 定位

这是一个按 `type` 在 `document_metadata` 和 `field_annotation` 之间切换的双协议 Tool。它能兼容历史复合 Workflow，但会把两种不同业务协议、不同人工门禁和不同错误处理合并到一个平台资源里。

## 使用规则

- 仅允许旧 Workflow 兼容或回归测试使用。
- 新 Workflow 不再新增双协议输入。
- 新 Service 不应依赖 Tool 的中文输入键名作为长期协议。
- 最终应分别创建字段映射 Tool 和文档元数据 Tool。

## 前端备注

当前 v3 已将两种服务拆开：

```text
fastgpt.fieldAnnotation
fastgpt.documentMetadata
```

因此这个目录中的 Tool 不代表前端的长期 canonical 绑定。
