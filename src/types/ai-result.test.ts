/**
 * AI 结果 UI 契约类型层测试（契约 §2/§3/§4 的编译期断言 + 来源徽标默认文案运行时断言）。
 *
 * 编译期断言用类型工具 Expect/Equal 与 @ts-expect-error 负向断言，确保：
 * - AiGateState 八态、AiResultStage 判别联合、ResultOrigin 枚举与契约 §2/§3 完全一致；
 * - done 必带 gate、error 必带 retryable（入口约束）；
 * - AiConfirmPayload / AiAuditEntry / AiGateEvent 的必填字段与载荷结构不漂移。
 *
 * 运行时断言覆盖契约 §2.2 的来源徽标默认文案派生与防伪规则（rule/mock 不得含「AI」字样）。
 */

import { describe, expect, it } from "vitest";
import {
  CONTENT_VARIANTS,
  DEFAULT_ORIGIN_LABEL,
  contentMatchesVariant,
  deriveDefaultProvenanceLabel,
  isAiResultContent,
  legacyPropsToContent,
  type AiAuditEntry,
  type AiConfirmPayload,
  type AiFieldValue,
  type AiGateEvent,
  type AiGateState,
  type AiReportDraft,
  type AiResultBandContent,
  type AiResultCardContent,
  type AiResultCardProps,
  type AiResultChatAction,
  type AiResultChatContent,
  type AiResultContent,
  type AiResultFieldContent,
  type AiResultOpinion,
  type AiResultOpinionContent,
  type AiResultReportContent,
  type AiResultStage,
  type AiResultVariant,
  type AiResultVerdict,
  type Provenance,
  type ResultOrigin,
} from "./ai-result";

/* ---------------- 编译期断言工具 ---------------- */

/** 编译通过即 A 与 B 完全一致（TS 类型级断言）。 */
type Expect<T extends true> = T;
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;

/* ---------------- 编译期断言：类型与契约 §2/§3/§4 一致 ---------------- */

// AiGateState 八态一一对应，无遗漏态（契约验收清单）。
export type _gate_states = Expect<
  Equal<
    AiGateState,
    | "none"
    | "pending"
    | "confirming"
    | "confirmed"
    | "rejected"
    | "stale"
    | "failed"
    | "rolled-back"
  >
>;

// ResultOrigin 五源（rule/mock/ai/hybrid/human，契约 §2.1）。
export type _origins = Expect<
  Equal<ResultOrigin, "rule" | "mock" | "ai" | "hybrid" | "human">
>;

// AiResultStage.done 必须携带 gate（入口约束 §3.3），且 gate 类型即 AiGateState。
export type _done_gate = Expect<
  Equal<Extract<AiResultStage, { kind: "done" }>["gate"], AiGateState>
>;

// AiResultStage.error 必须携带 retryable（可重试语义 §3.3）。
export type _error_retryable = Expect<
  Equal<Extract<AiResultStage, { kind: "error" }>["retryable"], boolean>
>;

// AiGateEvent 载荷结构：retry 保留 supersededResultId（供宿主审计，§4.3）；
// confirm-success 携带 after（§4.3）。
export type _retry_payload = Expect<
  Equal<
    Extract<AiGateEvent, { type: "retry" }>["supersededResultId"],
    string | undefined
  >
>;
export type _confirm_success_payload = Expect<
  Equal<Extract<AiGateEvent, { type: "confirm-success" }>["after"], unknown>
>;

// AiConfirmPayload / AiAuditEntry 必填字段不漂移（§4.2/§4.5）。
export type _payload_keys = Expect<
  Equal<
    keyof AiConfirmPayload,
    | "resultId"
    | "confirmationId"
    | "before"
    | "after"
    | "reason"
    | "basedOnRevision"
  >
>;
export type _audit_keys = Expect<
  Equal<
    keyof AiAuditEntry,
    | "kind"
    | "resultId"
    | "supersededResultId"
    | "confirmationId"
    | "by"
    | "at"
    | "before"
    | "after"
    | "reason"
    | "basedOnRevision"
  >
