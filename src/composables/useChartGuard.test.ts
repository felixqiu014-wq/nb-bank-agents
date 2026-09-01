import { describe, expect, it } from 'vitest';
import { ALL_ZERO_MESSAGE, NO_DATA_MESSAGE, diagnoseChart } from './useChartGuard';

describe('useChartGuard diagnoseChart（统一图表校验层）', () => {
  it('空输入 → no-data「暂无数据」', () => {
    expect(diagnoseChart({})).toMatchObject({ ok: false, kind: 'no-data', message: NO_DATA_MESSAGE });
  });

  it('series 为空数组 → no-data', () => {
    expect(diagnoseChart({ title: '图', series: [] })).toMatchObject({ ok: false, kind: 'no-data' });
  });

  it('series values 为空数组 → no-data（有结构但无数值点）', () => {
    expect(diagnoseChart({ title: '图', series: [{ name: 'S', values: [] }] })).toMatchObject({
      ok: false,
      kind: 'no-data'
    });
  });

  it('radar：仅 indicators 有名字但 series 空 → no-data', () => {
    expect(diagnoseChart({ title: '雷达', indicators: ['周转率'], series: [] })).toMatchObject({
      ok: false,
      kind: 'no-data'
    });
  });

  it('radar：indicators 非空 + series values 非空 → ok（indicators 是名字，不误判全零）', () => {
    const diag = diagnoseChart({
      title: '雷达',
      indicators: ['应收账款周转率', '存货周转率'],
      series: [{ name: '本期', values: [4.8, 4.0] }]
    });
    expect(diag).toEqual({ ok: true });
  });

  it('series 有结构但 values 全 0 → all-zero「数据全为 0」', () => {
    expect(
      diagnoseChart({ title: '图', series: [{ name: 'S', values: [0, 0, 0] }] })
    ).toMatchObject({ ok: false, kind: 'all-zero', message: ALL_ZERO_MESSAGE });
  });

  it('bar/line 全 0（barLine 场景）→ all-zero', () => {
    expect(
      diagnoseChart({
        title: '图',
        categories: ['1月', '2月'],
        bar: { name: '本期', values: [0, 0] },
        line: { name: '对比期', values: [0, 0] }
      })
    ).toMatchObject({ ok: false, kind: 'all-zero' });
  });

  it('有数据但缺 title → missing-meta「缺少标题元数据」', () => {
    expect(diagnoseChart({ series: [{ name: 'S', values: [1, 2] }] })).toMatchObject({
      ok: false,
      kind: 'missing-meta',
      message: '缺少标题元数据'
    });
  });

  it('有数据但某系列缺 name → missing-meta「缺少系列名元数据」', () => {
    expect(
      diagnoseChart({ title: '图', series: [{ name: 'S1', values: [1] }, { values: [2] }] })
    ).toMatchObject({ ok: false, kind: 'missing-meta', message: '缺少系列名元数据' });
  });

  it('bar 系列缺 name → missing-meta（bar 也计入系列名检查）', () => {
    expect(diagnoseChart({ title: '图', categories: ['a'], bar: { values: [1] } })).toMatchObject({
      ok: false,
      kind: 'missing-meta',
      message: '缺少系列名元数据'
    });
  });

  it('有数据但 categories 为空数组 → missing-meta「缺少分类轴元数据」', () => {
    expect(
      diagnoseChart({ title: '图', categories: [], series: [{ name: 'S', values: [1] }] })
    ).toMatchObject({ ok: false, kind: 'missing-meta', message: '缺少分类轴元数据' });
  });

  it('多类元数据缺失时合并提示', () => {
    const diag = diagnoseChart({ categories: [], series: [{ values: [1] }] });
    expect(diag.ok).toBe(false);
    if (!diag.ok) {
      expect(diag.kind).toBe('missing-meta');
      expect(diag.message).toBe('缺少标题、系列名、分类轴元数据');
    }
  });

  it('pie 图：data 字段参与数值判断，name 作分类 → ok', () => {
    expect(
      diagnoseChart({
        title: '授信分布',
        categories: ['A 集团', 'B 集团'],
        series: [{ name: '授信企业分布', data: [1200, 800] }]
      })
    ).toEqual({ ok: true });
  });

  it('pie 图：data 全 0 → all-zero', () => {
    expect(
      diagnoseChart({
        title: '授信分布',
        categories: ['A 集团'],
        series: [{ name: '授信企业分布', data: [0] }]
      })
    ).toMatchObject({ ok: false, kind: 'all-zero' });
  });

  it('hbar 场景：extra 不参与数值判断，values 非 0 → ok', () => {
    expect(
      diagnoseChart({
        title: '回款率',
        categories: ['客户 A'],
        series: [{ name: '回款', values: [88] }],
        extra: { '回款率': ['--'] }
      })
    ).toEqual({ ok: true });
  });

  it('正常折线/柱状图 → ok', () => {
    expect(
      diagnoseChart({
        title: '收入趋势',
        categories: ['1月', '2月', '3月'],
        series: [
          { name: '本期', values: [100, 120, 90] },
          { name: '对比期', values: [80, 95, 70] }
        ]
      })
    ).toEqual({ ok: true });
  });
});
