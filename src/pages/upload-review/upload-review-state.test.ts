import { describe, expect, it } from 'vitest';
import {
  clampIndex,
  createUploadReviewRuntimeState,
  createUploadReviewStateController,
  normalizeDocumentMetadataState,
  normalizeDocumentRemarks,
  normalizeMappingDraft,
  normalizeReviewFiles,
  normalizeTextSelectionPayload,
  replaceArrayContents
} from './upload-review-state';

describe('upload-review-state', () => {
  it('创建带业务场景的初始状态，并限制索引范围', () => {
    const state = createUploadReviewRuntimeState('audit');

    expect(state.documentMetadata.target).toBe('audit');
    expect(state.reviewFiles).toEqual([]);
    expect(state.documentRemarksCollapsed).toBe(true);
    expect(clampIndex(-1, 3)).toBe(0);
    expect(clampIndex(10, 3)).toBe(2);
    expect(clampIndex(Number.NaN, 0)).toBe(0);
  });

  it('状态控制器统一收口索引、焦点和运行标记，并保留元数据更新时间', () => {
    const state = createUploadReviewRuntimeState('audit');
    state.documentMetadata.updatedAt = '2026-08-01T00:00:00Z';
    const controller = createUploadReviewStateController(state);

    expect(controller.setActiveReviewIndex(9, 2)).toBe(1);
    expect(controller.setActiveSheetIndex(9, 2)).toBe(1);
    expect(controller.setActiveColumnIndex(-2)).toBe(0);
    expect(controller.setActiveEvidenceFocus({ blockId: 42 })).toMatchObject({ blockId: '42' });
    expect(controller.setActiveTextSelection({ value: '甲公司' })?.value).toBe('甲公司');
    expect(controller.setAutoAlignRunning(1)).toBe(true);
    expect(controller.setDocumentMetadata({ fields: [] }, 'audit', ['doc-1']).updatedAt)
      .toBe('2026-08-01T00:00:00Z');
    expect(controller.state.activeReviewIndex).toBe(1);
  });

  it('归一化文件、Sheet 和表格块，丢弃没有文件名或非法表格的输入', () => {
    const files = normalizeReviewFiles([
      {
        name: '融资台账.xlsx',
        uploadId: 42,
        localSheets: [
          {
            sheetName: '贷款明细',
            block: {
              columns: ['银行', 100],
              rows: [['甲银行', 200]],
              ignored: true
            }
          },
          { sheetName: '损坏 Sheet', block: null }
        ]
      },
      { markdown: '没有文件名' },
      null
    ]);

    expect(files).toHaveLength(1);
    expect(files[0]?.fileName).toBe('融资台账.xlsx');
    expect(files[0]?.uploadId).toBe('42');
    expect(files[0]?.sheets).toHaveLength(1);
    expect(files[0]?.sheets[0]?.block.columns).toEqual(['银行', '100']);
    expect(files[0]?.sheets[0]?.block.rows).toEqual([['甲银行', '200']]);
    expect(files[0]?.sheets[0]?.block.text).toContain('甲银行');
  });

  it('localStorage 映射草稿只保留可用映射并归一化索引', () => {
    expect(normalizeMappingDraft({
      tableId: 10,
      sheetName: '贷款明细',
      savedAt: 'not-a-number',
      mappings: [
        { columnIndex: '2', key: 'loanAmount', label: '贷款金额' },
        { columnIndex: null, key: '', label: '自定义字段' },
        { columnIndex: 9, key: '', label: '' }
      ]
    })).toEqual({
      tableId: '10',
      sheetName: '贷款明细',
      savedAt: 0,
      mappings: [
        { columnIndex: 2, key: 'loanAmount', label: '贷款金额' },
        { columnIndex: 1, key: '', label: '自定义字段' }
      ]
    });
    expect(normalizeMappingDraft({ mappings: [] })).toBeNull();
    expect(normalizeMappingDraft('bad')).toBeNull();
  });

  it('元数据快照按字段、证据和业务状态重新计算统计值', () => {
    const metadata = normalizeDocumentMetadataState({
      target: 'audit',
      documentIds: ['doc-1', 'doc-1', 2],
      fields: [
        {
          key: 'borrower',
          value: '甲公司',
          evidence: { blockId: 'block-1', valid: true }
        },
        {
          fieldKey: 'amount',
          normalizedValue: '',
          status: 'needs_review',
          evidence: [{ blockId: 'block-2', valid: false }]
        }
      ],
      errors: [1, '需要人工复核']
    }, 'financing');

    expect(metadata.target).toBe('audit');
    expect(metadata.documentIds).toEqual(['doc-1', '2']);
    expect(metadata.filledFieldCount).toBe(1);
    expect(metadata.pendingFieldCount).toBe(1);
    expect(metadata.validFieldCount).toBe(1);
    expect(metadata.invalidFieldCount).toBe(1);
    expect(metadata.fields[0]?.key).toBe('borrower');
    expect(metadata.fields[0]?.evidence[0]?.valid).toBe(true);
    expect(metadata.errors).toEqual(['1', '需要人工复核']);
  });

  it('归一化批注和拖拽文本，拒绝没有正文的 payload', () => {
    const remarks = normalizeDocumentRemarks([{
      id: 100,
      value: '甲公司',
      note: '需要补充材料',
      reference: { documentId: 1, blockId: 'b-1' },
      createdAt: ''
    }]);
    expect(remarks[0]).toMatchObject({
      id: '100',
      value: '甲公司',
      note: '需要补充材料',
      reference: { documentId: '1', blockId: 'b-1' }
    });

    expect(normalizeTextSelectionPayload({
      value: '借款主体：甲公司',
      reference: { documentId: 'doc-1' }
    })).toMatchObject({
      schemaVersion: 'manual_text_selection_v1',
      value: '借款主体：甲公司',
      reference: { documentId: 'doc-1', source: 'manual_selection', selectedText: '借款主体：甲公司' }
    });
    expect(normalizeTextSelectionPayload({ value: '  ' })).toBeNull();
  });

  it('替换数组内容而不改变状态容器引用', () => {
    const target = ['old'];
    const reference = target;
    replaceArrayContents(target, ['new']);
    expect(target).toEqual(['new']);
    expect(target).toBe(reference);
  });
});
