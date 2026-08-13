// 融资台账 composable：负责台账切换、排序、人工编辑和 Excel 导出。

import { ref, type Ref } from 'vue';
import { updateLoanBalance } from '../../services/financing/financing-use-cases';
import { escapeHtml } from '../../utils/text';
import { sanitizeTableSectionHtml } from '../../utils/html';
import { exportTableExcel } from '../../utils/table-export';
import type { FinancingColumn, FinancingLedger, FinancingStore } from '../../types/financing';

export type FinancingLedgerView = 'core' | 'all';

interface FinancingLedgerOptions {
  store: FinancingStore;
  head: Ref<HTMLElement | null>;
  body: Ref<HTMLElement | null>;
  count: Ref<HTMLElement | null>;
  toast: (message: string) => void;
}

export interface FinancingLedgerController {
  activeLedger: Ref<string>;
  ledgerViewMode: Ref<FinancingLedgerView>;
  currentLedger: () => FinancingLedger & { allColumns: FinancingColumn[] };
  renderLedgerHead: () => void;
  renderLedger: () => void;
  renderLedgerAll: () => void;
  switchLedger: (key: string) => void;
  setLedgerView: (view: FinancingLedgerView) => void;
  onLedgerSortClick: (event: Event) => void;
  onLedgerEdit: (event: Event) => void;
  downloadLedger: () => void;
  exportTableExcel: (filename: string, headers: unknown[], rows: unknown[][]) => void;
}

export function useFinancingLedger({
  store,
  head,
  body,
  count,
  toast
}: FinancingLedgerOptions): FinancingLedgerController {
  const activeLedger = ref('loans');
  const ledgerViewMode = ref<FinancingLedgerView>('core');
  let ledgerSort: { key: string | null; dir: -1 | 0 | 1 } = { key: null, dir: 0 };

  function parseNum(value: unknown): number {
    return Number(String(value ?? '').replace(/[^\d.-]/g, '')) || 0;
  }

  function cellText(value: unknown): string {
    return escapeHtml(value == null ? '' : String(value));
  }

  function currentLedger(): FinancingLedger & { allColumns: FinancingColumn[] } {
    return store.getLedger(activeLedger.value, ledgerViewMode.value);
  }

  function renderLedgerHead(): void {
    const element = head.value;
    if (!element) return;
    const { columns } = currentLedger();
    element.innerHTML = sanitizeTableSectionHtml(columns.map(column => {
      const arrow = ledgerSort.key === column.key ? (ledgerSort.dir === 1 ? '↑' : '↓') : '';
      const className = column.type === 'num' ? 'th-sort th-num' : 'th-sort';
      return `<th class="${className}" data-key="${cellText(column.key)}">${cellText(column.label)}<span class="sort-arrow">${arrow}</span></th>`;
    }).join(''), 'thead');
    element.querySelectorAll('th').forEach(th => {
      const handle = document.createElement('span');
      handle.className = 'col-resizer';
      handle.addEventListener('click', event => event.stopPropagation());
      handle.addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();
        const mouseEvent = event as MouseEvent;
        const startX = mouseEvent.pageX;
        const startW = th.offsetWidth;
        handle.classList.add('dragging');
        document.body.classList.add('col-resizing');
        const onMove = (moveEvent: MouseEvent) => {
          th.style.width = `${Math.max(56, startW + moveEvent.pageX - startX)}px`;
        };
        const onUp = () => {
          handle.classList.remove('dragging');
          document.body.classList.remove('col-resizing');
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
      th.appendChild(handle);
    });
  }

  function sortedLedgerRows() {
    const { columns, rows } = currentLedger();
    if (!ledgerSort.key || !ledgerSort.dir) return rows;
    const key = ledgerSort.key;
    const column = columns.find(item => item.key === key);
    return [...rows].sort((left, right) => {
      const leftValue = left[key];
      const rightValue = right[key];
      if (column?.type === 'num') return (parseNum(leftValue) - parseNum(rightValue)) * ledgerSort.dir;
      return String(leftValue ?? '').localeCompare(String(rightValue ?? ''), 'zh-CN') * ledgerSort.dir;
    });
  }

  function renderLedger(): void {
    const element = body.value;
    const countElement = count.value;
    if (!element || !countElement) return;
    const { columns } = currentLedger();
    const rows = sortedLedgerRows();
    countElement.textContent = `${rows.length} 笔`;
    element.innerHTML = sanitizeTableSectionHtml(rows.map(row => (
      `<tr data-id="${cellText(row.__id)}">${columns.map(column => {
        const align = column.type === 'num' ? 'cell-num' : 'cell-center';
        const editable = column.editable === false ? '' : 'contenteditable="true"';
        const value = store.formatCell(row[column.key], column);
        return `<td class="${align}" ${editable} data-f="${cellText(column.key)}">${cellText(value)}</td>`;
      }).join('')}</tr>`
    )).join(''), 'tbody');
  }

  function renderLedgerAll(): void {
    renderLedgerHead();
    renderLedger();
  }

  function switchLedger(key: string): void {
    if (key === activeLedger.value) return;
    activeLedger.value = key;
    ledgerSort = { key: null, dir: 0 };
    renderLedgerAll();
  }

  function setLedgerView(view: FinancingLedgerView): void {
    if (view === ledgerViewMode.value) return;
    ledgerViewMode.value = view;
    ledgerSort = { key: null, dir: 0 };
    renderLedgerAll();
  }

  function onLedgerSortClick(event: Event): void {
    const target = event.target as Element | null;
    const th = target?.closest('th');
    if (!th || target?.closest('.col-resizer')) return;
    const key = th.getAttribute('data-key');
    if (!key) return;
    if (ledgerSort.key !== key) ledgerSort = { key, dir: 1 };
    else if (ledgerSort.dir === 1) ledgerSort = { key, dir: -1 };
    else ledgerSort = { key: null, dir: 0 };
    renderLedgerAll();
  }

  function onLedgerEdit(event: Event): void {
    const target = event.target as Element | null;
    const td = target?.closest('td[contenteditable]') as HTMLElement | null;
    if (!td) return;
    const rowId = td.closest('tr')?.getAttribute('data-id');
    const field = td.dataset.f;
    if (!rowId || !field) return;
    const value = td.textContent?.trim() || '';
    const result = activeLedger.value === 'loans' && field === 'balance'
      ? updateLoanBalance(store, rowId, value)
      : (() => {
        const ok = store.updateField(activeLedger.value, rowId, field, value);
        return { ok, message: ok ? '台账已更新' : '台账更新失败' };
      })();
    toast(result.message || (result.ok ? '台账已更新，相关指标已同步' : '台账更新失败'));
  }

  function downloadLedger(): void {
    const ledger = currentLedger();
    const columns = ledger.allColumns;
    exportTableExcel(
      `融资管理台账-${ledger.fileName}.xls`,
      columns.map(column => column.label),
      sortedLedgerRows().map(row => columns.map(column => row[column.key] ?? ''))
    );
    toast(`${ledger.fileName}已导出全部字段`);
  }

  return {
    activeLedger,
    ledgerViewMode,
    currentLedger,
    renderLedgerHead,
    renderLedger,
    renderLedgerAll,
    switchLedger,
    setLedgerView,
    onLedgerSortClick,
    onLedgerEdit,
    downloadLedger,
    exportTableExcel
  };
}
