# 画布辅助字段标注

## 1. 工作流摘要

该高级编排面向前端一次提交一个文档 Section 的场景。Workflow 解析 `filename / target / tableId / sectionId / content`，根据任务 ID 判断是否切换 Section；切换时清理内部历史，然后调用 Section 元数据 Agent、字段知识库和画布抽取 Tool，返回当前 Section 结果。

## 2. 节点类型分布

| 节点类型 | 数量 | 说明 |
|---|---:|---|
| `workflowStart` | 1 | 接收单 Section JSON |
| `code` | 1 | 解析和校验 Section 上下文 |
| `ifElseNode` | 1 | 判断是否切换 Section |
| `variableUpdate` | 2 | 清理历史、保存任务 ID 和结果 |
| `tools` | 1 | Section 元数据 Agent |
| `datasetSearchNode` | 1 | 字段映射知识库 |
| `pluginModule` | 1 | 画布抽取 Tool |
| `answerNode` | 1 | 返回当前 Section 结果 |

## 3. 核心执行链路

1. 前端提交单个 Section 和其文档上下文。
2. Code 节点验证 `action / target / tableId / sectionId / content`。
3. 任务变化时清理 Workflow 内部历史，避免不同 Section 之间互相污染。
4. Agent 检索字段映射知识库，只从当前 Section 正文提取明确业务值。
5. Tool 合并同标签值并返回当前 Section 结果。
6. 前端重新验证证据和 Section 归属，再进入人工确认。

## 4. Mermaid 流程图

```mermaid
flowchart TD
    START["开始: 接收单 Section JSON"] --> PARSE["代码运行: 解析 Section 上下文"]
    PARSE --> ROUTE["判断器: 是否切换 Section"]
    ROUTE -->|same_section| AGENT["工具调用: Section 元数据 Agent"]
    ROUTE -->|new_section| RESET["变量更新: 清理历史并保存任务 ID"]
    RESET --> AGENT
    AGENT --> KB["知识库搜索: 字段映射"]
    AGENT --> TOOL["工具: 画布抽取"]
    TOOL --> SAVE["变量更新: 保存当前 Section 结果"]
    TOOL --> RESULT["指定回复: 返回当前 Section 结果"]
```

## 5. 潜在风险和优化建议

- 旧 Tool 的 Section ID 正则与 v3 文档模型不兼容，应改为前端 ID 原样回传。
- 旧 Tool 的 `result` 外壳不能直接交给当前 `document-metadata.service.ts`，需要显式 adapter。
- Workflow 只提供字段映射知识库，不足以支撑制度审核结论。
- 内部 history 清理是平台会话状态，不应替代前端 AbortController、runId 和 document session 隔离。
