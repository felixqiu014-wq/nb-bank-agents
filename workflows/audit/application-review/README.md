# 申请辅助审核 · 合同材料审核 Workflow

## 资产

- `workflows/AI辅助合同审核.json`
- `analysis/AI辅助合同审核.cleaned.json`
- `analysis/AI辅助合同审核_flowchart.md`

## 当前定位

该 Workflow 负责“合同 Section 审核要素 / 原文证据草稿”的并行抽取：

```text
sections
  → 并行 Section Agent
  → 字段知识库
  → 审批匹配 Tool
  → 当前 Section 结构化结果
```

它不是当前 `AuditView.vue` 的完整审批决定器。缺少稳定的 `pass/warn/fail`、制度条款来源、正式 Tool 导出和缺失 Section 汇总策略时，前端只能把结果当作 AI 草稿。

## 前端绑定

| 层 | 当前状态 |
|---|---|
| Service | `streamAuditReview()`，当前位于 `services/audit/audit-review.ts` |
| Config | `FASTGPT_AUDIT_REVIEW_CONFIG` |
| 页面 Action | `audit.review.generate` 已在 `src/agent-actions/audit-actions.ts` 定义 |
| Runtime 接入 | `AuditView.vue` 尚未像 FinancingView 一样接入 `agentActions / resolveActions`，当前仍使用旧 Bot 配置与页面调用 |
| 确认门禁 | `validateAuditReviewDraft()` → `confirmAuditReview()` |
| 导出门禁 | 只有确认快照可以进入报告预览和 Word/PDF 导出 |

## 下一步设计前的前置条件

1. 补齐 `审批匹配` Tool 的独立导出物。
2. 冻结 `audit_review_collection` 输出契约。
3. 明确制度知识库或 `ruleRef/ruleText` 来源。
4. 将 Workflow 生成的结果映射为 `AuditConclusion` 草稿，再接人工编辑和确认。
5. 再把 `createAuditAgentActions()` 接入 `AuditView.vue`，避免 Action 定义存在但运行时不可用。
