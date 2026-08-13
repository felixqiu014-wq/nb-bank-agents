# docx归一

## 1. 工作流摘要

这是一个工作流工具（`plugin`），接收单个 Section 的 `sectionId` 和 annotations，按 tag 合并候选 values 并去重，输出 `document_metadata_collection`。

## 2. 节点类型分布

| 节点类型 | 数量 | 说明 |
|---|---:|---|
| `pluginInput` | 1 | 接收 Section 标注 |
| `code` | 1 | 合并标签和值 |
| `pluginOutput` | 1 | 输出 metadata collection |
| `pluginConfig` | 1 | 工具配置 |

## 3. 核心执行链路

1. 校验 `sectionId` 和 `annotations`。
2. 按 tag 合并多个候选值并去重。
3. 返回 `document_metadata_collection` 片段。

## 4. Mermaid 流程图

```mermaid
flowchart TD
    INPUT["工具输入: sectionId + annotations"] --> MERGE["代码运行: 合并同标签候选值"]
    MERGE --> OUTPUT["工具输出: document_metadata_collection"]
```

## 5. 潜在风险和优化建议

- 当前 Tool 丢失 evidence、annotation、confidence 和 requiresReview，不能满足 v3 文档定位和人工复核协议。
- `documentId` 为空；前端必须在外层补充文档作用域并校验结果归属。
- 不应把此 Tool 输出直接当作已确认业务字段。
