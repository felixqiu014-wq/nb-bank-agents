// 上传审阅页流程动作测试：确认即接受 AI 归一结果并固化。
//
// 覆盖（真实 DOM）：
// - 低置信（ai-review）/ 未匹配（ai-empty）字段存在时，确认仍会保存并清除临时标记；
// - 人工标签应用与编辑输入框仍可正常清除临时标记；
// - 无待确认字段（普通确认）→ 既有确认流程回归（保存、隐藏按钮、显示下一步）；
// - 未确认时不能直接跳转，确认后 trusted 点击正常跳转。

import { describe, expect, it, vi } from 'vitest';
import {
  collectPendingAiReviewFields,
  createUploadReviewFlowActions
} from './upload-review-flow-actions';
import { createUploadReviewAnnotationActions } from './upload-review-annotation-actions';
import type { UploadReviewConfirmedData } from '../../types/upload-review';

/** 与 FlowDeps.saveConfirmedReviewData 返回形状一致的占位数据。 */
function emptyConfirmedData(): UploadReviewConfirmedData & {
  tables?: unknown[];
  documents?: unknown[];
  extractions?: { fields?: unknown[] };
} {
  return {
    target: 'audit',
    version: 3,
    confirmedAt: new Date().toISOString(),
    files: [],
    tables: [],
    documents: [],
    extractions: {
      schemaVersion: 'document_metadata_v1',
      fields: [],
      errors: [],
      filledFieldCount: 0,
      pendingFieldCount: 0,
      validFieldCount: 0,
      invalidFieldCount: 0
    }
  };
}

type FieldState = 'ok' | 'review' | 'empty';

/** 构造一张真实 DOM 审阅表：key-row（.key-input）+ original-head + 一行数据。 */
function buildReviewTable(
  states: FieldState[],
  headers: string[],
  tags: string[] = []
): HTMLTableElement {
  const table = document.createElement('table');
  table.className = 'review-table';
  const keyRow = document.createElement('tr');
  keyRow.className = 'key-row';
  const headRow = document.createElement('tr');
  headRow.className = 'original-head';
  states.forEach((state, index) => {
    const keyCell = document.createElement('td');
    const input = document.createElement('input');
    input.className = `key-input${state === 'review' ? ' ai-review' : state === 'empty' ? ' ai-empty' : ''}`;
    input.value = tags[index] ?? '';
    if (state === 'ok') input.dataset.key = `field_${index + 1}`;
    keyCell.appendChild(input);
    keyRow.appendChild(keyCell);
    const head = document.createElement('th');
    head.textContent = headers[index] ?? `列${index + 1}`;
    headRow.appendChild(head);
  });
  const valueRow = document.createElement('tr');
  states.forEach(() => {
    const cell = document.createElement('td');
    cell.textContent = '示例值';
    valueRow.appendChild(cell);
  });
  table.append(keyRow, headRow, valueRow);
  return table;
}

interface FlowHarness {
  actions: ReturnType<typeof createUploadReviewFlowActions>;
  reviewContent: HTMLElement;
  reviewSubtitle: HTMLElement;
  confirmReviewBtn: HTMLElement;
  nextStepBtn: HTMLElement;
  saveConfirmedReviewData: ReturnType<typeof vi.fn>;
  getReviewNextUrl: ReturnType<typeof vi.fn>;
  buildJsonFromTable: ReturnType<typeof vi.fn>;
  annotationActions: ReturnType<typeof createUploadReviewAnnotationActions>;
}

function createFlowHarness(options: { tables?: HTMLTableElement[] } = {}): FlowHarness {
  const reviewContent = document.createElement('div');
  reviewContent.id = 'reviewContent';
  (options.tables || []).forEach(table => reviewContent.appendChild(table));
  const reviewSubtitle = document.createElement('div');
  const confirmReviewBtn = document.createElement('button');
  const nextStepBtn = document.createElement('button');
  const saveConfirmedReviewData = vi.fn(emptyConfirmedData);
  const getReviewNextUrl = vi.fn(() => '#/analysis');
  const buildJsonFromTable = vi.fn(() => [{ demo: '1' }]);
  const actions = createUploadReviewFlowActions({
    reviewContent,
    buildJsonFromTable,
    saveConfirmedReviewData,
    reviewSubtitle,
    confirmReviewBtn,
    nextStepBtn,
    getReviewNextUrl
  });
  const annotationActions = createUploadReviewAnnotationActions({
    getActiveTable: () => reviewContent.querySelector('.review-table'),
    getActiveSheetInfo: () => ({ file: { fileName: '台账.xlsx' }, sheet: { sheetName: 'Sheet1' } }),
    getMappingInputKey: current => current?.dataset.key || current?.value || '',
    currentBusinessTableId: () => 'audit-table',
    getReviewTarget: () => 'audit',
    setMappingInput: (current, key, label) => {
      current.dataset.key = key;
      current.dataset.label = label;
      current.value = label;
    },
    getTagLabelByKey: key => key,
    markActiveColumn: () => {},
    setLowConfidenceBadge: () => {},
    loadFieldTagGroups: () => []
  });
  return {
    actions,
    reviewContent,
    reviewSubtitle,
    confirmReviewBtn,
    nextStepBtn,
    saveConfirmedReviewData,
    getReviewNextUrl,
    buildJsonFromTable,
    annotationActions
  };
}

