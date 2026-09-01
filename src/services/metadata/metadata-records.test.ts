import { describe, expect, it } from 'vitest';
import { buildTableMetadataRecord } from './metadata-records';

describe('metadata-records', () => {
  it('同一 canonical key 的多列保留为多个带来源值，不发生覆盖', () => {
    const record = buildTableMetadataRecord([
      { columnIndex: 2, key: 'invoiceAmount', label: '发票金额', value: ['38.80'] },
      { columnIndex: 5, key: 'invoiceAmount', label: '发票金额', value: ['47.90'] }
    ], { fileName: '发票.xlsx', sheetName: '发票' });

    expect(record.fields).toHaveLength(1);
    expect(record.fields[0]).toMatchObject({ key: 'invoiceAmount' });
    expect(record.fields[0].values).toEqual([
      { value: '38.80', occurrence: 0, sourceFieldId: 'column:2', sourceColumnIndex: 2 },
      { value: '47.90', occurrence: 1, sourceFieldId: 'column:5', sourceColumnIndex: 5 }
    ]);
  });
});
