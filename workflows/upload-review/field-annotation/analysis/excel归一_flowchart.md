# excel归一

## 1. 工作流摘要

这是一个工作流工具（`plugin`），不包含 AI 推理。它接收当前 Sheet 的列数组，对列序号、源表头、样例值、候选 tag、置信度和复核标记做确定性 Schema 拼接，输出 `field_mapping_collection`。

## 2. 节点类型分布

| 节点类型 | 数量 | 说明 |
|---|---:|---|
| `pluginInput` | 1 | 接收 Sheet 名和列数组 |
| `code` | 1 | 生成字段映射 Schema |
| `pluginOutput` | 1 | 输出 schema |
| `pluginConfig` | 1 | 工具配置 |

## 3. 核心执行链路

1. 接收 `sheetName` 和非空 `columns`。
2. 按列位置生成 `field_mapping_collection`。
3. 对空 tag、低置信度和显式复核列生成 `reviewFields`。
4. 返回结果，由前端将 tag 映射到 canonical metadata key。

## 4. Mermaid 流程图

```mermaid
flowchart TD
    INPUT["工具输入: Sheet 名 + columns"] --> NORMALIZE["代码运行: 清洗列值与列序号"]
    NORMALIZE --> BUILD["代码运行: 拼接 field_mapping_collection"]
    BUILD --> OUTPUT["工具输出: schema"]
```

## 5. 潜在风险和优化建议

- Tool 不负责语义识别，输入 tag 仍然必须由字段 Agent 或用户提供。
- 输出 `tableId = current` 只是占位，前端必须保留真实 target/table/file/sheet 作用域。
- Tool 输出的 `key` 不能直接覆盖 canonical key；前端仍需调用 `metadataRegistry`。