/** 伪造可信事件（jsdom 中 new Event 的 isTrusted 恒 false 且不可重定义，用原型对象模拟真实点击）。 */
function trustedEvent(): Event {
  const event = Object.create(Event.prototype) as Event;
  Object.defineProperty(event, 'isTrusted', { value: true });
  return event;
}

describe('上传审阅流程动作 · 确认即接受并固化 AI 归一结果', () => {
  it('低置信（ai-review）字段存在 → 确认仍保存并清除 AI 临时标记', () => {
    const table = buildReviewTable(['ok', 'review', 'ok'], ['贷款银行', '利率', '到期日']);
    const harness = createFlowHarness({ tables: [table] });

    harness.actions.confirmReviewAction();

    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(1);
    expect(harness.buildJsonFromTable).toHaveBeenCalledWith(table);
    expect(table.querySelector('.ai-review')).toBeNull();
    expect(harness.confirmReviewBtn.style.display).toBe('none');
    expect(harness.nextStepBtn.classList.contains('show')).toBe(true);
    expect(harness.reviewContent.dataset.aiReviewPending).toBeUndefined();
  });

  it('未匹配（ai-empty）字段存在 → 确认仍保存并清除 AI 临时标记', () => {
    const table = buildReviewTable(['empty', 'ok'], ['业务单位', '融资金额']);
    const harness = createFlowHarness({ tables: [table] });

    harness.actions.confirmReviewAction();

    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(1);
    expect(table.querySelector('.ai-empty')).toBeNull();
    expect(harness.confirmReviewBtn.style.display).toBe('none');
    expect(harness.nextStepBtn.classList.contains('show')).toBe(true);
    expect(harness.reviewContent.dataset.aiReviewPending).toBeUndefined();
  });

  it('确认多个 AI 临时标记字段时一次性清除并固化', () => {
    const table = buildReviewTable(['review', 'empty'], ['利率', '担保人']);
    const harness = createFlowHarness({ tables: [table] });

    harness.actions.confirmReviewAction();

    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(1);
    expect(table.querySelectorAll('.ai-review, .ai-empty')).toHaveLength(0);
    expect(harness.reviewContent.dataset.aiReviewPending).toBeUndefined();
  });

  it('collectPendingAiReviewFields 收集字段明细（index/header/state/tag）', () => {
    const table = buildReviewTable(['ok', 'review', 'empty'], ['银行', '利率', '担保人'], ['', '利率', '']);
    const harness = createFlowHarness({ tables: [table] });

    const pending = collectPendingAiReviewFields(harness.reviewContent);

    expect(pending).toHaveLength(2);
    expect(pending[0]).toMatchObject({ index: 1, header: '利率', tag: '利率', state: 'review' });
    expect(pending[1]).toMatchObject({ index: 2, header: '担保人', tag: '', state: 'empty' });
    expect(pending[0]?.input).toBeInstanceOf(HTMLInputElement);
  });

  it('人工通过有效标签应用（applyFieldTagByHuman）后仍可再次固化', () => {
    const table = buildReviewTable(['review', 'ok'], ['利率', '融资金额'], ['利率', '融资金额']);
    const harness = createFlowHarness({ tables: [table] });
    const input = table.querySelector<HTMLInputElement>('.key-input.ai-review');
    expect(input).not.toBeNull();

    // AI 标记只作临时提示，确认时直接固化
    harness.actions.confirmReviewAction();
    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(1);

    // 人工应用有效标签
    const applied = harness.annotationActions.applyFieldTagByHuman(input, 'interestRate', '利率');
    expect(applied).toBe(true);
    expect(input?.classList.contains('ai-review')).toBe(false);
    expect(input?.dataset.key).toBe('interestRate');

    // 再次确认仍可重复固化当前结果
    harness.actions.confirmReviewAction();
    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(2);
    expect(harness.confirmReviewBtn.style.display).toBe('none');
    expect(harness.nextStepBtn.classList.contains('show')).toBe(true);
    expect(harness.reviewContent.dataset.aiReviewPending).toBeUndefined();
  });

  it('无效标签（field_NNN 占位）不清除临时标记，但确认仍可接受当前结果', () => {
    const table = buildReviewTable(['empty'], ['担保人']);
    const harness = createFlowHarness({ tables: [table] });
    const input = table.querySelector<HTMLInputElement>('.key-input.ai-empty');

    const applied = harness.annotationActions.applyFieldTagByHuman(input, 'field_1', '担保人');

    expect(applied).toBe(false);
    expect(input?.classList.contains('ai-empty')).toBe(true);
    harness.actions.confirmReviewAction();
    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(1);
    expect(harness.reviewContent.dataset.aiReviewPending).toBeUndefined();
  });

  it('人工编辑输入框 → 清除待确认状态后仍可再次固化', () => {
    const table = buildReviewTable(['review', 'ok'], ['利率', '融资金额'], ['利率', '融资金额']);
    const harness = createFlowHarness({ tables: [table] });
    harness.actions.confirmReviewAction();
    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(1);
    expect(harness.reviewContent.dataset.aiReviewPending).toBeUndefined();

    const input = table.querySelector<HTMLInputElement>('.key-input');
    expect(input).not.toBeNull();
    input!.value = '年化利率';
    input!.dispatchEvent(new Event('input', { bubbles: true }));

    expect(input?.classList.contains('ai-review')).toBe(false);
    expect(harness.reviewContent.dataset.aiReviewPending).toBeUndefined();

    harness.actions.confirmReviewAction();
    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(2);
    expect(harness.confirmReviewBtn.style.display).toBe('none');
    expect(harness.nextStepBtn.classList.contains('show')).toBe(true);
  });

  it('确认时清除所有 AI 临时标记，不要求逐字段人工处理', () => {
    const table = buildReviewTable(['review', 'empty'], ['利率', '担保人'], ['利率', '']);
    const harness = createFlowHarness({ tables: [table] });
    harness.actions.confirmReviewAction();

    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(1);
    expect(table.querySelectorAll('.ai-review, .ai-empty')).toHaveLength(0);
    expect(harness.reviewContent.dataset.aiReviewPending).toBeUndefined();
  });

  it('无待确认字段（普通确认）回归：保存、写回 confirmedRecords、隐藏按钮、显示下一步', () => {
    const table = buildReviewTable(['ok', 'ok'], ['贷款银行', '融资金额']);
    const harness = createFlowHarness({ tables: [table] });

    harness.actions.confirmReviewAction();

    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(1);
    expect(harness.buildJsonFromTable).toHaveBeenCalledWith(table);
    expect(table.dataset.confirmedRecords).toBeTruthy();
    expect(harness.confirmReviewBtn.style.display).toBe('none');
    expect(harness.nextStepBtn.classList.contains('show')).toBe(true);
    expect(harness.reviewSubtitle.textContent).toContain('已确认');
    expect(harness.reviewContent.dataset.aiReviewPending).toBeUndefined();
  });

  it('文档/无表格场景确认回归：无 key-row 不写 confirmedRecords，仍正常确认', () => {
    const harness = createFlowHarness({ tables: [] });

    harness.actions.confirmReviewAction();

    expect(harness.saveConfirmedReviewData).toHaveBeenCalledTimes(1);
    expect(harness.nextStepBtn.classList.contains('show')).toBe(true);
  });

  it('未确认时不能直接跳转；确认后 trusted 点击正常跳转', () => {
    const table = buildReviewTable(['review'], ['利率']);
    const harness = createFlowHarness({ tables: [table] });

    // 未确认时隐藏的下一步按钮不允许跳转
    harness.actions.nextStepAction(trustedEvent());
    expect(harness.getReviewNextUrl).not.toHaveBeenCalled();

    harness.actions.confirmReviewAction();
    expect(harness.nextStepBtn.classList.contains('show')).toBe(true);

    // 确认后 trusted 点击调用 getReviewNextUrl 并跳转（jsdom 吞掉 navigation 告警）
    const originalLocation = window.location;
    const hrefSetter = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { href: '' } as Location
    });
    Object.defineProperty(window.location, 'href', {
      configurable: true,
      get: () => '',
      set: (value: string) => hrefSetter(value)
    });
    try {
      harness.actions.nextStepAction(trustedEvent());
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    }
    expect(harness.getReviewNextUrl).toHaveBeenCalledTimes(1);
    expect(hrefSetter).toHaveBeenCalledWith('#/analysis');
  });

  it('非 trusted 点击仍不跳转（既有 isTrusted 契约回归）', () => {
    const table = buildReviewTable(['ok'], ['贷款银行']);
    const harness = createFlowHarness({ tables: [table] });
    harness.actions.confirmReviewAction();

    harness.actions.nextStepAction(new Event('click'));
    expect(harness.getReviewNextUrl).not.toHaveBeenCalled();
  });
});
