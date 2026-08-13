// 上传审阅页字段映射表格事件：列选中、字段增删、行删除、标签拖拽投放。

interface TableEventDeps {
  setActiveColumnIndex: (value: number) => void;
  markActiveColumn: (table: HTMLTableElement) => void;
  addFieldColumn: (table: HTMLTableElement) => unknown;
  removeFieldColumn: (table: HTMLTableElement, index: number) => unknown;
  applyTagToColumn: (columnIndex: number, key: string, label: string) => unknown;
  getTagLabelByKey: (key: string) => string;
}

interface TagDropData {
  key?: string;
  label?: string;
  [key: string]: unknown;
}

function isDataTransferText(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types || []).includes('text/plain');
}

export function createUploadReviewTableEvents(deps: TableEventDeps) {
  if (!deps) throw new Error('缺少上传审阅表格事件依赖对象');

  function bindReviewTableEvents(table: HTMLTableElement): void {
    table.addEventListener('click', event => handleTableClick(event, table));
    table.addEventListener('dragover', event => handleTableDragOver(event, table));
    table.addEventListener('dragleave', () => clearDropReady(table));
    table.addEventListener('drop', event => handleTableDrop(event, table));
  }

  function handleTableClick(event: MouseEvent, table: HTMLTableElement): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const cell = target.closest<HTMLTableCellElement>('th,td');
    const action = target instanceof HTMLElement ? target.dataset.action : undefined;
    if (cell && !cell.classList.contains('control-cell') && cell.cellIndex >= 0) {
      const maxIndex = table.querySelectorAll('.key-row .key-input').length - 1;
      deps.setActiveColumnIndex(Math.max(0, Math.min(cell.cellIndex, maxIndex)));
      deps.markActiveColumn(table);
    }
    if (action === 'add-col') deps.addFieldColumn(table);
    if (action === 'remove-field') {
      const index = target.closest<HTMLTableCellElement>('th')?.cellIndex;
      if (Number.isInteger(index)) deps.removeFieldColumn(table, index as number);
    }
    if (action === 'remove-row') {
      const row = target.closest<HTMLTableRowElement>('tr');
      if (row && row.rowIndex > 1) row.remove();
    }
  }

  function handleTableDragOver(event: DragEvent, table: HTMLTableElement): void {
    if (!isDataTransferText(event)) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const cell = target.closest<HTMLTableCellElement>('th,td');
    if (!cell || cell.classList.contains('control-cell')) return;
    event.preventDefault();
    clearDropReady(table);
    const inputs = Array.from(table.querySelectorAll<HTMLInputElement>('.key-row .key-input'));
    const input = inputs[Math.max(0, Math.min(cell.cellIndex, inputs.length - 1))];
    input?.classList.add('tag-drop-ready');
  }

  function handleTableDrop(event: DragEvent, table: HTMLTableElement): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    let data: TagDropData = {};
    try {
      const raw = event.dataTransfer?.getData('application/json') || '{}';
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as TagDropData;
      }
    } catch {
      data = { key: event.dataTransfer?.getData('text/plain') || '' };
    }
    const key = data.key || event.dataTransfer?.getData('text/plain') || '';
    const cell = target.closest<HTMLTableCellElement>('th,td');
    if (!key || !cell || cell.classList.contains('control-cell')) return;
    event.preventDefault();
    clearDropReady(table);
    deps.applyTagToColumn(cell.cellIndex, key, data.label || deps.getTagLabelByKey(key));
  }

  function clearDropReady(table: HTMLTableElement): void {
    table.querySelectorAll('.key-input.tag-drop-ready').forEach(input => (
      input.classList.remove('tag-drop-ready')
    ));
  }

  return { bindReviewTableEvents };
}
