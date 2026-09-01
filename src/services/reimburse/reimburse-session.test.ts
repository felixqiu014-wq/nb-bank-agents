// 付款审核 Session 解析：fixture 嵌套形态与 T11 单表预聚合扁平行形态的兼容解析测试。

import { describe, expect, it } from 'vitest';
import { backfillEvidenceImages, collectEvidencePools, parseReimburseClaims, parseReimburseHistory } from './reimburse-session';
import { runReimburseRules } from './reimburse-rules';
import fixture from '../../../tests/fixtures/reimburse/standard-dataset.json';

describe('parseReimburseClaims（fixture 嵌套形态，回归不变）', () => {
  it('解析 fixture 6 单，invoices/payment 嵌套齐全', () => {
    const claims = parseReimburseClaims(fixture);
    expect(claims.length).toBe(6);
    const claim = claims.find(item => item.claimId === 'BX-2026-1001')!;
    expect(claim.invoices.length).toBe(1);
    expect(claim.payment.no).toBe('PAY20260802001');
    expect(claim.amount).toBe(48);
  });
});

describe('parseReimburseClaims（T11 单表预聚合扁平行）', () => {
  /** 构造确认快照：reimburseClaims 表，records 为扁平行（发票多张用「；」分隔）。 */
  function flatDataset(): unknown {
    return {
      version: 3,
      target: 'reimburse',
      confirmedAt: '2026-08-17T09:00:00.000Z',
      tables: [
        {
          tableIndex: 0,
          fileIndex: 0,
          sheetIndex: 0,
          slotId: '0',
          slotLabel: '报销单',
          tableId: 'reimburseClaims',
          sheetName: '报销单',
          fileName: '01-报销单-付款审核样例.xlsx',
          mappings: [],
          records: [
            {
              claimId: 'BX-2026-0612', person: '王莉', dept: '财务部', item: '差旅费报销（杭州出差 3 天）',
              amount: 3160, category: 'travel',
              invoiceNo: '243170000552；033881204417', invoiceDate: '2026-06-28；2026-06-30',
              sellerName: '某航空服务有限公司；某酒店管理有限公司', invoiceAmount: '2160；1000',
              paymentNo: 'PAY20260702088', paymentDate: '2026-07-02', payeeName: '王莉（备用金代付）', paymentAmount: 3160,
              note: '发票、支付与行程一致，各项费用在标准内。'
            },
            {
              claimId: 'BX-2026-0620', person: '赵倩', dept: '综合部', item: '会议费（季度经营分析会）',
              amount: 12000, category: 'meeting',
              invoiceNo: '33008871；33008872', invoiceDate: '2026-07-08；2026-07-08',
              sellerName: '某会展服务有限公司；某会展服务有限公司', invoiceAmount: '6000；6000',
              paymentNo: 'PAY20260709041', paymentDate: '2026-07-09', payeeName: '某会展服务有限公司', paymentAmount: 11200,
              note: '同销售方同日连号拆票，且发票合计与支付金额差 800 元。'
            }
          ]
        }
      ],
      reimburseHistory: []
    };
  }

  it('扁平行解析出报销单，多张发票按「；」拆分，支付要素构造正确', () => {
    const claims = parseReimburseClaims(flatDataset());
    expect(claims.length).toBe(2);

    const travel = claims.find(item => item.claimId === 'BX-2026-0612')!;
    expect(travel.person).toBe('王莉');
    expect(travel.dept).toBe('财务部');
    expect(travel.amount).toBe(3160);
    expect(travel.category).toBe('travel');
    expect(travel.invoices.length).toBe(2);
    expect(travel.invoices[0]).toEqual({ no: '243170000552', date: '2026-06-28', seller: '某航空服务有限公司', total: 2160 });
    expect(travel.invoices[1]).toEqual({ no: '033881204417', date: '2026-06-30', seller: '某酒店管理有限公司', total: 1000 });
    expect(travel.payment).toEqual({ no: 'PAY20260702088', date: '2026-07-02', payee: '王莉（备用金代付）', amount: 3160 });

    const meeting = claims.find(item => item.claimId === 'BX-2026-0620')!;
    expect(meeting.invoices.length).toBe(2);
  });

  it('扁平行解析结果可直接跑规则引擎（连号拆票 / 三单不一致仍命中）', () => {
    const claims = parseReimburseClaims(flatDataset());
    const meeting = claims.find(item => item.claimId === 'BX-2026-0620')!;
    const review = runReimburseRules(meeting);
    expect(review.matchOk).toBe(false); // 12000 ≠ 11200
    const serial = review.checks.find(item => item.ref.includes('R-02'));
    expect(serial?.level).toBe('fail'); // 33008871 / 33008872 连号
  });

  it('扁平行缺发票要素时 invoices 为空、payment 缺省，不抛错', () => {
    const dataset = flatDataset() as { tables: Array<{ records: Array<Record<string, unknown>> }> };
    dataset.tables[0].records = [{ claimId: 'BX-2026-0630', person: '测试员', dept: '测试部', item: '测试单', amount: 100, category: 'office' }];
    const claims = parseReimburseClaims(dataset);
    expect(claims.length).toBe(1);
    expect(claims[0].invoices).toEqual([]);
    expect(claims[0].payment).toEqual({ no: '', date: '', payee: '', amount: 0 });
  });
});

