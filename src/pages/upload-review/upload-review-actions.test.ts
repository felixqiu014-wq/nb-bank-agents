import { describe, expect, it, vi } from 'vitest';
import { createDocumentModel } from './upload-review-document-model';
import {
  createUploadReviewDocumentMetadataActions
} from './upload-review-document-metadata-actions';
import {
  createUploadReviewAnnotationActions
} from './upload-review-annotation-actions';
import type { MetadataExtractionResult } from '../../types/upload-review';

function emptyExtraction(): MetadataExtractionResult {
  return {
    schemaVersion: 'document_metadata_v1',
    fields: [],
    errors: [],
    filledFieldCount: 0,
    pendingFieldCount: 0,
    validFieldCount: 0,
    invalidFieldCount: 0
  };
}

describe('上传审阅 TS 动作边界', () => {
  it('元数据动作按 Section 顺序定位证据并生成统一字段', () => {
    const document = createDocumentModel({
      documentId: 'doc-action-1',
      fileName: '申请材料.md',
      rawMarkdown: '# 基本信息\n借款主体：甲公司。'
    });
    const block = document.blocks.find(item => item.type === 'paragraph');
    const actions = createUploadReviewDocumentMetadataActions({
      getReviewFiles: () => [{ fileName: document.fileName, document }],
      getReviewTarget: () => 'audit',
      getDocumentTableId: () => 'openAccount',
      getMetadataFields: () => [{ key: 'borrower', label: '借款主体' }],
      getMetadataTagGroups: () => [],
      matchMetadataField: () => ({ key: 'borrower', label: '借款主体' }),
      getDocumentMetadataResults: emptyExtraction,
      setDocumentMetadataResults: value => value as MetadataExtractionResult
    });

    const result = actions.normalizeDocumentResult(document, {
      templateType: 'document_metadata_collection',
      schemaVersion: '1.0',
      documentId: document.documentId,
      results: [{
        sectionId: block?.sectionId || '',
        annotations: [{
          tag: '借款主体',
          values: ['甲公司'],
          confidence: 0.96,
          reason: '',
          requiresReview: false,
          evidence: { quote: '借款主体：甲公司' }
        }]
      }]
    });

    expect(result[0]).toMatchObject({
      key: 'borrower',
      normalizedValue: '甲公司',
      status: 'auto'
    });
    expect(result[0]?.evidence[0]).toMatchObject({
      documentId: document.documentId,
      blockId: block?.blockId,
      quote: '借款主体：甲公司'
    });
  });

  it('元数据动作禁止强行添加 evidence：Workflow 未返回 quote 时不按 value 反查正文伪造来源', () => {
    const document = createDocumentModel({
      documentId: 'doc-no-evidence',
      fileName: '申请材料.md',
      rawMarkdown: '# 基本信息\n借款主体：甲公司。'
    });
    const block = document.blocks.find(item => item.type === 'paragraph');
    const actions = createUploadReviewDocumentMetadataActions({
      getReviewFiles: () => [{ fileName: document.fileName, document }],
      getReviewTarget: () => 'audit',
      getDocumentTableId: () => 'openAccount',
      getMetadataFields: () => [{ key: 'borrower', label: '借款主体' }],
      getMetadataTagGroups: () => [],
      matchMetadataField: () => ({ key: 'borrower', label: '借款主体' }),
      getDocumentMetadataResults: emptyExtraction,
      setDocumentMetadataResults: value => value as MetadataExtractionResult
    });

    // 场景一：Workflow 完全未返回 evidence —— 不得按 values 反查正文强行生成来源。
    const noEvidence = actions.normalizeDocumentResult(document, {
      templateType: 'document_metadata_collection',
      schemaVersion: '1.0',
      documentId: document.documentId,
      results: [{
        sectionId: block?.sectionId || '',
        annotations: [{
          tag: '借款主体',
          values: ['甲公司'],
          confidence: 0.9,
          reason: '',
          requiresReview: false,
          evidence: null
        }]
      }]
    });
    expect(noEvidence[0]?.normalizedValue).toBe('甲公司');
    expect(noEvidence[0]?.evidence).toEqual([]);

    // 场景二：Workflow 返回的 quote 不在 Section 正文中 —— 同样不反查、不伪造来源。
    const unmatchedQuote = actions.normalizeDocumentResult(document, {
      templateType: 'document_metadata_collection',
      schemaVersion: '1.0',
      documentId: document.documentId,
      results: [{
        sectionId: block?.sectionId || '',
        annotations: [{
          tag: '借款主体',
          values: ['甲公司'],
          confidence: null,
          reason: '',
          requiresReview: false,
          evidence: { quote: '正文中不存在的引用片段' }
        }]
      }]
    });
    expect(unmatchedQuote[0]?.evidence).toEqual([]);

    // 场景三：Workflow 返回可定位 quote —— 正常生成 evidence（回归既有精确定位路径）。
    const matchedQuote = actions.normalizeDocumentResult(document, {
      templateType: 'document_metadata_collection',
      schemaVersion: '1.0',
      documentId: document.documentId,
      results: [{
        sectionId: block?.sectionId || '',
        annotations: [{
          tag: '借款主体',
          values: ['甲公司'],
          confidence: null,
          reason: '',
          requiresReview: false,
          evidence: { quote: '借款主体：甲公司' }
        }]
      }]
    });
    expect(matchedQuote[0]?.evidence[0]).toMatchObject({
      documentId: document.documentId,
      blockId: block?.blockId,
      quote: '借款主体：甲公司'
    });
  });

  it('字段标注动作只接受结构化 Schema，并能提取列和待确认字段', () => {
    const input = document.createElement('input');
    input.className = 'key-input ai-empty';
    input.value = '';
    const keyRow = document.createElement('tr');
    keyRow.className = 'key-row';
    keyRow.appendChild(document.createElement('td')).appendChild(input);
    const headRow = document.createElement('tr');
    headRow.className = 'original-head';
    const head = document.createElement('th');
    head.textContent = '贷款银行';
    headRow.appendChild(head);
    const valueRow = document.createElement('tr');
    const value = document.createElement('td');
    value.textContent = '宁波银行';
    valueRow.appendChild(value);
    const table = document.createElement('table');
    table.append(keyRow, headRow, valueRow);
    document.body.appendChild(table);

    const actions = createUploadReviewAnnotationActions({
      getActiveTable: () => table,
      getActiveSheetInfo: () => ({ file: { fileName: '台账.xlsx' }, sheet: { sheetName: 'Sheet1' } }),
      getMappingInputKey: current => current?.dataset.key || current?.value || '',
      currentBusinessTableId: () => 'unknown-table',
      getReviewTarget: () => 'unknown',
      setMappingInput: (current, key, label) => {
        current.dataset.key = key;
        current.dataset.label = label;
        current.value = label;
      },
      getTagLabelByKey: key => key,
      markActiveColumn: () => {},
      setLowConfidenceBadge: () => {},
      loadFieldTagGroups: () => []
    });

    const payload = actions.buildCurrentFieldPayload();
    expect(payload.columns).toEqual([{
      columnIndex: 0,
      tag: '',
      name: '贷款银行',
      value: ['宁波银行']
    }]);
    expect(actions.findSchemaFromEvent({
      result: {
        templateType: 'field_mapping_collection',
        columns: [{ columnIndex: 0, tag: '贷款银行', confidence: 0.4 }],
        reviewFields: [{ columnIndex: 0, reason: '请确认' }]
      }
    })).toMatchObject({ templateType: 'field_mapping_collection' });
    expect(actions.looksLikeSchemaDelta('{"templateType":"field_mapping_collection"}')).toBe(true);

    table.remove();
  });

  it('人工应用有效标签清除待确认状态；无效/占位 key 不清除（fail-closed）', () => {
    const input = document.createElement('input');
    input.className = 'key-input ai-review';
    input.value = '利率';
    input.title = '低置信';
    const keyRow = document.createElement('tr');
    keyRow.className = 'key-row';
    keyRow.appendChild(document.createElement('td')).appendChild(input);
    const table = document.createElement('table');
    table.append(keyRow);
    document.body.appendChild(table);
    const setLowConfidenceBadge = vi.fn();

    const actions = createUploadReviewAnnotationActions({
      getActiveTable: () => table,
      getActiveSheetInfo: () => ({ file: { fileName: '台账.xlsx' }, sheet: { sheetName: 'Sheet1' } }),
      getMappingInputKey: current => current?.dataset.key || current?.value || '',
      currentBusinessTableId: () => 'unknown-table',
      getReviewTarget: () => 'unknown',
      setMappingInput: (current, key, label) => {
        current.dataset.key = key;
        current.dataset.label = label;
        current.value = label;
      },
      getTagLabelByKey: key => key,
      markActiveColumn: () => {},
      setLowConfidenceBadge,
      loadFieldTagGroups: () => []
    });

    // 有效 key：清除 ai-review/占位 title/低置信徽标，并写回映射
    expect(actions.applyFieldTagByHuman(input, 'interestRate', '利率')).toBe(true);
    expect(input.classList.contains('ai-review')).toBe(false);
    expect(input.classList.contains('ai-empty')).toBe(false);
    expect(input.title).toBe('');
    expect(input.dataset.key).toBe('interestRate');
    expect(input.value).toBe('利率');
    expect(setLowConfidenceBadge).toHaveBeenLastCalledWith(input, false);

    // 无效/占位 key：fail-closed，不清除待确认状态
    input.classList.add('ai-review');
    expect(actions.applyFieldTagByHuman(input, '')).toBe(false);
    expect(actions.applyFieldTagByHuman(input, '__ignore__')).toBe(false);
    expect(actions.applyFieldTagByHuman(input, 'field_2')).toBe(false);
    expect(actions.applyFieldTagByHuman(null, 'borrower')).toBe(false);
    expect(input.classList.contains('ai-review')).toBe(true);

    // 编辑清除绑定：手动输入有效内容后清除该字段待确认状态
    const unbind = actions.bindFieldManualEditClear(table);
    input.value = '年化利率';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input.classList.contains('ai-review')).toBe(false);
    expect(setLowConfidenceBadge).toHaveBeenLastCalledWith(input, false);
    unbind();
    input.classList.add('ai-review');
    input.value = '再次编辑';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input.classList.contains('ai-review')).toBe(true);

    table.remove();
  });
});
