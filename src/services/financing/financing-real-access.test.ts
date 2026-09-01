// 融资真实 AI 接入收口：输出解析委托、AiResultContent mapper、revision-guard 确认链与审计。

import { beforeEach, describe, expect, it } from 'vitest';
import {
  FINANCING_AUDIT_STORAGE_KEY,
  buildFinancingAuditEntry,
  createFinancingConfirmationId,
  financingRevisionVerdict,
  lprActionAuditEntry,
  parseFinancingSceneResultViaRegistry,
  readFinancingAudit,
  reportDraftToReportContent,
  sceneResultToChatContent,
  staleRevisionAuditEntry,
  writeFinancingAudit
} from './financing-real-access';
import type { FinancingSceneResult } from './financing-ai-context';
import type { AiAuditEntry } from '../../types/ai-result';
import { executeFinancingAction } from './financing-use-cases';
import { createFinancingStore } from './financing-store';
import { buildFinancingLedgerTabs } from './financing-ledger-template';
import { agentData } from '../../domain/agent-data';
import fixture from '../../../tests/fixtures/financing/standard-dataset.json';

/** 简易内存 Storage（jsdom localStorage 亦可，但独立实现便于容量裁剪测试）。 */
function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  const storage = {
    get length(): number { return map.size; },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => { map.delete(key); },
    setItem: (key: string, value: string) => { map.set(key, String(value)); }
  };
  return storage as Storage;
}

function createStore() {
  const model = agentData.buildFinancingModel(fixture);
  return createFinancingStore({
    model,
    dataset: fixture,
    snapshotId: 'snapshot-ai-test',
    tabs: buildFinancingLedgerTabs(),
    sourceType: 'review-dataset'
  });
}

function actionCandidate(): FinancingSceneResult {
  return {
    schemaVersion: 'scene-result.v1',
    kind: 'action_candidate',
    sceneId: 'financing',
    basedOnRevision: 'snapshot-1:3',
    actionId: 'financing.lpr.update_rate',
    arguments: { term: 'y5', ratePercent: 3.45 },
    confirmation: { required: true },
    preview: { before: 3.6, after: 3.45, effectiveDate: '2026-09-01', unchanged: false },
    actionSchemaId: 'action/financing-lpr-update-rate.v1',
    argumentSources: [{ key: 'term', source: 'user' }]
  };
}

