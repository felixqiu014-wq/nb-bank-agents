// 融资 LPR composable：负责当前利率、历史报价编辑和更新表单动作。

import type { Ref } from 'vue';
import { replaceLpr, updateLprRate } from '../../services/financing/financing-use-cases';
import { sanitizeTableSectionHtml } from '../../utils/html';
import { escapeHtml } from '../../utils/text';
import type { FinancingStore } from '../../types/financing';

interface FinancingLprOptions {
  store: FinancingStore;
  body: Ref<HTMLElement | null>;
  historyBody: Ref<HTMLElement | null>;
  date: Ref<string>;
  y1: Ref<string | number>;
  y5: Ref<string | number>;
  toast: (message: string) => void;
}

export interface FinancingLprController {
  renderLpr: () => void;
  onLprEdit: (event: Event) => void;
  renderLprHistory: () => void;
  onLprHistoryEdit: (event: Event) => void;
  openLprHistory: () => void;
  importLprHistory: () => void;
  openLprUpdate: () => void;
  saveLprUpdate: () => boolean;
}

export function useFinancingLpr({
  store,
  body,
  historyBody,
  date,
  y1,
  y5,
  toast
}: FinancingLprOptions): FinancingLprController {
  function cellText(value: unknown): string {
    return escapeHtml(value == null ? '' : String(value));
  }

  function parseNum(value: unknown): number {
    return Number(String(value ?? '').replace(/[^\d.-]/g, '')) || 0;
  }

  function renderLpr(): void {
    if (!body.value) return;
    const current = store.getLpr().current;
    body.value.innerHTML = sanitizeTableSectionHtml(
      `<tr><td contenteditable="true" data-f="date" class="cell-center">${cellText(current.date)}</td>`
      + `<td contenteditable="true" data-f="y1" class="cell-num">${cellText(current.y1)}</td>`
      + `<td contenteditable="true" data-f="y5" class="cell-num">${cellText(current.y5)}</td></tr>`,
      'tbody'
    );
  }

  function onLprEdit(event: Event): void {
    const target = event.target as Element | null;
    const td = target?.closest('td[contenteditable]') as HTMLElement | null;
    if (!td) return;
    const field = td.dataset.f || '';
    const value = td.textContent?.trim() || '';
    const result = field === 'y1' || field === 'y5'
      ? updateLprRate(store, field, value)
      : { ok: Boolean(value), message: value ? 'LPR 数据已修改，相关测算已同步' : '生效日期不能为空' };
    if (field === 'date' && result.ok) store.setLprCurrent({ date: value });
    toast(result.message || (result.ok ? 'LPR 数据已修改，相关测算已同步' : 'LPR 更新失败'));
  }

  function renderLprHistory(): void {
    if (!historyBody.value) return;
    const rows = store.getLpr().history || [];
    historyBody.value.innerHTML = sanitizeTableSectionHtml(rows.map((row, index) =>
      `<tr data-index="${index}"><td contenteditable="true" class="cell-center">${cellText(row[0])}</td>`
      + `<td contenteditable="true" class="cell-num">${cellText(row[1])}</td>`
      + `<td contenteditable="true" class="cell-num">${cellText(row[2])}</td>`
      + `<td>${cellText(row[3])}</td></tr>`
    ).join(''), 'tbody');
  }

  function onLprHistoryEdit(event: Event): void {
    const target = event.target as Element | null;
    const td = target?.closest('td[contenteditable]');
    const row = td?.closest('tr');
    if (!row) return;
    const index = Number(row.getAttribute('data-index'));
    const values = [...row.querySelectorAll('td')].map(cell => cell.textContent?.trim() || '');
    store.updateLprHistory(index, values);
    toast('LPR 历史数据已修改');
  }

  function openLprHistory(): void {
    renderLprHistory();
  }

  function importLprHistory(): void {
    toast('已保留当前 LPR 历史报价');
  }

  function openLprUpdate(): void {
    const current = store.getLpr().current;
    date.value = current.date;
    y1.value = parseNum(current.y1) || '';
    y5.value = parseNum(current.y5) || '';
  }

  function saveLprUpdate(): boolean {
    const nextDate = date.value;
    const nextY1 = Number(y1.value);
    const nextY5 = Number(y5.value);
    if (!nextDate || !nextY1 || !nextY5) {
      toast('请完整填写启用日期与两档 LPR 利率');
      return false;
    }
    const result = replaceLpr(store, nextDate, nextY1, nextY5);
    if (!result.ok) {
      toast(result.message);
      return false;
    }
    toast(result.message);
    return true;
  }

  return {
    renderLpr,
    onLprEdit,
    renderLprHistory,
    onLprHistoryEdit,
    openLprHistory,
    importLprHistory,
    openLprUpdate,
    saveLprUpdate
  };
}
