# 申请辅助审核 / 合同审核场景 · Workflow 与前端 Action 配置备注

## 结论

工作区提供的 `AI辅助合同审核.json` 是“按 Section 并行抽取合同审核要素”的 Workflow，不是当前 v3 `AuditView.vue` 所需的完整审批结论 Workflow。它可以复用“Section 批处理 + 规则知识库 + Tool 输出”的结构，但必须在输出协议、制度来源和前端确认门禁上重新对齐。

```text
UploadReview 文档解析
  → document sections
  → audit.review Workflow
  → audit_review_collection 草案
  → AuditConclusion normalize
  → 人工修改 / 批注
  → confirmAuditReview()
  → 仅确认快照可预览与导出
```

## 1. Workflow 解析

### `AI辅助合同审核.json`

节点链路：

1. `workflowStart` 接收 JSON 字符串。
2. `解析合同文档并拆分 sections` 解析输入并补齐 `sectionId`。
3. `校验输入` 判断是否存在 `sections` 错误。
4. 无错误时进入 `parallelRun`，最大并发 5，失败重试 3 次。
5. 每个 Section 进入“合同审批审核 Agent”。
6. Agent 连接合同审核字段知识库。
7. Agent 调用 `审批匹配` Tool。
8. 输出当前 Section 的 schema 结果，回传并行结果。
9. 输入错误走固定错误回复。

Agent 明确要求：

- 只处理当前 Section；
- tag 来自知识库中文字段；
- values 和 evidence.quote 必须来自原文；
- 不输出 key、label、columns、tables；
- 没有可审核内容也要返回空 annotations；
- history 为 0，适合单次材料处理。

## 2. 当前风险

### 2.1 输出协议不是 `audit_review_collection`

当前 Agent 输出的结构仍是：

```json
{
  "templateType": "document_metadata_collection",
  "results": [
    {
      "sectionId": "...",
      "annotations": [
        {
          "tag": "合同金额",
          "values": ["..."],
          "annotation": "...",
          "evidence": { "quote": "..." }
        }
      ]
    }
  ]
}
```

这可以作为“要素抽取”结果，但不能直接代表：

- `pass / warn / fail`；
- 制度条款是否满足；
- 审核结论；
- 人工复核状态。

当前 `AuditView.vue` 的 `collectAuditItems()` 能兼容读取这种结构，但它把所有 AI 项初始设为 `warn`，因此只能作为草稿输入，不能作为最终审核结论。

### 2.2 制度规则没有稳定进入 AI

当前 Workflow 使用“合同审核字段知识库”，主要解决字段标签和字段说明，不等同于审核制度知识库。若要生成可追溯的审批结论，必须：

- 增加制度 / 规则知识库检索；或
- 在前端输入中传入经过确认的 `ruleRef` / `ruleText`；或
- 将 Workflow 改造成“证据抽取 → 规则检查 → 结论生成”的明确链路。

没有规则来源时，前端只能展示“AI 识别的材料要素”，不能展示“制度审核通过”。

### 2.3 Tool 资产未随工作区提供

Workflow 内 `审批匹配` 使用：

```text
pluginId = 6a718ba283df617b9dca22f9
```

但当前工作区没有对应独立 Tool JSON。它必须补档并确认：

- plugin 输入：`sectionId`、`annotations` 是否一致；
- 输出外壳；
- 是否保留 `annotation` 和 `evidence`；
- 是否仍使用 `document_metadata_collection`；
- 版本是否与线上 App 一致。

### 2.4 `sectionId` 兼容性

Workflow 会在解析代码中补齐 `section-1` 形式的 ID；v3 文档模型使用文档级稳定 ID。建议改为：

```text
前端生成 documentId / sectionId
→ Workflow 原样回传
→ 前端按 documentId 校验结果归属
```

不要让 Workflow 重新生成前端引用 ID。

## 3. 推荐的审核输出契约

建议新建 `audit_review_collection`：

```json
{
  "templateType": "audit_review_collection",
  "schemaVersion": "1.0",
  "documentId": "doc-1",
  "results": [
    {
      "sectionId": "section-doc-1-0001",
      "items": [
        {
          "itemId": "stable-from-workflow-or-front-end",
          "status": "pass | warn | fail | unknown",
          "conclusion": "简短审核结论",
          "ruleReference": "规则编号或知识库来源",
          "evidence": { "quote": "必须存在于当前 Section" },
          "confidence": 0.0,
          "requiresReview": true
        }
      ]
    }
  ]
}
```

前端仍需执行：

```text
unknown
→ 只接受当前 documentId / sectionId
→ 校验证据 quote 是否属于当前 Block
→ status 枚举归一
→ 映射为 AuditConclusion 草稿
→ 人工修改
→ confirmAuditReview()
```

## 4. 当前前端 Action 对照

| 前端入口 | Action ID | 当前实现 / 目标 | FastGPT 关系 | 确认要求 |
|---|---|---|---|---|
| 切换申请类型 | `audit.scene.switch` | `switchScene()` | 不调用 AI | 必须确认，清空未确认草稿 |
| 切换步骤 | `audit.step.view` | `gotoStep()` | 不调用 AI | 只读；导出步骤仍受门禁 |
| 添加材料 | `audit.material.upload.open` | 打开 UploadReview | 不调用 AI | 用户选择文件 |
| AI 辅助对齐 | `audit.document.align` | 调用 UploadReview Page API | `fastgpt.fieldAnnotation` / `fastgpt.documentMetadata` | 必须确认 / 可取消 |
| AI 辅助审批 | `audit.review.generate` | `runAuditReviewWithSections()` | `audit.review` | 生成草案，必须人工确认 |
| 编辑结论 | `audit.conclusion.edit` | 结论卡 Use Case | 不调用 AI | 必须确认，重新失效确认快照 |
| 删除结论 | `audit.conclusion.remove` | 结论卡 Use Case | 不调用 AI | 高风险、必须确认 |
| 确认审核结论 | `audit.review.confirm` | `confirmAuditDraft()` / `confirmAuditReview()` | 不调用 AI | 必须显式确认 |
| 导出报告 | `audit.report.export` | Word / PDF 导出 | 不调用 AI | 仅确认快照可导出 |

## 5. 下一步 Action 设计建议

下一步不应先让审核 Workflow 直接决定 `AuditConclusion.status`。建议分两步：

1. 先冻结“证据抽取结果”协议，补齐缺失 Tool 导出，并与当前 `audit-review` Service 对齐。
2. 再设计“规则检查 / 审核结论” Workflow，明确制度知识库、规则来源、status 责任和异常兜底。

可新增但暂不执行的动作：

```text
audit.review.generateEvidenceDraft
  → 只生成证据草稿

audit.review.generateDecisionDraft
  → 基于已确认规则和证据生成 pass/warn/fail 草稿
```

两个 Action 都不得跳过 `validateAuditReviewDraft()` 和确认快照。
