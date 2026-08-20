// 还款计划明细 composable：右侧面板摘要、近期列表、完整明细编辑与导出。

import type { Ref } from 'vue';
import { exportTableExcel } from '../../utils/table-export';
import { sanitizeTableSectionHtml, sanitizeInlineHtml } from '../../utils/html';
import { escapeHtml } from '../../utils/text';
import type { FinancingRow, FinancingStore } from '../../types/financing';

interface FinancingRepaymentOptions {
  store: FinancingStore;
  summary: Ref<HTMLElement | null>;
  list: Ref<HTMLElement | null>;
  body: Ref<HTMLElement | null>;
  toast: (message: string) => void;
}

export interface FinancingRepaymentController {
  renderPlan: () => void;
  renderPlanTable: () => void;
  onPlanEdit: (event: Event) => void;
  addRow: () => void;
  overwritePlan: () => void;
  downloadPlan: () => void;
}

export function useFinancingRepayment({
  store,
  summary,
  list,
  body,
  toast
}: FinancingRepaymentOptions): FinancingRepaymentController {
  function cellText(value: unknown): string {
    return escapeHtml(value == null ? '' : String(value));
  }

  function numberValue(value: unknown): number {
    return Number(String(value ?? '').replace(/[^\d.-]/g, '')) || 0;
  }

  function formatNum(value: unknown): string {
    return Number(value || 0).toLocaleString('zh-CN');
  }

  function fmtDate(value: unknown): string {
    const text = String(value ?? '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text.slice(5) : text || '--';
  }

  function planRows(): FinancingRow[] {
    const rows = store.getLedger('repayment', 'all').rows;
    return [...rows].sort((left, right) => {
      const leftDate = String(left.repaymentDate ?? '');
      const rightDate = String(right.repaymentDate ?? '');
      return leftDate.localeCompare(rightDate);
    });
  }

  function renderPlan(): void {
    if (!summary.value || !list.value) return;
    const rows = planRows();
    const principal = rows.reduce((sum, row) => sum + numberValue(row.principal), 0);
    const interest = rows.reduce((sum, row) => sum + numberValue(row.interest), 0);
    summary.value.innerHTML = sanitizeInlineHtml(
      `<div class="rp-summary-row"><span>计划笔数</span><strong>${rows.length} 笔</strong></div>`
      + `<div class="rp-summary-row"><span>本金合计</span><strong>${formatNum(principal)} 万</strong></div>`
      + `<div class="rp-summary-row"><span>利息合计</span><strong>${formatNum(interest)} 万</strong></div>`
    );
    const upcoming = rows.slice(0, 5);
    list.value.innerHTML = sanitizeInlineHtml(upcoming.map(row =>
      `<div class="rp-item">`
      + `<span class="rp-item-date">${cellText(fmtDate(row.repaymentDate))}</span>`
      + `<span class="rp-item-body">${cellText(row.bank || row.creditor || '--')}<i>${cellText(row.type || '还款')}</i></span>`
      + `<strong class="rp-item-amount">${formatNum(row.total ?? (numberValue(row.principal) + numberValue(row.interest)))}</strong>`
      + `</div>`
    ).join('') + (rows.length > 5 ? `<div class="rp-more">另有 ${rows.length - 5} 笔 · 点击「维护明细」查看全部</div>` : ''));
  }

  /** 渲染维护明细弹窗中的还款计划表格（body 在弹窗 v-if 渲染后才存在）。 */
  function renderPlanTable(): void {
    if (!body.value) return;
    const columns = store.getLedger('repayment', 'all').columns;
    const rows = planRows();
    body.value.innerHTML = sanitizeTableSectionHtml(rows.map(row =>
      `<tr data-id="${cellText(row.__id)}">${columns.map(column => {
        const value = store.formatCell(row[column.key], column);
        return `<td contenteditable="true" class="${column.type === 'num' ? 'cell-num' : 'cell-center'}" data-f="${cellText(column.key)}">${cellText(value)}</td>`;
      }).join('')}
      <td><button class="row-del" data-id="${cellText(row.__id)}" type="button">删除</button></td></tr>`
    ).join(''), 'tbody');
  }

  function onPlanEdit(event: Event): void {
    const target = event.target as Element | null;
    const td = target?.closest('td[contenteditable]') as HTMLElement | null;
    if (!td) return;
    const rowId = td.closest('tr')?.getAttribute('data-id');
    const field = td.dataset.f;
    if (!rowId || !field) return;
    const value = td.textContent?.trim() || '';
    const ok = store.updateField('repayment', rowId, field, value);
    toast(ok ? '还款计划已更新，相关指标已同步' : '还款计划更新失败');
  }

  function addRow(): void {
    const index = store.getLedger('repayment', 'all').rows.length + 1;
    const row = store.addRow('repayment', {
      seq: String(index).padStart(2, '0'),
      bank: '待补录',
      contractNo: '待补录',
      repaymentDate: '',
      principal: 0,
      interest: 0,
      total: 0,
      type: '手动新增'
    });
    toast(row ? '已新增还款计划行，请填写还款日与金额' : '当前数据源不支持新增');
  }

  function overwritePlan(): void {
    const rows = [...(body.value?.querySelectorAll('tr[data-id]') || [])].map(tr => {
      const cells = [...tr.querySelectorAll('td')].map(cell => cell.textContent?.trim() || '');
      const row: FinancingRow = { __id: tr.getAttribute('data-id') || '' };
      const columns = store.getLedger('repayment', 'all').columns;
      columns.forEach((column, index) => {
        row[column.key] = cells[index] ?? '';
      });
      return row;
    });
    store.overwriteRows('repayment', rows);
    toast('还款计划已覆盖保存');
  }

  function downloadPlan(): void {
    const rows = planRows();
    exportTableExcel(
      '还款计划明细.xls',
      ['序号', '银行/机构', '合同号', '还款日', '本金(万)', '利息(万)', '合计(万)', '类型'],
      rows.map(row => [row.seq, row.bank, row.contractNo, row.repaymentDate, row.principal, row.interest, row.total, row.type])
    );
    toast('还款计划已导出 Excel');
  }

  return {
    renderPlan,
    renderPlanTable,
    onPlanEdit,
    addRow,
    overwritePlan,
    downloadPlan
  };
}