>;

// ---------------- 内容契约 AiResultContent（§3.7） ----------------

// AiResultContent 六成员判别联合，与 §3.6 变体矩阵一一对应（§3.7.2）。
export type _content_variants = Expect<
  Equal<
    AiResultContent["variant"],
    "card" | "band" | "field" | "report" | "chat" | "opinion"
  >
>;

// AiResultVariant 从 content 判别字段派生（单一事实来源，§3.7.2）。
export type _variant_derived = Expect<
  Equal<AiResultVariant, AiResultContent["variant"]>
>;

// 每个 variant 只声明自己的内容字段：field 变体没有 items/verdict/…（§3.7.2/§3.7.3）。
export type _field_content_keys = Expect<
  Equal<
    keyof AiResultFieldContent,
    "variant" | "fields" | "lowConfidenceThreshold"
  >
>;
export type _report_content_keys = Expect<
  Equal<keyof AiResultReportContent, "variant" | "report">
>;
export type _band_content_keys = Expect<
  Equal<keyof AiResultBandContent, "variant" | "title" | "summary" | "evidence">
>;

// field/report 内容载体必填（§3.7.2）。
export type _field_content_required = Expect<
  Equal<AiResultFieldContent["fields"], AiFieldValue[]>
>;
export type _report_content_required = Expect<
  Equal<AiResultReportContent["report"], AiReportDraft>
>;

// legacy 平铺字段与 content 共用同一命名类型，无双定义漂移（§3.7.2/§3.7.6）。
export type _verdict_shared = Expect<
  Equal<AiResultCardProps["verdict"], AiResultCardContent["verdict"]>
>;
export type _opinion_shared = Expect<
  Equal<AiResultCardProps["opinion"], AiResultOpinionContent["opinion"]>
>;
export type _chat_action_shared = Expect<
  Equal<AiResultCardProps["chatAction"], AiResultChatContent["chatAction"]>
>;

// AiResultCardProps.content 为可选 AiResultContent（向后兼容，§3.7.6）。
export type _props_content = Expect<
  Equal<AiResultCardProps["content"], AiResultContent | undefined>
>;

describe("类型契约编译期断言（契约 §2/§3/§4）", () => {
  it("负向断言：非法结构一律编译失败（宁缺毋伪装）", () => {
    // done 缺少必填 gate 字段，应编译失败。
    // @ts-expect-error —— done 必须携带 gate
    void ({ kind: "done" } satisfies AiResultStage);

    // origin 必须是合法枚举，未知来源不渲染任何徽标（契约 §2.2）。
    // @ts-expect-error —— 非法来源
    void ({ origin: "robot" } satisfies Provenance);

    // gate 不允许八态之外的值。
    // @ts-expect-error —— 非法 gate 态
    void ("unknown" as string satisfies AiGateState);

    // AiConfirmPayload.resultId / confirmationId 必填。
    // @ts-expect-error —— 确认载荷缺少 resultId
    void ({ confirmationId: "c-1" } satisfies AiConfirmPayload);

    // AiAuditEntry.by / at 必填（§4.5 审计至少含 by/at）。
    // prettier-ignore
    // @ts-expect-error —— 审计记录缺少 by
    void ({ kind: "confirm", resultId: "r-1", at: "2025-01-01T00:00:00.000Z" } satisfies AiAuditEntry);

    // 事件 type 必须是已知枚举。
    // @ts-expect-error —— 未知事件
    void ({ type: "approve" } satisfies AiGateEvent);
  });

  it("负向断言：AiResultContent 不匹配内容 / 未知 variant 一律编译失败（§3.7.2/§3.7.5）", () => {
    // field 变体不允许携带 card 专属字段 items（每个 variant 只声明自己的字段，§3.7.2）。
    // prettier-ignore
    // @ts-expect-error —— field 变体没有 items
    void ({ variant: "field", fields: [], items: [] } satisfies AiResultContent);

    // 未知 variant 编译失败（§3.7.5「未知 variant」）。
    // @ts-expect-error —— 未知 variant
    void ({ variant: "table" } satisfies AiResultContent);

    // report 变体缺少必填内容载体 report（§3.7.2）。
    // @ts-expect-error —— report 变体必须携带 report
    void ({ variant: "report" } satisfies AiResultContent);

    // field 变体缺少必填内容载体 fields（§3.7.2）。
    // @ts-expect-error —— field 变体必须携带 fields
    void ({ variant: "field" } satisfies AiResultContent);
  });
});

