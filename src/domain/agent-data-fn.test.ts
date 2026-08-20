import { describe, expect, it } from 'vitest';
import { agentData } from './agent-data';

// 用客户真实数据结构（field_N 未语义映射）验证 buildForecastModel 的算法能正确识别
// 投资/筹资/经营/授信/票据，字段位取自客户“现金流事件汇总/应收/应付/授信/票据”表。
describe('资金预测 field_N 兼容（客户原始数据结构）', () => {
  const dataset = {
    target: 'forecast',
    tables: [
      // bankBalance 已映射语义字段
      { tableId: 'bankBalance', records: [{ balanceDate: '2026-07-31', accountName: '银行存款', bookBalance: '3200000' }] },
      // receivablePlan: field_1=客户名称 field_2=单据编号 field_6=应收金额 field_10=预计回款日
      { tableId: 'receivablePlan', records: [
        { field_1: '华东新能源汽车', field_2: 'AR202608001', field_6: '1200000', field_10: '2026-08-18' },
        { field_1: '浙江精密传动', field_2: 'AR202608002', field_6: '850000', field_10: '2026-08-25' }
      ]},
      // payablePlan: field_6=应付金额 field_10=计划付款日
      { tableId: 'payablePlan', records: [
        { field_1: '常州合金材料', field_2: 'AP202608001', field_6: '1600000', field_10: '2026-08-16' }
      ]},
      // billAsset: field_1=票据编号 field_5=票面金额
      { tableId: 'billAsset', records: [
        { field_1: 'BN001', field_5: '900000' },
        { field_1: 'BN002', field_5: '1100000' },
        { field_1: 'BN003', field_5: '650000' }
      ]},
      // forecastCredit: field_3=授信总额度 field_4=已用 field_5=可用额度(已批未提)
      { tableId: 'forecastCredit', records: [
        { field_1: '招商银行', field_3: '5000000', field_4: '1800000', field_5: '3200000' },
        { field_1: '浦发银行', field_3: '3000000', field_4: '0', field_5: '3000000' },
        { field_1: '工商银行', field_3: '4000000', field_4: '1200000', field_5: '2800000' }
      ]},
      // cashflowEvent（现金流事件汇总）：field_1=日期 field_2=方向 field_3=类别 field_5=金额
      { tableId: 'cashflowEvent', records: [
        { field_1: '2026-08-20', field_2: '流出', field_3: '投资活动', field_4: '设备款', field_5: '-1200000' },
        { field_1: '2026-09-01', field_2: '流入', field_3: '投资活动', field_4: '理财到期', field_5: '1006466.67' },
        { field_1: '2026-08-26', field_2: '流出', field_3: '筹资活动', field_4: '还本', field_5: '-1000000' },
        { field_1: '2026-08-14', field_2: '流入', field_3: '经营活动', field_4: '现销回款', field_5: '420000' },
        { field_1: '2026-08-15', field_2: '流出', field_3: '经营活动', field_4: '工资社保', field_5: '-2120000' },
        // 13周水位键值配置
        { field_1: '起始可用资金', field_2: '3200000', field_3: '' },
        { field_1: '安全线', field_2: '2000000', field_3: '' }
      ]}
    ]
  };

  it('能从 field_N 结构正确识别投资/筹资/经营/授信/票据', () => {
    const model = agentData.buildForecastModel(dataset);
    expect(model).not.toBeNull();
    // 授信可用 = 320+300+280 万
    expect(model?.availableCredit).toBe(3200000 + 3000000 + 2800000);
    // 票据 = 90+110+65 万
    expect(model?.billAssets).toBe(900000 + 1100000 + 650000);
    // 安全线读配置 = 200 万
    expect(model?.safeLine).toBe(2000000);
    // 起始资金读配置 = 320 万
    expect(model?.bankBalance).toBe(3200000);

    const events = model?.events || [];
    // 投资事件 2 条
    const invEvents = events.filter(e => e.category === 'investing');
    expect(invEvents).toHaveLength(2);
    // 筹资事件 1 条
    const finEvents = events.filter(e => e.category === 'financing');
    expect(finEvents).toHaveLength(1);
    // 经营事件：只来自现金流事件汇总（经营流入460v/流出2120等 2 条；应收/应付台账不重复计入）
    const opEvents = events.filter(e => e.category === 'operating');
    expect(opEvents).toHaveLength(2);

    // 投资流入应为 1006466.67，投资流出 1200000
    const invIn = invEvents.filter(e => e.amount > 0).reduce((s, e) => s + e.amount, 0);
    const invOut = invEvents.filter(e => e.amount < 0).reduce((s, e) => s + Math.abs(e.amount), 0);
    expect(invIn).toBeCloseTo(1006466.67, 2);
    expect(invOut).toBe(1200000);
  });
});
