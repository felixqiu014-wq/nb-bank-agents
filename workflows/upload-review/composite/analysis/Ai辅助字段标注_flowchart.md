# AI 辅助字段标注

## 1. 工作流摘要

该高级编排是一个历史复合 Workflow，同时处理表格字段映射和文档 Section 元数据抽取。它先解析前端 JSON，再按类型分流：表格走字段映射 Agent；文档走 Section 并行标注 Agent。两条链路都调用字段知识库和同一个双协议 Tool，最后返回结构化 schema。

## 2. 节点类型分布

| 节点类型 | 数量 | 说明 |
|---|---:|---|
| `tools` | 2 | 表格 Agent、Section Agent |
| `datasetSearchNode` | 2 | 两条链路各自检索字段知识库 |
| `pluginModule` | 2 | 两条链路共用双协议字段归一 Tool |
| `code` | 2 | 输入协议解析、Section 拆分 |
| `ifElseNode` | 2 | 文件/协议分流、历史任务判断 |
| `parallelRun` | 1 | 文档 Sections 并行处理 |
| `variableUpdate` | 2 | 保存 schema 和任务状态 |
| `answerNode` | 2 | 普通结果回复 |

## 3. 核心执行链路

1. 解析 `userChatInput`，提取协议类型、文件名、Sheet、列或 Sections。
2. 表格协议进入字段映射 Agent，文档协议进入 Section 拆分和并行标注。
3. Agent 使用字段知识库确定中文 tag，不应把知识库内容当业务值。
4. Tool 负责结果外壳和去重，不负责前端 canonical key 映射。
5. 前端按 `field_mapping_collection` 或 `document_metadata_collection` 分别归一，并在人工确认后保存。

## 4. Mermaid 流程图

```mermaid
flowchart TD
    START["开始: 接收前端 JSON"] --> PARSE["代码运行: 解析协议与上下文"]
    PARSE --> ROUTE["判断器: 识别表格或文档协议"]
    ROUTE -->|field_annotation| FIELD_AGENT["工具调用: 字段映射 Agent"]
    FIELD_AGENT --> FIELD_KB["知识库搜索: 字段映射"]
    FIELD_AGENT --> FIELD_TOOL["工具: 字段归一化"]
    FIELD_TOOL --> FIELD_RESULT["返回: field_mapping_collection"]
    ROUTE -->|document_metadata| SECTION_PARSE["代码运行: 拆分 Sections"]
    SECTION_PARSE --> PARALLEL["并行执行: 按 Section 标注"]
    subgraph SECTION_FLOW["Section 标注子流程"]
        SECTION_START["循环开始: 当前 Section"] --> DOC_AGENT["工具调用: Section 元数据 Agent"]
        DOC_AGENT --> DOC_KB["知识库搜索: 字段映射"]
        DOC_AGENT --> DOC_TOOL["工具: 字段归一化"]
        DOC_TOOL --> DOC_RESULT["返回: document_metadata_collection"]
    end
    PARALLEL --> SECTION_FLOW
```

## 5. 潜在风险和优化建议

- 一个 Workflow 同时承载两个协议，造成 App、Tool、Prompt、异常和测试耦合。建议拆成 `field-annotation` 和 `document-metadata` 两个 Workflow。
- 文件类型分流使用扩展名变量的模糊包含条件，不能可靠区分 Excel/CSV 与文档 JSON；应由前端显式传 `protocol`。
- 文档并行链路与当前前端单 Section 请求重复；建议前端控制并发和取消，FastGPT Workflow 保持单 Section。
- `latestSchema`、`latestFilename` 属于 Workflow 内部状态，不能替代前端 session 和文档状态。
- Tool 仍输出模型候选结构，前端必须重新做 tag → canonical field 的映射和 evidence 校验。
