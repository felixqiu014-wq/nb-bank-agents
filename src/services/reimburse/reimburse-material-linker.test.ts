import { describe, expect, it } from 'vitest';
import {
  buildReimburseMaterialManifest,
  unlinkedReimburseMaterials
} from './reimburse-material-linker';

describe('报销材料确定性关联', () => {
  it('保留文件、图片和 Excel 行来源；没有 claimId 不做猜测', () => {
    const materials = buildReimburseMaterialManifest(
      [
        {
          fileName: '发票.pdf', uploadId: 'invoice-1', slotLabel: '发票',
          document: { documentId: 'doc-invoice', imageMarkers: [] }
        },
        {
          fileName: '申请单.xlsx', uploadId: 'application-1', slotLabel: '补充说明',
          sheets: [{ sheetName: '报销单', block: { rows: [['EXP-001', '48']] } }]
        },
        {
          fileName: '支付回单.png', uploadId: 'payment-1', slotLabel: '支付记录',
          claimId: 'EXP-001',
          document: {
            documentId: 'doc-payment',
            imageMarkers: [{ imageId: 'img-1', url: 'https://example.test/payment.png', sectionId: '' }]
          }
        }
      ],
      [{ fileIndex: 1, sheetIndex: 0, records: [{ claimId: 'EXP-001', amount: '48' }] }]
    );

    expect(materials).toHaveLength(3);
    expect(materials.find(item => item.source === 'sheet-row')).toMatchObject({
      claimId: 'EXP-001', linkStatus: 'linked', kind: 'application', rowIndex: 0
    });
    expect(materials.find(item => item.source === 'image')).toMatchObject({
      claimId: 'EXP-001', linkStatus: 'linked', kind: 'payment', imageId: 'img-1'
    });
    expect(materials.find(item => item.fileName === '发票.pdf')).toMatchObject({
      claimId: '', linkStatus: 'unlinked', kind: 'invoice'
    });
    expect(unlinkedReimburseMaterials(materials).map(item => item.fileName)).toEqual(['发票.pdf']);
  });

  it('会话级 blob: 预览地址被净化为空，不进入材料清单预览', () => {
    const materials = buildReimburseMaterialManifest([
      {
        fileName: '本地占位.pdf', uploadId: 'fp-1', slotLabel: '发票',
        previewUrl: 'blob:http://127.0.0.1:5173/0d9e59f9-5a7b',
        document: { documentId: 'doc-1', imageMarkers: [] }
      },
      {
        fileName: '远程发票.pdf', uploadId: 'fp-2', slotLabel: '发票',
        previewUrl: 'https://cdn.example.com/invoice.pdf',
        document: { documentId: 'doc-2', imageMarkers: [] }
      }
    ]);

    const local = materials.find(item => item.fileName === '本地占位.pdf');
    const remote = materials.find(item => item.fileName === '远程发票.pdf');
    expect(local?.previewUrl).toBe('');
    expect(remote?.previewUrl).toBe('https://cdn.example.com/invoice.pdf');
  });

  it('不使用金额、人员或商户名进行模糊关联', () => {
    const materials = buildReimburseMaterialManifest([
      { fileName: '支付记录.png', slotLabel: '支付记录', person: '张三', amount: '48', merchant: '某商户' },
      { fileName: '发票.pdf', slotLabel: '发票', person: '张三', amount: '48', merchant: '某商户' }
    ]);

    expect(materials).toHaveLength(2);
    expect(unlinkedReimburseMaterials(materials)).toHaveLength(2);
  });
});