describe('融资真实 AI 接入（financing-real-access）', () => {
  beforeEach(() => localStorage.clear());

  describe('输出解析：委托统一 output-parser（scene-result.v1）', () => {
    it('解析 action_candidate 外壳（含 actionSchemaId/argumentSources 未知字段透传）', () => {
      const result = parseFinancingSceneResultViaRegistry(JSON.stringify(actionCandidate()));
      expect(result).not.toBeNull();
      expect(result).toMatchObject({
        schemaVersion: 'scene-result.v1',
        kind: 'action_candidate',
        sceneId: 'financing',
        basedOnRevision: 'snapshot-1:3',
        actionId: 'financing.lpr.update_rate',
        confirmation: { required: true }
      });
      expect(result?.actionSchemaId).toBe('action/financing-lpr-update-rate.v1');
      expect(result?.preview).toMatchObject({ before: 3.6, after: 3.45 });
    });

    it('解析 Markdown fenced JSON 代码块中的场景结果', () => {
      const wrapped = `以下是候选动作：\n\`\`\`json\n${JSON.stringify(actionCandidate())}\n\`\`\`\n请确认。`;
      const result = parseFinancingSceneResultViaRegistry(wrapped);
      expect(result?.kind).toBe('action_candidate');
      expect(result?.actionId).toBe('financing.lpr.update_rate');
    });

    it('自然语言回答（无场景外壳）返回 null，不误判为业务结果', () => {
      expect(parseFinancingSceneResultViaRegistry('当前 5 年期以上 LPR 为 3.60%。')).toBeNull();
      expect(parseFinancingSceneResultViaRegistry('')).toBeNull();
      expect(parseFinancingSceneResultViaRegistry(null)).toBeNull();
      expect(parseFinancingSceneResultViaRegistry('{ 不是合法 JSON }')).toBeNull();
    });

    it('解析 answer 结果（携带 references 数据来源）', () => {
      const result = parseFinancingSceneResultViaRegistry(JSON.stringify({
        schemaVersion: 'scene-result.v1',
        kind: 'answer',
        sceneId: 'financing',
        basedOnRevision: 'snapshot-1:3',
        answer: JSON.stringify({ y1: 3.1, y5: 3.6, effectiveDate: '2026-08-01' }),
        references: [{ readerId: 'financing.lpr.current' }]
      }));
      expect(result?.kind).toBe('answer');
      expect(result?.references?.[0]?.readerId).toBe('financing.lpr.current');
    });
  });

  describe('AiResultContent mapper（chat / report 变体）', () => {
    it('answer → chat 变体：summary 为格式化回答，references 映射为 source 证据', () => {
      const content = sceneResultToChatContent({
        schemaVersion: 'scene-result.v1',
        kind: 'answer',
        sceneId: 'financing',
        basedOnRevision: 'snapshot-1:3',
        answer: JSON.stringify({ y1: 3.1, y5: 3.6, effectiveDate: '2026-08-01' }),
        references: [{ readerId: 'financing.lpr.current' }]
      });
      expect(content.variant).toBe('chat');
      expect(content.summary).toContain('当前 LPR');
      expect(content.summary).toContain('5 年期以上 3.6%');
      expect(content.chatAction).toBeUndefined();
      expect(content.evidence).toHaveLength(1);
      expect(content.evidence?.[0]).toMatchObject({ kind: 'source', location: 'financing.lpr.current' });
    });

    it('action_candidate → chat 变体：附带 chatAction（描述派生 + arguments）', () => {
      const content = sceneResultToChatContent(actionCandidate());
      expect(content.variant).toBe('chat');
      expect(content.chatAction).toMatchObject({
        actionId: 'financing.lpr.update_rate',
        args: { term: 'y5', ratePercent: 3.45 }
      });
      expect(content.chatAction?.description).toContain('5 年期以上 LPR 调整为 3.45%');
    });

    it('report 草案 → report 变体（映射 FinancingReportModal）', () => {
      const content = reportDraftToReportContent({
        draftId: 'draft-1',
        baseText: '当前存量融资 12800 万元。',
        draftText: '当前存量融资 12800 万元，需保持审慎。',
        instruction: '把利率风险写得更保守'
      });
      expect(content.variant).toBe('report');
      expect(content.report).toMatchObject({
        draftId: 'draft-1',
        baseText: '当前存量融资 12800 万元。',
        draftText: '当前存量融资 12800 万元，需保持审慎。',
        instruction: '把利率风险写得更保守'
      });
    });
  });

  describe('revision-guard 二次校验（fail-closed）', () => {
    it('basedOnRevision 与当前 revision 一致 → 可通过确认', () => {
      expect(financingRevisionVerdict('snapshot-1:3', 'snapshot-1:3')).toEqual({ ok: true });
    });

    it('basedOnRevision 与当前 revision 不一致 → stale（禁用确认）', () => {
      expect(financingRevisionVerdict('snapshot-1:3', 'snapshot-1:4')).toEqual({
        ok: false,
        reason: 'stale'
      });
    });

    it('basedOnRevision 缺失 → stale（fail-closed，禁止无依据确认）', () => {
      expect(financingRevisionVerdict(undefined, 'snapshot-1:4')).toEqual({
        ok: false,
        reason: 'stale'
      });
      expect(financingRevisionVerdict('', 'snapshot-1:4')).toEqual({
        ok: false,
        reason: 'stale'
      });
    });

    it('空 basedOnRevision 或空 currentRevision 均 fail-closed（空值不等同于匹配）', () => {
      // 空字符串双方相等会通过 canConfirm 的等值比较，financingRevisionVerdict 必须在入口拦截。
      expect(financingRevisionVerdict('', '')).toEqual({ ok: false, reason: 'stale' });
      expect(financingRevisionVerdict('snapshot-1:3', '')).toEqual({ ok: false, reason: 'stale' });
      expect(financingRevisionVerdict('', 'snapshot-1:3')).toEqual({ ok: false, reason: 'stale' });
      expect(financingRevisionVerdict(undefined, '')).toEqual({ ok: false, reason: 'stale' });
      // 非空且一致才放行。
      expect(financingRevisionVerdict('snapshot-1:3', 'snapshot-1:3')).toEqual({ ok: true });
    });
  });

  describe('确认链审计决策（执行结果 / stale）', () => {
    it('LPR 执行成功 → confirm 审计（含 after 与采纳原因）', () => {
      const entry = lprActionAuditEntry({
        actionOk: true,
        actionMessage: '5 年期以上 LPR 已更新为 3.45%',
        result: actionCandidate(),
        resultId: 'lpr-y5-3.45@snapshot-1:3',
        confirmationId: 'conf-1',
        term: 'y5',
        ratePercent: 3.45,
        before: 3.6
      });
      expect(entry.kind).toBe('confirm');
      expect(entry.after).toEqual({ term: 'y5', ratePercent: 3.45 });
      expect(entry.before).toEqual({ term: 'y5', before: 3.6 });
      expect(entry.reason).toContain('采纳');
    });

    it('LPR 执行失败 → reject 审计（无 after，reason 明确未写入 Store，不冒充成功）', () => {
      const entry = lprActionAuditEntry({
        actionOk: false,
        actionMessage: 'LPR 利率必须是 0 至 100 之间的有效数值',
        result: actionCandidate(),
        resultId: 'lpr-y5-999@snapshot-1:3',
        confirmationId: 'conf-2',
        term: 'y5',
        ratePercent: 999,
        before: 3.6
      });
      expect(entry.kind).toBe('reject');
      expect(entry.after).toBeUndefined();
      expect(entry.reason).toContain('未写入 Store');
      expect(entry.reason).toContain('LPR 利率必须是 0 至 100');
      expect(entry.basedOnRevision).toBe('snapshot-1:3');
    });

    it('revision stale → reject 审计（reason 含基于/当前 revision，明确未执行）', () => {
      const entry = staleRevisionAuditEntry({
        result: actionCandidate(),
        resultId: 'lpr-y5-3.45@snapshot-1:3',
        confirmationId: 'conf-3',
        currentRevision: 'snapshot-1:4',
        actionLabel: 'LPR 更新'
      });
      expect(entry.kind).toBe('reject');
      expect(entry.after).toBeUndefined();
      expect(entry.reason).toContain('snapshot-1:3');
      expect(entry.reason).toContain('snapshot-1:4');
      expect(entry.reason).toContain('未执行');
    });

    it('LPR 执行失败不写 Store（executeFinancingAction 失败时快照不变）', () => {
      const store = createStore();
      const before = store.getLpr().current;
      const actionResult = executeFinancingAction(store, {
        type: 'update-lpr-rate',
        term: 'y5',
        rate: 999
      });
      expect(actionResult.ok).toBe(false);
      expect(actionResult.changed).toBe(false);
      // 失败路径不得误写 Store：LPR 当前值保持不变。
      expect(store.getLpr().current).toEqual(before);
    });
  });

  describe('审计记录（AiAuditEntry）', () => {
    it('confirmationId 唯一（同批次多次生成不重复）', () => {
      const ids = new Set(Array.from({ length: 50 }, () => createFinancingConfirmationId()));
      expect(ids.size).toBe(50);
    });

    it('构造审计条目：默认 by=local-user、at=ISO 时间，保留 before/after/reason/basedOnRevision', () => {
      const entry = buildFinancingAuditEntry({
        kind: 'confirm',
        resultId: 'lpr-y5-3.45@snapshot-1:3',
        confirmationId: 'conf-1',
        basedOnRevision: 'snapshot-1:3',
        before: { term: 'y5', before: 3.6 },
        after: { term: 'y5', ratePercent: 3.45 },
        reason: '采纳 LPR 更新候选'
      });
      expect(entry.by).toBe('local-user');
      expect(new Date(entry.at).getTime()).not.toBeNaN();
      expect(entry.kind).toBe('confirm');
      expect(entry.confirmationId).toBe('conf-1');
      expect(entry.basedOnRevision).toBe('snapshot-1:3');
    });

    it('写入后可通过统一 key 读取；非法条目被过滤', () => {
      const storage = createMemoryStorage();
      // 先塞入含非法条目的历史数据（非法 kind / 非对象），再追加一条合法审计。
      storage.setItem(FINANCING_AUDIT_STORAGE_KEY, JSON.stringify([
        { kind: 'confirm', resultId: 'ok-entry' },
        { kind: 'unknown', resultId: 'bad-entry' },
        'not-an-entry'
      ]));
      writeFinancingAudit(buildFinancingAuditEntry({
        kind: 'reject',
        resultId: 'lpr-y1@snapshot-1:3',
        confirmationId: 'conf-2',
        reason: '拒绝 LPR 更新候选'
      }), storage);

      const entries = readFinancingAudit(storage);
      expect(entries).toHaveLength(2);
      expect(entries[0]).toMatchObject({ kind: 'confirm', resultId: 'ok-entry' });
      expect(entries[1]).toMatchObject({ kind: 'reject', resultId: 'lpr-y1@snapshot-1:3' });
    });

    it('审计容量裁剪：超过上限时淘汰最早条目', () => {
      const storage = createMemoryStorage();
      const entries: AiAuditEntry[] = Array.from({ length: 210 }, (_, index) => buildFinancingAuditEntry({
        kind: 'confirm',
        resultId: `entry-${index}`,
        confirmationId: `conf-${index}`,
        at: new Date(2026, 0, 1, 0, 0, index % 60).toISOString()
      }));
      for (const entry of entries) writeFinancingAudit(entry, storage);

      const stored = readFinancingAudit(storage);
      expect(stored).toHaveLength(200);
      // 最早的 10 条已被淘汰，剩余首条为 entry-10。
      expect(stored[0].resultId).toBe('entry-10');
      expect(stored[199].resultId).toBe('entry-209');
    });
  });
});