/* ---------------- 运行时断言：来源徽标默认文案（契约 §2.2） ---------------- */

describe("来源徽标默认文案（契约 §2.2）", () => {
  it("覆盖全部五个来源", () => {
    expect(Object.keys(DEFAULT_ORIGIN_LABEL).sort()).toEqual([
      "ai",
      "human",
      "hybrid",
      "mock",
      "rule",
    ]);
  });

  it("按 origin 派生默认文案", () => {
    expect(deriveDefaultProvenanceLabel("rule")).toBe("规则判定");
    expect(deriveDefaultProvenanceLabel("mock")).toBe("演示数据");
    expect(deriveDefaultProvenanceLabel("ai")).toBe("AI 生成");
    expect(deriveDefaultProvenanceLabel("hybrid")).toBe("规则 + AI");
    expect(deriveDefaultProvenanceLabel("human")).toBe("人工录入");
  });

  it("防伪：rule/mock 默认文案不得含「AI」字样（契约 §3.5）", () => {
    expect(deriveDefaultProvenanceLabel("rule")).not.toContain("AI");
    expect(deriveDefaultProvenanceLabel("mock")).not.toContain("AI");
    // hybrid/ai 允许「AI」字样（来源事实如此）。
    expect(deriveDefaultProvenanceLabel("ai")).toContain("AI");
  });
});

/* ---------------- 运行时断言：契约示例结构可用 ---------------- */

describe("契约示例结构（运行时类型可用性）", () => {
  it("AiResultStage：done 携带 gate（入口约束 §3.3）", () => {
    const stage: AiResultStage = { kind: "done", gate: "pending" };
    expect(stage.kind).toBe("done");
    expect(stage.gate).toBe("pending");
  });

  it("Provenance：rule 来源显式声明「非 AI 生成」并携带 basedOnRevision", () => {
    const provenance: Provenance = {
      origin: "rule",
      label: "制度规则复核",
      detail: "本结论由制度规则生成，非 AI 生成",
      engine: "buildOpinion",
      streamed: false,
      basedOnRevision: "rev-7",
    };
    expect(provenance.origin).toBe("rule");
    expect(provenance.streamed).toBe(false);
    expect(provenance.basedOnRevision).toBe("rev-7");
  });

  it("AiConfirmPayload / AiAuditEntry：确认载荷与 retry 审计结构（§4.5）", () => {
    const payload: AiConfirmPayload = {
      resultId: "r-1",
      confirmationId: "c-1",
      before: { status: "draft" },
      basedOnRevision: "rev-7",
    };
    const entry: AiAuditEntry = {
      kind: "retry",
      resultId: "r-2",
      supersededResultId: "r-1",
      by: "local-user",
      at: "2025-01-01T00:00:00.000Z",
    };
    expect(payload.confirmationId).toBe("c-1");
    expect(payload.before).toEqual({ status: "draft" });
    expect(entry.supersededResultId).toBe("r-1");
    expect(entry.by).toBe("local-user");
  });
});

/* ---------------- 运行时断言：AiResultContent 守卫与兼容工具（契约 §3.7） ---------------- */

