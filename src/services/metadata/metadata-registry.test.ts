import { describe, expect, it } from 'vitest';
import { metadataRegistry } from './metadata-registry';

describe('融资外币贷款资料表注册', () => {
  it('注册为独立 forex 表，并按外币贷款 Sheet 识别', () => {
    expect(metadataRegistry.table('financing', 'forex')).toMatchObject({
      id: 'forex',
      label: '外币贷款',
      templateSheet: '外币贷款'
    });
    expect(metadataRegistry.tableIdForSheet('financing', '外币贷款')).toBe('forex');
    expect(metadataRegistry.fieldsForTable('financing', 'forex').map(field => field.key)).toEqual(expect.arrayContaining([
      'finEntity',
      'loanBank',
      'contractNo',
      'financingType',
      'loanAmount',
      'currency',
      'startDate',
      'maturityDate',
      'outstandingBalance'
    ]));
  });

  it('外币贷款槽位指向 forex，真实上传不会默认落入本币贷款表', () => {
    const agent = metadataRegistry.get('financing');
    const slot = agent?.uploadSlots?.find(item => item.id === 'foreign-loan');
    expect(slot).toMatchObject({
      id: 'foreign-loan',
      label: '外币贷款',
      primaryTableId: 'forex'
    });
  });
});

describe('计算字段与标签映射契约', () => {
  it('融资授信标签能映射到计算模型消费的已用/可用额度字段', () => {
    expect(metadataRegistry.matchField('financing', 'creditFacility', '已提用金额')?.key).toBe('creditUsed');
    expect(metadataRegistry.matchField('financing', 'creditFacility', '可用额度')?.key).toBe('creditRemain');
  });

  it('资金预测现金流标签能映射到来源、可调与方向字段', () => {
    expect(metadataRegistry.matchField('forecast', 'cashflowEvent', '现金流类别')?.key).toBe('flowType');
    expect(metadataRegistry.matchField('forecast', 'cashflowEvent', '现金流方向')?.key).toBe('flowDirection');
    expect(metadataRegistry.matchField('forecast', 'cashflowEvent', '来源表')?.key).toBe('sourceTable');
    expect(metadataRegistry.matchField('forecast', 'cashflowEvent', '是否可调整')?.key).toBe('adjustable');
    expect(metadataRegistry.matchField('forecast', 'bankBalance', '现金流用途标记')?.key).toBe('usageMark');
  });

  it('经营分析报表合计字段可直接进入指标计算', () => {
    expect(metadataRegistry.matchField('analysis', 'balanceSheet', '资产总计')?.key).toBe('totalAssets');
    expect(metadataRegistry.matchField('analysis', 'balanceSheet', '固定资产净额')?.key).toBe('fixedAsset');
    expect(metadataRegistry.matchField('analysis', 'balanceSheet', '流动负债合计')?.key).toBe('currentLiabilities');
  });

  it('标签集明确区分核心计算字段与次要展示字段', () => {
    const tags = metadataRegistry.tagGroupsForTable('forecast', 'cashflowEvent').flatMap(group => group.tags);
    expect(tags.find(tag => tag.key === 'amount')?.tagCategory).toBe('core');
    expect(tags.find(tag => tag.key === 'counterparty')?.tagCategory).toBe('secondary');
  });

  it('债券后台机构字段与展示债权人字段不再因同名标签产生冲突', () => {
    expect(metadataRegistry.matchField('financing', 'bondLedger', '债权人/承销商')?.key).toBe('creditorUnderwriter');
  });
});

describe('融资多 Sheet 表格归属（按列头推断）', () => {
  it('授信文件（授信机构/授信额度等）推断为 creditFacility', () => {
    expect(metadataRegistry.tableIdForColumns('financing', [
      '授信机构', '授信起始日', '授信到期日', '授信额度', '授信币种'
    ])).toBe('creditFacility');
  });

  it('还款计划文件（还本日期/应还本金/应付利息）推断为 repaymentSchedule', () => {
    expect(metadataRegistry.tableIdForColumns('financing', [
      '还本日期', '应还本金', '应付利息'
    ])).toBe('repaymentSchedule');
  });

  it('LPR 文件（期限品种/LPR/发布日期）推断为 lprHistory', () => {
    expect(metadataRegistry.tableIdForColumns('financing', [
      '期限品种', 'LPR', '发布日期', '加点', '重定价日期'
    ])).toBe('lprHistory');
  });

  it('担保文件推断为 guaranteeLedger', () => {
    expect(metadataRegistry.tableIdForColumns('financing', [
      '业务编号', '保证方式', '保证合同号', '担保金额', '担保占用', '可用担保额度'
    ])).toBe('guaranteeLedger');
  });

  it('本币贷款文件与默认表同分时保持 fallback（financingLedger），不误改判', () => {
    const columns = ['业务单位', '金融机构名称', '借款合同编号', '融资类别', '业务金额',
      '业务币种', '业务起息日', '业务到期日', '担保方式', '利率(%)', '剩余本金余额',
      '下次还本日期', '融资状态'];
    // fallback=financingLedger 时与 forex 同分 → 保持 fallback
    expect(metadataRegistry.tableIdForColumns('financing', columns, 'financingLedger')).toBe('financingLedger');
    // fallback 为空（审阅链路兜底）时返回首个最高分表 financingLedger
    expect(metadataRegistry.tableIdForColumns('financing', columns, '')).toBe('financingLedger');
  });

  it('单列匹配（阈值 2 以下）不误改判，保持 fallback', () => {
    expect(metadataRegistry.tableIdForColumns('financing', ['授信币种'], 'financingLedger')).toBe('financingLedger');
    expect(metadataRegistry.tableIdForColumns('financing', [], '')).toBe('');
  });
});
