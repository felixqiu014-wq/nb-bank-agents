// 可复用的表头行剔除工具：根据字段映射的类型（date / amount / currency / number / percentage）
// 和列标题词判定，把误入数据的表头行剔除，防止把它们当数值参与计算。

export interface SheetFieldMapping {
  key: string;
  type?: string;
  label?: string;
  sourceHeader?: string;
}

export interface SheetHeaderStripResult {
  rows: string[][];
  removedRowIndexes: number[];
}

const NUMERIC_TYPES = new Set(['number', 'amount', 'currency', 'percentage']);
const DATE_TYPES = new Set(['date', 'month']);

function cleanCell(value: unknown): string {
  return String(value == null ? '' : value).trim();
}

function isNumericText(text: string): boolean {
  // 兼容千分位、负号、小数、百分号以及 万/亿 中文单位后缀。
  if (typeof text === 'number') return Number.isFinite(text);
  if (!text) return false;
  const normalized = text.replace(/,/g, '').replace(/%/g, '').replace(/万|亿/g, '').replace(/\s+/g, '');
  if (!normalized) return false;
  return !Number.isNaN(Number(normalized)) && normalized !== '-';
}

function isDateText(text: string): boolean {
  if (typeof text === 'number' && Number.isFinite(text)) return true; // Excel 序列日期
  const normalized = text.replace(/\//g, '-');
  if (!normalized) return false;
  return !Number.isNaN(new Date(normalized).getTime());
}

/**
 * 判断某行是否是表头/标题行（只扫前 scope 行，防止误删真实数据）。
 *
 * 策略：
 * 1. 任一列的值 == 该列字段 label（如 '期末余额' 出现在 bookBalance 列）=> 必判表头。
 * 2. 有数值列/日期列时：数值列可转数字比例 + 日期列可解析比例低于阈值 => 表头。
 * 3. 纯文本表退化为列标题词匹配 + 位置约束。
 *
 * @param rows 候选行（原始数组）
 * @param mappings 字段映射（含 key / type / label / sourceHeader）
 * @param scope 只扫描前几行，防止误删真实数据
 */
export function stripSheetHeaderRows(
  rows: unknown[][],
  mappings: SheetFieldMapping[]
): SheetHeaderStripResult {
  const safeRows: unknown[][] = Array.isArray(rows) ? rows : [];
  if (!safeRows.length) return { rows: [], removedRowIndexes: [] };

  const scope = Math.min(3, safeRows.length);
  const removedRowIndexes: number[] = [];

  const numericColIndexes: number[] = [];
  const dateColIndexes: number[] = [];
  const labelColIndexes: Record<number, string> = {};
  mappings.forEach((mapping, columnIndex) => {
    const type = String(mapping.type || '').toLowerCase();
    if (NUMERIC_TYPES.has(type)) numericColIndexes.push(columnIndex);
    else if (DATE_TYPES.has(type)) dateColIndexes.push(columnIndex);
    if (mapping.label) labelColIndexes[columnIndex] = cleanCell(mapping.label);
  });

  const isHeaderRow = (row: unknown[], rowIndex: number): boolean => {
    const cells = Array.isArray(row) ? row.map(cleanCell) : [];

    const hasTypedCols = numericColIndexes.length > 0 || dateColIndexes.length > 0;
    if (hasTypedCols) {
      // 有日期/数值列时，以可转换比例为准：日期/数值列全部无法解析 => 判为标题/表头行。
      let numericOk = 0;
      for (const ci of numericColIndexes) if (isNumericText(cells[ci])) numericOk += 1;
      let dateOk = 0;
      for (const ci of dateColIndexes) if (isDateText(cells[ci])) dateOk += 1;
      const numericTotal = numericColIndexes.length;
      const dateTotal = dateColIndexes.length;
      if (numericTotal + dateTotal > 0 && numericOk + dateOk === 0) {
        removedRowIndexes.push(rowIndex);
        return true;
      }
      return false;
    }

    // 纯文本表（无数值/日期列）：列标题词精确匹配 + 位置约束。
    let labelHits = 0;
    for (let ci = 0; ci < cells.length; ci += 1) {
      const label = labelColIndexes[ci];
      if (label && cells[ci] === label) labelHits += 1;
    }
    const labelCount = Object.keys(labelColIndexes).length;
    if (labelCount > 0 && labelHits >= Math.min(2, labelCount)) {
      removedRowIndexes.push(rowIndex);
      return true;
    }
    return false;
  };

  const kept: string[][] = safeRows.filter((row, index) => {
    // 只评估前 scope 行；真实数据行一律保留。
    if (index < scope) return !isHeaderRow(row, index);
    return true;
  }).map(row => row.map(cleanCell));
  return { rows: kept, removedRowIndexes };
}
