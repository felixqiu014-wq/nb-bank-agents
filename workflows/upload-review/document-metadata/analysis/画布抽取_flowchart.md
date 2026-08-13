# 画布抽取

## 1. 工作流摘要

这是一个早期文档 Section 工具，接收层级编号 Section ID 和 annotations，合并同标签候选值，返回 `{ result: { sectionId, annotations } }`。

## 2. 节点类型分布

| 节点类型 | 数量 | 说明 |
|---|---:|---|
| `pluginInput` | 1 | 接收 Section ID 和标注 |
| `code` | 1 | 校验层级编号并合并值 |
| `pluginOutput` | 1 | 输出 result |
| `pluginConfig` | 1 | 工具配置 |

## 3. 核心执行链路

1. 校验 Section ID 是否为 `1 / 1.1 / 1.1.2` 形式。
2. 合并同一 tag 的 values 并去重。
3. 返回当前 Section 结果。

## 4. Mermaid 流程图

```mermaid
flowchart TD
    INPUT["工具输入: 层级 Section ID + annotations"] --> VALIDATE["代码运行: 校验 Section ID"]
    VALIDATE --> MERGE["代码运行: 合并候选值"]
    MERGE --> OUTPUT["工具输出: result"]
```

## 5. 潜在风险和优化建议

- v3 文档模型生成 `section-<documentId>-<序号>`，与旧正则不兼容。
- 输出 envelope 不是当前 `document_metadata.service.ts` 的 canonical 外壳。
- 只适合作为历史兼容参考，不建议直接绑定新 Service。
