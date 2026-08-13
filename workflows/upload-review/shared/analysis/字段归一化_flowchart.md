# 字段归一化

## 1. 工作流摘要

这是一个迁移期双协议工作流工具。它根据 `type` 在 `document_metadata` 和 `field_annotation` 两种输出协议间切换：文档分支生成 metadata collection，表格分支生成 field mapping collection。

## 2. 节点类型分布

| 节点类型 | 数量 | 说明 |
|---|---:|---|
| `pluginInput` | 1 | 接收双协议输入 |
| `code` | 1 | 根据 type 选择并拼接结果 |
| `pluginOutput` | 1 | 输出 schema |
| `pluginConfig` | 1 | 工具配置 |

## 3. 核心执行链路

1. 接收 `type`、文档 Section 字段或表格 columns。
2. `document_metadata` 分支合并 tag / values。
3. `field_annotation` 分支生成列映射、复核字段和置信度。
4. 返回统一 `schema`。

## 4. Mermaid 流程图

```mermaid
flowchart TD
    INPUT["工具输入: type + 文档或表格数据"] --> ROUTE["代码运行: 按协议分支"]
    ROUTE -->|document_metadata| DOC["代码运行: 合并 Section annotations"]
    ROUTE -->|field_annotation| FIELD["代码运行: 拼接列 mapping schema"]
    DOC --> OUTPUT["工具输出: schema"]
    FIELD --> OUTPUT
```

## 5. 潜在风险和优化建议

- 双协议耦合导致 App、输入、输出、测试和人工门禁互相影响。
- 新 Workflow 不应继续使用该 Tool；最终应拆出两个独立 Tool。
- `type` 必须由调用方锁定，不能让模型自行改写。
