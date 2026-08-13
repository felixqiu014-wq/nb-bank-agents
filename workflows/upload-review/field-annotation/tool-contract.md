# 表格字段标注 Tool 契约审查

## `excel归一.json`

### 输入

```text
sheetName: string，可选
columns: arrayObject，必填
```

每个列对象当前按代码实际读取：

```text
columnIndex: number，可回退为数组索引
name: string，可选，源表头
 tag: string，可为空或 __ignore__
value: string[]，列样例值
confidence: number，可选
reason: string，可选
requiresReview / review: boolean，可选
```

### 输出

```json
{
  "schemaVersion": "1.1",
  "templateType": "field_mapping_collection",
  "schemas": [{
    "schemaId": "current",
    "target": { "tableId": "current", "sheetName": "..." },
    "range": { "rowCount": 0, "columnCount": 0 },
    "columns": []
  }],
  "reviewFields": [],
  "lowConfidenceFields": [],
  "emptyFields": []
}
```

### 实际边界

- 这是确定性 Code Tool，不是语义识别模型。
- `key` 基本来自输入 `tag`，不能把 Tool 输出当作 canonical metadata key。
- `tableId = current` 是占位作用域；前端必须以当前 `target/tableId/file/sheet` 重新绑定。
- 结果交给 `normalizeSchema()` 和 `applySchemaToActiveTable()`，低置信度字段保留人工复核标记。

### 与 v3 Schema 的差异

当前 `src/schemas/tool/field-normalization-input.schema.json` 的列项使用 `additionalProperties: false`，没有声明 `confidence / reason / requiresReview`；但 `excel归一` 的 Code 会读取这些字段。当前 `field-normalization-output.schema.json` 要求顶层 `columns`，而 Tool 实际主要输出 `schemas[0].columns`，并通过 `reviewFields / lowConfidenceFields / emptyFields` 扩展结果。

因此该 Tool 不能直接被当作 v3 canonical Schema：

```text
外部 Tool output
  → 兼容 envelope normalize
  → 读取 columns 或 schemas[0].columns
  → 运行时校验
  → metadataRegistry 匹配
  → 页面草稿
```

后续应选择其一：统一 Tool 输出为顶层 `columns`，或更新 v3 Schema / Service 使嵌套 `schemas[0].columns` 成为明确兼容格式；不能继续依赖宽松断言。
