import { describe, expect, it } from 'vitest';
import { createMappingDraftStore } from './upload-review-mapping-draft-store';

describe('upload-review-mapping-draft-store', () => {
  it('保持旧版 key 协议，并只保存可用列映射', () => {
    const values = new Map<string, unknown>();
    const store = createMappingDraftStore({
      target: 'financing',
      read: key => values.get(key),
      write: (key, value) => values.set(key, value)
    });

    const draft = store.save('融资台账.csv', '贷款明细', 'loans', [
      { columnIndex: 0, key: 'loanBank', label: '贷款银行' },
      { columnIndex: 1, key: '', label: '贷款金额' },
      { columnIndex: 2, key: '', label: '' }
    ]);

    expect(store.key('融资台账.csv', '贷款明细', 'loans'))
      .toBe('bon_mapping_draft_v2_financing::loans::融资台账.csv::贷款明细');
    expect(draft?.mappings).toHaveLength(2);
    expect(store.load('融资台账.csv', '贷款明细', 'loans')).toEqual(draft);
  });

  it('读取损坏草稿时返回 null，不让页面渲染层接触 unknown', () => {
    const store = createMappingDraftStore({
      target: 'audit',
      read: () => ({ mappings: [{ columnIndex: 'bad', key: null, label: null }] }),
      write: () => {}
    });

    expect(store.load('申请材料.xlsx', 'Sheet1', '')).toBeNull();
  });
});