describe('证据影像回填（参考 review 页确认数据文件缓存）', () => {
  /** 构造带扁平行 + 文件缓存的确认快照。 */
  function datasetWithFiles(files: Array<Record<string, unknown>>): unknown {
    return {
      version: 3,
      target: 'reimburse',
      confirmedAt: '2026-08-17T09:00:00.000Z',
      files,
      tables: [
        {
          tableId: 'reimburseClaims',
          records: [
            {
              claimId: 'BX-2026-0615', person: '李强', dept: '运维部', item: '加班餐费', amount: 138.7, category: 'meal',
              invoiceNo: '253170000881；253170000882', invoiceDate: '2026-06-30；2026-06-30',
              sellerName: '肯德基（上海）有限公司；星巴克（上海）有限公司', invoiceAmount: '38.8；47.9',
              paymentNo: 'PAY20260703015', paymentDate: '2026-07-03', payeeName: '李强（个人垫付）', paymentAmount: 138.7
            }
          ]
        }
      ]
    };
  }

  it('文件缓存分类：按槽位名/文件名分为发票池与支付记录池，非影像文件跳过', () => {
    const pools = collectEvidencePools(datasetWithFiles([
      { fileName: '01-报销单-付款审核样例.xlsx', slotLabel: '发票' },
      { fileName: 'invoice-kfc.png', slotLabel: '发票', previewUrl: '' },
      { fileName: 'tims52.pdf', slotLabel: '发票', previewUrl: 'https://cdn.example.com/tims52.pdf' },
      { fileName: 'payment-01.jpg', slotLabel: '支付记录', previewUrl: '' },
      { fileName: '回单.pdf', slotLabel: '', previewUrl: 'javascript:alert(1)' }
    ]));
    // 示例文件名 → 本地静态路径；真实上传 → previewUrl；不安全 URL 被拦截
    expect(pools.invoices).toEqual(['/data/reimburse-samples/invoice-kfc.png', 'https://cdn.example.com/tims52.pdf']);
    expect(pools.payments).toEqual(['/data/reimburse-samples/payment-01.jpg']);
  });

  it('会话级 blob: 地址不进入证据池（持久化即死，消费必然 ERR_FILE_NOT_FOUND）', () => {
    const pools = collectEvidencePools(datasetWithFiles([
      { fileName: '本地占位.pdf', slotLabel: '发票', previewUrl: 'blob:http://127.0.0.1:5173/0d9e59f9-5a7b' },
      { fileName: '真实发票.pdf', slotLabel: '发票', previewUrl: 'https://cdn.example.com/a.pdf' }
    ]));
    expect(pools.invoices).toEqual(['https://cdn.example.com/a.pdf']);
  });

  it('扁平行缺 imageUrl 时回填真实上传地址；缓存耗尽后不再伪造示例影像', () => {
    const claims = backfillEvidenceImages(parseReimburseClaims(datasetWithFiles([
      { fileName: '真实发票.pdf', slotLabel: '发票', previewUrl: 'https://cdn.example.com/a.pdf' }
    ])), datasetWithFiles([
      { fileName: '真实发票.pdf', slotLabel: '发票', previewUrl: 'https://cdn.example.com/a.pdf' }
    ]));
    const claim = claims[0];
    // 第 1 张发票用确认数据缓存的真实地址；第 2 张无缓存 → 保持空值（不兑底示例发票）
    expect(claim.invoices[0].imageUrl).toBe('https://cdn.example.com/a.pdf');
    expect(claim.invoices[1].imageUrl).toBeUndefined();
    // 支付记录无缓存 → 保持空值（不兑底示例回单）
    expect(claim.payment.imageUrl).toBeUndefined();
  });

  it('已有 imageUrl 的嵌套形态不被覆盖', () => {
    const claims = backfillEvidenceImages(parseReimburseClaims(fixture), fixture);
    const claim = claims.find(item => item.claimId === 'BX-2026-1001')!;
    expect(claim.invoices[0].imageUrl).toBe('/data/reimburse-samples/taxi-001.jpg');
    expect(claim.payment.imageUrl).toBe('/data/reimburse-samples/payment-01.jpg');
  });
});

describe('parseReimburseHistory', () => {
  it('解析历史发票库（当前 fixture 无历史底库 → 空数组）', () => {
    const history = parseReimburseHistory(fixture);
    expect(history).toEqual([]);
  });

  it('历史库存在时按发票号码解析', () => {
    const history = parseReimburseHistory({ reimburseHistory: [{ claimId: 'BX-2026-0518', invoiceNo: '244190003315', amount: 30000 }] });
    expect(history).toEqual([{ claimId: 'BX-2026-0518', invoiceNo: '244190003315', amount: 30000 }]);
  });
});
