// 融资授信 composable：负责授信摘要、明细编辑、新增、覆盖和导出。

import { addCredit } from '../../services/financing/financing-use-cases';
import type { Ref } from 'vue';
import { sanitizeDomTemplateHtml, sanitizeTableSectionHtml } from '../../utils/html';
import { exportTableExcel } from '../../utils/table-export';
import { escapeHtml } from '../../utils/text';
import type { FinancingStore } from '../../types/financing';

interface FinancingCreditOptions {
  store: FinancingStore;
  summary: Ref<HTMLElement | null>;
  bankList: Ref<HTMLElement | null>;
  body: Ref<HTMLElement | null>;
  toast: (message: string) => void;
}

export interface FinancingCreditController {
  renderCredit: () => void;
  onCreditEdit: (event: Event) => void;
  onCreditClick: (event: Event) => void;
  addBank: () => void;
  overwriteCredit: () => void;
  downloadCredit: () => void;
}

export function useFinancingCredit({
  store,
  summary,
  bankList,
  body,
  toast
}: FinancingCreditOptions): FinancingCreditController {
  function fmt(value: unknown): string {
    return Number(value || 0).toLocaleString('zh-CN');
  }

  function cellText(value: unknown): string {
    return escapeHtml(value == null ? '' : String(value));
  }

  function parseNum(value: unknown): number {
    return Number(String(value ?? '').replace(/[^\d.-]/g, '')) || 0;
  }

  function renderCreditSummary(): void {
    if (!summary.value || !bankList.value) return;
    const creditSummary = store.getCreditSummary();
    const rows = creditSummary.rows || [];
    const currencies = [...new Set(rows.map(row => row.ccy || '--'))].join(' / ') || '--';
    const nextEnd = rows.map(row => row.creditEnd).filter(Boolean).sort()[0] || '--';
    summary.value.innerHTML = sanitizeDomTemplateHtml(`
    <div class="credit-summary-item"><span>授信机构</span><b>${creditSummary.count} 家</b></div>
    <div class="credit-summary-item"><span>授信额度</span><b>${fmt(creditSummary.total)} 万</b></div>
    <div class="credit-summary-item"><span>币种 / 最近到期</span><b title="${cellText(`${currencies} · ${nextEnd}`)}">${cellText(`${currencies} · ${nextEnd}`)}</b></div>`);
    bankList.value.innerHTML = sanitizeDomTemplateHtml(rows.length
      ? rows.map(row => `<div class="credit-bank-item"><span title="${cellText(row.creditBank || '--')}">${cellText(row.creditBank || '--')}</span><b>${fmt(parseNum(row.creditLimit))}</b><small>${cellText(row.creditStart || '--')} → ${cellText(row.creditEnd || '--')} · ${cellText(row.guarantee || '--')}</small></div>`).join('')
      : '<div class="credit-summary-note">暂无授信明细，请新增或上传数据。</div>');
  }

  function renderCredit(): void {
    if (!body.value) return;
    const ledger = store.getLedger('credit', 'all');
    body.value.innerHTML = sanitizeTableSectionHtml(ledger.rows.map(row =>
      `<tr data-id="${cellText(row.__id)}">${ledger.columns.map(column => {
        const value = store.formatCell(row[column.key], column);
        return `<td contenteditable="true" class="${column.type === 'num' ? 'cell-num' : 'cell-center'}" data-f="${cellText(column.key)}" data-label="${cellText(column.label)}">${cellText(value)}</td>`;
      }).join('')}
      <td><button class="row-del" data-id="${cellText(row.__id)}" type="button" title="删除该条授信" aria-label="删除">删除该条</button></td></tr>`).join(''), 'tbody');
    renderCreditSummary();
  }

  function onCreditEdit(event: Event): void {
    const target = event.target as Element | null;
    const td = target?.closest('td[contenteditable]') as HTMLElement | null;
    if (!td) return;
    const rowId = td.closest('tr')?.getAttribute('data-id');
    const field = td.dataset.f;
    if (!rowId || !field) return;
    store.updateField('credit', rowId, field, td.textContent?.trim() || '');
    toast('授信数据已更新，相关指标已同步');
  }

  function onCreditClick(event: Event): void {
    const target = event.target as Element | null;
    const button = target?.closest('[data-id]') as HTMLElement | null;
    if (!button || !button.classList.contains('row-del')) return;
    const row = store.getLedger('credit', 'all').rows.find(item => item.__id === button.dataset.id);
    const bank = row?.creditBank || '该机构';
    store.removeRow('credit', button.dataset.id || '');
    toast(`已删除「${bank}」的授信记录`);
  }

  function addBank(): void {
    const result = addCredit(store, 0);
    toast(result.ok ? '已新增授信机构，请编辑完整的 9 个模板字段' : result.message);
  }

  function overwriteCredit(): void {
    const creditBody = body.value;
    if (!creditBody) return;
    const ledger = store.getLedger('credit', 'all');
    const rows = ledger.rows.map(row => {
      const tr = [...creditBody.querySelectorAll('tr')].find(item => item.getAttribute('data-id') === row.__id);
      if (!tr) return row;
      const next = { ...row };
      tr.querySelectorAll<HTMLElement>('td[contenteditable]').forEach(td => {
        if (td.dataset.f) next[td.dataset.f] = td.textContent?.trim() || '';
      });
      return next;
    });
    store.overwriteRows('credit', rows);
    toast(`已覆盖原授信版本（${ledger.columns.length} 个模板字段）`);
  }

  function downloadCredit(): void {
    const ledger = store.getLedger('credit', 'all');
    exportTableExcel(
      '综合授信额度.xls',
      ledger.columns.map(column => column.label),
      ledger.rows.map(row => ledger.columns.map(column => row[column.key] ?? ''))
    );
    toast('综合授信额度已导出 Excel');
  }

  return {
    renderCredit,
    onCreditEdit,
    onCreditClick,
    addBank,
    overwriteCredit,
    downloadCredit
  };
}
