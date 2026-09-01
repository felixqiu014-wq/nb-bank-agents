// Context Builder 注册表测试：注册快照、白名单一致性、输入校验、裁剪边界与不泄漏约束。

import { describe, expect, it } from 'vitest';
import fixture from '../../tests/fixtures/financing/standard-dataset.json';
import { agentData } from '../domain/agent-data';
import { createFinancingStore } from '../services/financing/financing-store';
import { buildFinancingLedgerTabs } from '../services/financing/financing-ledger-template';
import {
  buildContext,
  getContextBuilder,
  hasContextBuilder,
  listContextBuilders,
  registerContextBuilder
} from './context-builder-registry';

function createStore() {
  const model = agentData.buildFinancingModel(fixture);
  return createFinancingStore({
    model,
    dataset: fixture,
    snapshotId: 'snapshot-registry-test',
    tabs: buildFinancingLedgerTabs(),
    sourceType: 'review-dataset'
  });
}

/** 每个已注册 builder 的最小合法输入，用于白名单一致性核对。 */
function minimalInputFor(builderKey: string): unknown {
  switch (builderKey) {
    case 'audit.dashboard':
      return { scene: 'open', step: 1, fileNames: ['a.docx'], documentReady: true, confirmed: false };
    case 'forecast.dashboard':
      return {
        model: null,
        source: 'empty',
        snapshotId: '',
        gran: 'day',
        conds: [],
        start: new Date('2026-08-13T00:00:00'),
        days: 84,
        opening: 0,
        safeLine: 0
      };
    case 'financing.dashboard':
      return { store: createStore(), activeLedger: 'loans' };
    case 'financing.sceneTurn':
      return {
        store: createStore(),
        options: { utterance: '当前 LPR 是多少', stateRevision: 'rev-1' }
      };
    case 'upload-review.align':
      return {
        filename: '贷款台账.xlsx',
        sheetName: '融资台账',
        target: 'financing',
        tableId: 'loans',
        origin: 'manual',
        trigger: 'active',
        columns: [
          { columnIndex: 0, tag: '', name: '业务单位', value: ['甲公司', '乙公司'] },
          { columnIndex: 1, tag: '', name: '融资金额', value: ['1000万元', '500万元'] }
        ]
      };
    default:
      throw new Error(`测试未覆盖 builder：${builderKey}`);
  }
}

/** 测试断言用的结果类型：以 Record<string, unknown> 替代 any，深层字段通过局部断言访问。 */
type TestResult = Record<string, unknown>;

