# AI 辅助合同审核

## 1. 工作流摘要

该高级编排接收 JSON 字符串形式的合同 Section 集合，先做输入解析和错误判断，再对各 Section 进行并行审核。每个 Section 由合同审核 Agent 结合字段知识库识别合同审批要素，并调用审批匹配 Tool 返回结构化结果，最后汇总为并行结果。

当前输出更接近“合同审批要素 / 证据草稿”，不是最终的 pass/warn/fail 审批结论。前端必须经过结果归一、证据校验、人工修改和确认快照后才能导出。

## 2. 节点类型分布

| 节点类型 | 数量 | 说明 |
|---|---:|---|
| `answerNode` | 2 | 正常结果与输入错误回复 |
| `workflowStart` | 1 | 接收用户 JSON 字符串 |
| `parallelRun` | 1 | 并行处理多个 Section |
| `loopStart` / `loopEnd` | 1 / 1 | 并行子流程的当前 Section 输入与结果 |
| `code` | 1 | 解析并校验 Section 集合 |
| `tools` | 1 | 合同审核 Agent |
| `datasetSearchNode` | 1 | 合同审核字段知识库 |
| `pluginModule` | 1 | 审批匹配 Tool |
| `ifElseNode` | 1 | 输入错误分流 |

## 3. 核心执行链路

1. 前端或调用方提交 `documentId / filename / target / sections` JSON。
2. Code 节点提取 sections，缺失或为空时进入输入错误回复。
3. 正常输入进入并行容器，最多同时处理 5 个 Section，单项最多重试 3 次。
4. Agent 只处理当前 Section，调用合同字段知识库，要求原文证据不能脱离当前 Section。
5. Agent 调用审批匹配 Tool，返回当前 Section 的结构化片段。
6. 前端接收结果后不得直接视为审批结论；应映射为草稿并进入人工确认链路。

## 4. Mermaid 流程图

```mermaid
flowchart TD
    START["开始: 接收合同 Section JSON"] --> PARSE["代码运行: 解析并校验 sections"]
    PARSE -->|invalid_input| ERROR["指定回复: 返回输入错误"]
    PARSE -->|valid_input| PARALLEL["并行执行: 按 Section 批处理"]
    subgraph SECTION_REVIEW["当前 Section 审核子流程"]
        LOOP["循环开始: 读取当前 Section"] --> AGENT["工具调用: 合同审核 Agent"]
        AGENT --> KB["知识库搜索: 合同审核字段"]
        AGENT --> TOOL["工具: 审批匹配"]
        TOOL --> SECTION_OUT["返回当前 Section 结构化结果"]
    end
    PARALLEL --> SECTION_REVIEW
    SECTION_OUT --> RESULT["结束: 返回审核要素草稿"]
```

## 5. 潜在风险和优化建议

- 当前结果外壳仍是 `document_metadata_collection` 风格，不能直接表达审核状态。建议新增 `audit_review_collection` 并把 `status / ruleReference / evidence / requiresReview` 固定下来。
- Workflow 内部会补 `section-1` 等 ID，而 v3 文档模型生成稳定文档级 Section ID。应改为原样回传前端 ID。
- `审批匹配` Tool 的独立导出物未在工作区提供，需补档并锁定 plugin 版本。
- 当前知识库名称偏向字段映射，若要生成制度审核结论，必须增加制度/规则来源；否则只能称为要素抽取。
- 并行失败结果需要由汇总节点显式补齐，不能只依赖成功结果数组；前端应识别缺失 Section 并显示待人工复核。