describe("AiResultContent 运行时守卫与兼容工具（契约 §3.7）", () => {
  it("CONTENT_VARIANTS 覆盖六种 variant，单一来源（§3.7.2）", () => {
    expect([...CONTENT_VARIANTS].sort()).toEqual([
      "band",
      "card",
      "chat",
      "field",
      "opinion",
      "report",
    ]);
  });

  it("isAiResultContent：六种合法 content 全部通过（§3.7.2）", () => {
    expect(
      isAiResultContent({
        variant: "card",
        title: "结论",
        summary: "s",
        items: [],
        evidence: [],
      }),
    ).toBe(true);
    expect(isAiResultContent({ variant: "band", summary: "一句话" })).toBe(
      true,
    );
    expect(isAiResultContent({ variant: "field", fields: [] })).toBe(true);
    expect(
      isAiResultContent({
        variant: "report",
        report: { draftId: "d1", baseText: "a", draftText: "b" },
      }),
    ).toBe(true);
    expect(
      isAiResultContent({
        variant: "chat",
        summary: "hi",
        chatAction: { actionId: "a1", description: "d" },
      }),
    ).toBe(true);
    expect(
      isAiResultContent({
        variant: "opinion",
        opinion: { type: "approve", text: "通过" },
      }),
    ).toBe(true);
  });

  it("isAiResultContent：未知 variant / 结构非法 / 非对象一律拒绝（§3.7.5）", () => {
    expect(isAiResultContent({ variant: "table" })).toBe(false); // 未知 variant
    expect(isAiResultContent({ variant: "field" })).toBe(false); // field 缺 fields 载体
    expect(isAiResultContent({ variant: "report", report: {} })).toBe(false); // report 缺 draftText
    expect(isAiResultContent(null)).toBe(false);
    expect(isAiResultContent(undefined)).toBe(false);
    expect(isAiResultContent("card")).toBe(false);
  });

  it("contentMatchesVariant：内容判别与渲染形态一致性（§3.7.5）", () => {
    const content: AiResultContent = { variant: "card", summary: "s" };
    expect(contentMatchesVariant(content, "card")).toBe(true);
    expect(contentMatchesVariant(content, "band")).toBe(false);
  });

  it("legacyPropsToContent：六种 variant 折叠为 content（§3.7.6）", () => {
    const verdict: AiResultVerdict = {
      status: "OK",
      label: "通过",
      tone: "pass",
    };
    expect(
      legacyPropsToContent("card", {
        title: "t",
        summary: "s",
        verdict,
        items: [],
        evidence: [],
      }),
    ).toEqual({
      variant: "card",
      title: "t",
      summary: "s",
      verdict,
      items: [],
      evidence: [],
    });

    expect(legacyPropsToContent("band", { summary: "一句话" })).toEqual({
      variant: "band",
      summary: "一句话",
    });

    const field: AiFieldValue = {
      fieldId: "f1",
      key: "k",
      label: "收款方",
      value: "甲公司",
      needsReview: false,
      editable: true,
      evidence: [],
    };
    expect(
      legacyPropsToContent("field", {
        fields: [field],
        lowConfidenceThreshold: 0.5,
      }),
    ).toEqual({
      variant: "field",
      fields: [field],
      lowConfidenceThreshold: 0.5,
    });

    const report: AiReportDraft = {
      draftId: "d1",
      baseText: "a",
      draftText: "b",
    };
    expect(legacyPropsToContent("report", { report })).toEqual({
      variant: "report",
      report,
    });

    const chatAction: AiResultChatAction = { actionId: "a1", description: "d" };
    expect(legacyPropsToContent("chat", { summary: "hi", chatAction })).toEqual(
      {
        variant: "chat",
        summary: "hi",
        chatAction,
      },
    );

    const opinion: AiResultOpinion = { type: "return", text: "退回" };
    expect(legacyPropsToContent("opinion", { opinion })).toEqual({
      variant: "opinion",
      opinion,
    });
  });

  it("legacyPropsToContent：field/report 缺内容载体返回 null（空内容，§3.7.5/§3.7.6）", () => {
    expect(legacyPropsToContent("field", {})).toBeNull();
    expect(legacyPropsToContent("report", {})).toBeNull();
    // card/band/chat/opinion 无必填内容字段：缺省字段透传 undefined，content 仍可构造（空内容交给 §3.7.5）。
    expect(legacyPropsToContent("card", {})).toEqual({ variant: "card" });
  });
});
