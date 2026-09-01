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
  /** F-12 LIBOR 表格与历史 */
  liborBody: Ref<HTMLElement | null>;
  liborHistoryBody: Ref<HTMLElement | null>;
  date: Ref<string>;
  y1: Ref<string | number>;
  y5: Ref<string | number>;
  /** F-12 LIBOR 表单 */
  liborDate: Ref<string>;
  liborOn1m: Ref<string | number>;
  liborOn3m: Ref<string | number>;
  liborOn6m: Ref<string | number>;
  liborOn12m: Ref<string | number>;
  toast: (message: string) => void;
}

export interface FinancingLprController {
  renderLpr: () => void;
  onLprEdit: (event: Event) => void;
  renderLprHistory: () => void;
  onLprHistoryEdit: (event: Event) => void;
  openLprHistory: () => void;
  openLprUpdate: () => void;
  saveLprUpdate: () => boolean;
  /* F-12 LIBOR */
  renderLibor: () => void;
  onLiborEdit: (event: Event) => void;
  renderLiborHistory: () => void;
  onLiborHistoryEdit: (event: Event) => void;
  openLiborUpdate: () => void;
  saveLiborUpdate: () => boolean;
}

export function useFinancingLpr({
  store,
  body,
  historyBody,
  liborBody,
  liborHistoryBody,
  date,
  y1,
  y5,
  liborDate,
  liborOn1m,
  liborOn3m,
  liborOn6m,
  liborOn12m,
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

  /* ---------- F-12 LIBOR 外币利率 ---------- */
  function renderLibor(): void {
    if (!liborBody.value) return;
    const current = store.getLpr().libor.current;
    liborBody.value.innerHTML = sanitizeTableSectionHtml(
      `<tr><td contenteditable="true" data-f="date" class="cell-center">${cellText(current.date)}</td>`
      + `<td contenteditable="true" data-f="on1m" class="cell-num">${cellText(current.on1m)}</td>`
      + `<td contenteditable="true" data-f="on3m" class="cell-num">${cellText(current.on3m)}</td>`
      + `<td contenteditable="true" data-f="on6m" class="cell-num">${cellText(current.on6m)}</td>`
      + `<td contenteditable="true" data-f="on12m" class="cell-num">${cellText(current.on12m)}</td></tr>`,
      'tbody'
    );
  }

  function onLiborEdit(event: Event): void {
    const target = event.target as Element | null;
    const td = target?.closest('td[contenteditable]') as HTMLElement | null;
    if (!td) return;
    const field = td.dataset.f || '';
    const value = td.textContent?.trim() || '';
    const allowed = ['date', 'on1m', 'on3m', 'on6m', 'on12m'];
    if (!allowed.includes(field)) return;
    store.setLiborCurrent({ [field]: field === 'date' ? value : value });
    toast('LIBOR 利率已修改，外币融资测算将按新基准执行');
  }

  function renderLiborHistory(): void {
    if (!liborHistoryBody.value) return;
    const rows = store.getLpr().libor.history || [];
    liborHistoryBody.value.innerHTML = sanitizeTableSectionHtml(rows.map((row, index) =>
      `<tr data-index="${index}"><td contenteditable="true" class="cell-center">${cellText(row[0])}</td>`
      + `<td contenteditable="true" class="cell-num">${cellText(row[1])}</td>`
      + `<td contenteditable="true" class="cell-num">${cellText(row[2])}</td>`
      + `<td contenteditable="true" class="cell-num">${cellText(row[3])}</td>`
      + `<td contenteditable="true" class="cell-num">${cellText(row[4])}</td>`
      + `<td>${cellText(row[5])}</td></tr>`
    ).join(''), 'tbody');
  }

  function onLiborHistoryEdit(event: Event): void {
    const target = event.target as Element | null;
    const td = target?.closest('td[contenteditable]');
    const row = td?.closest('tr');
    if (!row) return;
    const index = Number(row.getAttribute('data-index'));
    const values = [...row.querySelectorAll('td')].map(cell => cell.textContent?.trim() || '');
    store.updateLiborHistory(index, values);
    toast('LIBOR 历史数据已修改');
  }

  function openLiborUpdate(): void {
    const current = store.getLpr().libor.current;
    liborDate.value = current.date;
    liborOn1m.value = parseNum(current.on1m) || '';
    liborOn3m.value = parseNum(current.on3m) || '';
    liborOn6m.value = parseNum(current.on6m) || '';
    liborOn12m.value = parseNum(current.on12m) || '';
  }

  function saveLiborUpdate(): boolean {
    const nextDate = liborDate.value;
    const next1m = Number(liborOn1m.value);
    const next3m = Number(liborOn3m.value);
    const next6m = Number(liborOn6m.value);
    const next12m = Number(liborOn12m.value);
    if (!nextDate || !next1m || !next3m || !next6m || !next12m) {
      toast('请完整填写 LIBOR 生效日期与四档利率（1M/3M/6M/1Y）');
      return false;
    }
    // 历史归档：旧当前值入历史
    const prev = store.getLpr().libor.current;
    if (prev.date) {
      store.updateLiborHistory(store.getLpr().libor.history.length, [
        prev.date, prev.on1m, prev.on3m, prev.on6m, prev.on12m, '手动更新归档'
      ]);
    }
    store.replaceLibor(
      {
        date: nextDate,
        on1m: `${next1m.toFixed(2)}%`,
        on3m: `${next3m.toFixed(2)}%`,
        on6m: `${next6m.toFixed(2)}%`,
        on12m: `${next12m.toFixed(2)}%`
      },
      store.getLpr().libor.history
    );
    toast(`LIBOR 已更新：${nextDate} 起执行，外币融资测算将按新基准执行`);
    return true;
  }

  return {
    renderLpr,
    onLprEdit,
    renderLprHistory,
    onLprHistoryEdit,
    openLprHistory,
    openLprUpdate,
    saveLprUpdate,
    renderLibor,
    onLiborEdit,
    renderLiborHistory,
    onLiborHistoryEdit,
    openLiborUpdate,
    saveLiborUpdate
  };
}