describe('Context Builder 注册表', () => {
  it('注册 5 个核心 builder，版本均为 1.0', () => {
    const keys = listContextBuilders().map(builder => builder.builderKey).sort();
    expect(keys).toEqual([
      'audit.dashboard',
      'financing.dashboard',
      'financing.sceneTurn',
      'forecast.dashboard',
      'upload-review.align'
    ]);
    for (const key of keys) {
      expect(getContextBuilder(key)?.version).toBe('1.0');
    }
  });

  it('allowedFields 白名单与 build 产物顶层字段完全一致（输出契约）', () => {
    for (const builder of listContextBuilders()) {
      const result = buildContext<Record<string, unknown>>(builder.builderKey, minimalInputFor(builder.builderKey));
      const outputKeys = Object.keys(result).sort();
      const allowed = [...(builder.allowedFields || [])].sort();
      expect(allowed, `${builder.builderKey} 白名单应等于输出顶层字段`).toEqual(outputKeys);
    }
  });

  it('audit.dashboard 裁剪边界：fileNames≤20、conclusions≤30、desc≤500', () => {
    const context = buildContext<TestResult>('audit.dashboard', {
      scene: 'open',
      step: 1,
      fileNames: Array.from({ length: 30 }, (_, i) => `材料${i}.docx`),
      conclusions: Array.from({ length: 40 }, (_, i) => ({
        type: `类型${i}`,
        status: 'warn',
        desc: '很'.repeat(800),
        manual: false
      }))
    });

    const conclusions = context.conclusions as Array<{ desc: string }>;

    expect(context.fileNames).toHaveLength(20);
    expect(conclusions).toHaveLength(30);
    expect(conclusions[0].desc).toHaveLength(500);
    // 原始对象不进入上下文
    expect(JSON.stringify(context)).not.toContain('sourceRecord');
  });

  it('forecast.dashboard 只输出标量摘要，不暴露 dataset / 原始记录对象', () => {
    const context = buildContext<TestResult>('forecast.dashboard', {
      model: {
        source: 'review-dataset',
        dataset: { raw: 'should-not-leak' },
        bankBalance: 100,
        availableCredit: 200,
        monthlyReceivable: 300,
        billAssets: 400,
        totalLiquidity: 1000,
        bankBalanceShare: 0.1,
        creditShare: 0.2,
        events: [{ id: 'F1', date: '2026-08-14', category: 'operating', type: '经营流入', name: '回款', amount: 100, source: '汇总', sourceRecord: { x: 1 } }]
      },
      source: 'review-dataset',
      snapshotId: 'snap-1',
      gran: 'day',
      conds: [],
      start: new Date('2026-08-13T00:00:00'),
      days: 84,
      opening: 100,
      safeLine: 50
    });

    const kpis = context.kpis as { bankBalance: number };
    const events = context.events as Array<Record<string, unknown>>;

    expect(kpis.bankBalance).toBe(100);
    expect(events[0]).not.toHaveProperty('sourceRecord');
    expect(events[0]).not.toHaveProperty('id');
    expect(JSON.stringify(context)).not.toContain('should-not-leak');
  });

  it('financing.dashboard 不暴露 store / sourceRecord / dataset，台账行≤30 且带 truncated 标记', () => {
    const context = buildContext<TestResult>('financing.dashboard', { store: createStore(), activeLedger: 'loans' });
    const ledgers = context.ledgers as Record<string, { rows: Array<Record<string, unknown>> }>;

    expect(context).not.toHaveProperty('store');
    expect(context).not.toHaveProperty('dataset');
    expect(context.dataSource).toBe('review-dataset');
    expect(context.snapshotId).toBe('snapshot-registry-test');
    expect(JSON.stringify(context)).not.toContain('sourceRecord');
    // 台账行均为标量行，且总数受 30 行上限约束
    for (const ledgerKey of Object.keys(ledgers)) {
      const ledger = ledgers[ledgerKey];
      expect(ledger.rows.length).toBeLessThanOrEqual(30);
      for (const row of ledger.rows) {
        for (const value of Object.values(row)) {
          expect(['string', 'number', 'boolean']).toContain(typeof value);
        }
      }
    }
  });

  it('financing.sceneTurn 输出契约：request/functionList/dataCatalog/sceneSnapshot，且快照不含原始 dataset', () => {
    const context = buildContext<TestResult>('financing.sceneTurn', {
      store: createStore(),
      options: { utterance: '当前 LPR 是多少', stateRevision: 'rev-1', activeLedger: 'loans' }
    });
    const request = context.request as { utterance: string; sceneId: string };
    const runtime = context.runtime as { stateRevision: string };
    const sceneSnapshot = context.sceneSnapshot as { snapshotId: string };

    expect(context.protocolVersion).toBe('scene-turn.v1');
    expect(request.utterance).toBe('当前 LPR 是多少');
    expect(request.sceneId).toBe('financing');
    expect(runtime.stateRevision).toBe('rev-1');
    expect((context.functionList as unknown[]).length).toBeGreaterThan(0);
    expect((context.dataCatalog as unknown[]).length).toBeGreaterThan(0);
    expect(sceneSnapshot.snapshotId).toBe('snapshot-registry-test');
    expect(JSON.stringify(context)).not.toContain('sourceRecord');
    expect(JSON.stringify(context)).not.toContain('should-not-leak');
  });

  it('financing 输入校验：缺 store / 缺 options 时抛出明确错误', () => {
    expect(() => buildContext('financing.dashboard', { activeLedger: 'loans' }))
      .toThrow('financing.dashboard Context 缺少合法 store');
    expect(() => buildContext('financing.sceneTurn', { store: createStore() }))
      .toThrow('financing.sceneTurn Context 缺少 store/options');
    expect(() => buildContext('financing.sceneTurn', { store: createStore(), options: 'bad' }))
      .toThrow('financing.sceneTurn Context 缺少 store/options');
  });

  it('audit/forecast 输入守卫：null / undefined 直接抛错而非静默崩溃', () => {
    expect(() => buildContext('audit.dashboard', null)).toThrow('audit.dashboard Context 缺少合法输入对象');
    expect(() => buildContext('forecast.dashboard', undefined)).toThrow('forecast.dashboard Context 缺少合法输入对象');
  });

  it('upload-review.align 输出契约：provenance 溯源 + 标量列裁剪 + payloadJson 供 {{payloadJson}} 占位符', () => {
    const context = buildContext<TestResult>('upload-review.align', {
      filename: '贷款台账.xlsx',
      sheetName: '融资台账',
      target: 'financing',
      tableId: 'loans',
      origin: 'manual',
      trigger: 'passive',
      columns: [
        { columnIndex: 0, tag: '', name: '业务单位', value: ['甲公司', '乙公司', '丙公司', '丁公司', '戊公司', '己公司'] },
        { columnIndex: 1, tag: '', name: '融资金额', value: ['1000万元', '500万元'] },
        // 非标量样例与嵌套对象必须被过滤/丢弃，不得进入模型上下文
        { columnIndex: 2, tag: '', name: '备注', value: [123, '正常', { nested: true }, null, ' 空格值 '] }
      ]
    });
    const provenance = context.provenance as Record<string, unknown>;
    const columns = context.columns as Array<Record<string, unknown>>;
    const payloadJson = JSON.parse(String(context.payloadJson)) as Record<string, unknown>;

    // source 标识与触发模式保留（passive 语义不丢失）
    expect(context.source).toBe('upload-review.align');
    expect(context.triggerMode).toBe('passive');
    // provenance 溯源保留文件/表/场景归属与原始列数
    expect(provenance).toMatchObject({
      origin: 'manual',
      filename: '贷款台账.xlsx',
      sheetName: '融资台账',
      target: 'financing',
      tableId: 'loans',
      columnCount: 3
    });
    // value 只保留字符串标量：数字/对象/null 被过滤，去空白去空，每列最多 5 个样例
    expect(columns[0].value).toEqual(['甲公司', '乙公司', '丙公司', '丁公司', '戊公司']);
    expect(columns[2].value).toEqual(['正常', '空格值']);
    expect(JSON.stringify(context)).not.toContain('nested');
    // payloadJson 只含模板声明字段（type/action/filename/sheetName/columns），不含 target/tableId 路由信息
    expect(payloadJson).toMatchObject({
      type: 'field_annotation',
      action: 'annotate_current_table',
      filename: '贷款台账.xlsx',
      sheetName: '融资台账'
    });
    expect(payloadJson).not.toHaveProperty('target');
    expect(payloadJson).not.toHaveProperty('tableId');
    const payloadColumns = payloadJson.columns as Array<Record<string, unknown>>;
    expect(payloadColumns[0]).toMatchObject({ columnIndex: 0, tag: '', name: '业务单位' });
  });

  it('upload-review.align 裁剪边界：列数 ≤100 截断，缺列/缺 columnIndex 显式失败', () => {
    // 列数超限：截断为 100，provenance.columnCount 保留原始计数
    const manyColumns = Array.from({ length: 120 }, (_, index) => ({
      columnIndex: index,
      name: `列${index}`,
      value: ['样例']
    }));
    const context = buildContext<TestResult>('upload-review.align', { columns: manyColumns });
    const columns = context.columns as unknown[];
    const provenance = context.provenance as Record<string, unknown>;
    expect(columns).toHaveLength(100);
    expect(provenance.columnCount).toBe(120);
    expect(provenance.tableCount).toBe(100);

    // 缺 columns / 空 columns / 列缺 columnIndex：fail-closed 显式失败
    expect(() => buildContext('upload-review.align', { filename: 'a.xlsx' }))
      .toThrow('upload-review.align Context 缺少合法 columns 数组');
    expect(() => buildContext('upload-review.align', { columns: [] }))
      .toThrow('upload-review.align Context 缺少列数据（columns 为空）');
    expect(() => buildContext('upload-review.align', { columns: [{ tag: 'x' }] }))
      .toThrow('upload-review.align Context 列缺少合法 columnIndex');
    expect(() => buildContext('upload-review.align', null))
      .toThrow('upload-review.align Context 缺少合法 columns 数组');
  });

  it('upload-review.align 非法 trigger 回退为 active（默认触发语义），origin 保持透传', () => {
    const context = buildContext<TestResult>('upload-review.align', {
      origin: 'bot',
      trigger: 'invalid',
      columns: [{ columnIndex: 0, name: '利率', value: ['4.2%'] }]
    });
    expect(context.triggerMode).toBe('active');
    expect((context.provenance as Record<string, unknown>).origin).toBe('bot');
  });

  it('未注册 builder：getContextBuilder 返回 null，buildContext 抛出明确错误', () => {
    expect(hasContextBuilder('upload-review.align')).toBe(true);
    expect(getContextBuilder('upload-review.align')?.builderKey).toBe('upload-review.align');
    expect(() => buildContext('missing.builder', {})).toThrow('未注册 Context Builder：missing.builder');
    // A1 契约占位：ai-component-registry 引用但页面尚未迁移的 builder 均未注册
    for (const key of ['upload-review.metadata', 'upload-review.guide-chat', 'upload-review.files', 'audit.rule-sections', 'analysis.dashboard', 'reimburse.review', 'bill.dashboard']) {
      expect(hasContextBuilder(key), `${key} 应为未注册占位`).toBe(false);
    }
  });

  it('registerContextBuilder 参数校验：空 key、缺版本、缺 build 均抛错', () => {
    expect(() => registerContextBuilder('', { version: '1.0', build: () => ({}) }))
      .toThrow('缺少 builderKey');
    expect(() => registerContextBuilder('test.no-version', { version: '', build: () => ({}) }))
      .toThrow('Context Builder 缺少版本');
    expect(() => registerContextBuilder('test.no-build', { version: '1.0', build: undefined as never }))
      .toThrow('Context Builder 缺少 build');
  });

  it('重复注册同一 key 可覆盖且保留新版本', () => {
    registerContextBuilder('test.override', { version: '1.0', build: () => ({ v: 1 }) });
    expect(buildContext<TestResult>('test.override', {})).toEqual({ v: 1 });

    registerContextBuilder('test.override', { version: '2.0', build: () => ({ v: 2 }) });
    expect(getContextBuilder('test.override')?.version).toBe('2.0');
    expect(buildContext<TestResult>('test.override', {})).toEqual({ v: 2 });
  });
});
