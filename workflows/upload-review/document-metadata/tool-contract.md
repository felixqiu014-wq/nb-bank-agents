# 文档元数据 Tool 契约审查

## `docx归一.json`

### 输入

```text
sectionId: string，必填
annotations: arrayObject，必填
```

每条 annotation 代码实际读取：

```text
tag: string
values: string[] 或 value
```

### 输出

```json
{
  "templateType": "document_metadata_collection",
  "documentId": "",
  "results": [{
    "sectionId": "...",
    "annotations": [{ "tag": "...", "values": ["..."] }]
  }]
}
```

### 缺口

- 没有 `evidence`、`annotation`、`confidence`、`requiresReview`。
- `documentId` 为空，不能独立确认结果属于哪个文档。
- 不能满足 v3 `MetadataExtractionResult` 的证据定位要求。
- 当前 `src/schemas/payload/document-metadata-extraction-output.schema.json` 只把 `evidence` 定义为对象或 null，但服务层还兼容字符串 evidence；正式版本应统一为对象并在前端拒绝无法定位的证据。

## `画布抽取.json`

### 输入

```text
sectionId: string，必填；代码限制为数字层级编号
annotations: arrayObject，必填
```

### 输出

```json
{
  "result": {
    "sectionId": "...",
    "annotations": [{ "tag": "...", "values": ["..."] }]
  }
}
```

### 与 v3 的不兼容点

- v3 生成 `section-<documentId>-<序号>`，不满足旧正则。
- v3 Service 需要 `document_metadata_collection`，旧 Tool 使用 `result` 外壳。
- 使用前必须在 Workflow 或前端增加明确的 envelope adapter，不能靠 `as` 强转。
