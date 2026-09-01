import { describe, expect, it } from 'vitest';
import {
  buildFieldSuggestions,
  buildRowResults,
  buildSampleAuditData,
  CONTRACT_FIELDS,
  createAuditRecord,
  detailDataOf,
  finalizeAuditRecord,
  formatSubmitDate,
  loadAuditRecords,
  parseCSVLine,
  parseCsvContent,
  performFieldMatching,
  saveAuditRecords,
  summarizeRowResults,
  validateFile,
  validateFileName
} from './treasury-audit';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: key => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    clear: () => map.clear(),
    key: index => Array.from(map.keys())[index] ?? null,
    get length() { return map.size; }
  } as Storage;
}

describe('parseCSVLine', () => {
  it('解析普通逗号分隔行', () => {
    expect(parseCSVLine('a,b,c')).toEqual(['a', 'b', 'c']);
  });

  it('处理引号包裹与转义引号', () => {
    expect(parseCSVLine('"a,b","c""d",e')).toEqual(['a,b', 'c"d', 'e']);
  });
});

describe('validateFileName', () => {
  it('符合规范的文件名通过并解析出要素', () => {
    const result = validateFileName('001_中国核工业集团有限公司_合同_01_20240731.csv');
    expect(result.pass).toBe(true);
    expect(result.parsed).toEqual({
      corpCode: '001',
      corpName: '中国核工业集团有限公司',
      tableName: '合同',
      fileSeq: '01',
      dateStr: '20240731'
    });
  });

  it('命名不符合规范时不通过', () => {
    expect(validateFileName('合同数据.csv').pass).toBe(false);
    expect(validateFileName('001_集团_合同_01_2024-07-31.csv').pass).toBe(false);
  });

  it('日期超出有效范围时报错', () => {
    const result = validateFileName('001_集团_合同_01_20241301.csv');
    expect(result.pass).toBe(false);
    expect(result.errors).toContain('月份不在有效范围');
  });
});

describe('formatSubmitDate', () => {
  it('YYYYMMDD 转 YYYY-MM-DD', () => {
    expect(formatSubmitDate('20240731')).toBe('2024-07-31');
    expect(formatSubmitDate('--')).toBe('--');
  });
});

describe('validateFile', () => {
  const headers = CONTRACT_FIELDS.map(f => f.code);
  const validRow = [
    '91330100MA2XXXX001', '中国核工业集团有限公司', '91330100MA2XXXX001', '中国核工业集团有限公司',
    '杭州某某科技有限公司', '91330100MA2XXXX002', 'HT20240001', '软件开发服务采购合同',
    'N01', '企业管理软件开发', 'N02', '2024-01-15', '2024-01-20', '2025-01-19',
    'T00', '580000.00', '0.00', 'CNY', '2024-07-31'
  ];

  it('完全合规的数据得分为 100', () => {
    const result = validateFile('001_中国核工业集团有限公司_合同_01_20240731.csv', headers, [{ lineNo: 2, data: validRow }]);
    expect(result.failCount).toBe(0);
    expect(result.passRows).toBe(1);
    expect(result.score).toBe(100);
  });

  it('缺少必填字段记为不通过', () => {
    const row = [...validRow];
    row[5] = ''; // 对方单位税号
    const result = validateFile('001_中国核工业集团有限公司_合同_01_20240731.csv', headers, [{ lineNo: 2, data: row }]);
    expect(result.issues.some(i => i.type === 'fail' && i.field === '对方单位税号')).toBe(true);
    expect(result.failRows).toBe(1);
    expect(result.score).toBe(0);
  });

  it('签订日期不允许 9999-12-31', () => {
    const row = [...validRow];
    row[11] = '9999-12-31';
    const result = validateFile('001_中国核工业集团有限公司_合同_01_20240731.csv', headers, [{ lineNo: 2, data: row }]);
    expect(result.issues.some(i => i.type === 'fail' && i.msg.includes('9999-12-31'))).toBe(true);
  });

  it('结算类型无效代码记为不通过，合同类型无效记为警告', () => {
    const row = [...validRow];
    row[10] = 'N05';
    row[8] = 'N10';
    const result = validateFile('001_中国核工业集团有限公司_合同_01_20240731.csv', headers, [{ lineNo: 2, data: row }]);
    expect(result.issues.some(i => i.type === 'fail' && i.field === '结算类型')).toBe(true);
    expect(result.issues.some(i => i.type === 'warn' && i.field === '合同类型')).toBe(true);
  });

  it('币种小写或非标准代码记为不通过', () => {
    const row = [...validRow];
    row[17] = 'cny';
    const result = validateFile('001_中国核工业集团有限公司_合同_01_20240731.csv', headers, [{ lineNo: 2, data: row }]);
    expect(result.issues.some(i => i.type === 'fail' && i.msg.includes('币种应为大写'))).toBe(true);

    const row2 = [...validRow];
    row2[17] = 'XXX';
    const result2 = validateFile('001_中国核工业集团有限公司_合同_01_20240731.csv', headers, [{ lineNo: 2, data: row2 }]);
    expect(result2.issues.some(i => i.type === 'fail' && i.msg.includes('GB/T 12406'))).toBe(true);
  });

  it('金额含逗号等特殊字符记为不通过', () => {
    const row = [...validRow];
    row[15] = '1,580,000.00';
    const result = validateFile('001_中国核工业集团有限公司_合同_01_20240731.csv', headers, [{ lineNo: 2, data: row }]);
    expect(result.issues.some(i => i.type === 'fail' && i.field === '合同总金额')).toBe(true);
  });

  it('文件命名不规范产生文件级不通过问题', () => {
    const result = validateFile('合同.csv', headers, [{ lineNo: 2, data: validRow }]);
    expect(result.fileCheck.pass).toBe(false);
    expect(result.issues.some(i => i.line === 0 && i.type === 'fail')).toBe(true);
  });

  it('缺少标准字段表头时提示缺失', () => {
    const partialHeaders = headers.filter(h => h !== 'CURRENCTCODE');
    const row = validRow.slice(0, partialHeaders.length);
    const result = validateFile('001_中国核工业集团有限公司_合同_01_20240731.csv', partialHeaders, [{ lineNo: 2, data: row }]);
    expect(result.issues.some(i => i.msg.includes('缺少必填字段') && i.msg.includes('币种'))).toBe(true);
  });
});

describe('performFieldMatching', () => {
  it('标准表头全部匹配', () => {
    const result = performFieldMatching(CONTRACT_FIELDS.map(f => f.code));
    expect(result.allRequiredMatched).toBe(true);
    expect(result.matchedCount).toBe(CONTRACT_FIELDS.length);
    expect(result.unmatchedCount).toBe(0);
  });

  it('支持按字段中文名匹配', () => {
    const headers = CONTRACT_FIELDS.map(f => (f.code === 'COMCODE' ? f.name : f.code));
    const result = performFieldMatching(headers);
    expect(result.allRequiredMatched).toBe(true);
    expect(result.results[0].matchType).toBe('name');
  });

  it('缺少必填字段时不可提交', () => {
    const headers = CONTRACT_FIELDS.filter(f => f.code !== 'CONTRACT_CODE').map(f => f.code);
    const result = performFieldMatching(headers);
    expect(result.allRequiredMatched).toBe(false);
    expect(result.unmatchedRequired.map(r => r.field.code)).toEqual(['CONTRACT_CODE']);
  });
});

describe('示例数据与审核结论', () => {
  it('示例数据校验后存在通过与未通过行', () => {
    const sample = buildSampleAuditData();
    expect(sample.totalRows).toBe(10);
    expect(sample.validation.passRows).toBeGreaterThan(0);
    expect(sample.validation.failRows).toBeGreaterThan(0);
    expect(sample.validation.score).toBeGreaterThan(0);
    expect(sample.validation.score).toBeLessThan(100);
  });

  it('逐行结论与校验结果一致，未通过行带整改建议', () => {
    const sample = buildSampleAuditData();
    const results = buildRowResults(sample);
    expect(results).toHaveLength(sample.totalRows);
    const failCount = results.filter(r => r.hasFail).length;
    expect(failCount).toBe(sample.validation.failRows);
    results.forEach(r => {
      if (r.hasFail) {
        expect(r.reasons).toBeTruthy();
        expect(r.sug).not.toBe('数据符合规范要求');
      } else {
        expect(r.sug).toBe('数据符合规范要求');
      }
    });
    const summary = summarizeRowResults(results);
    expect(summary.passRows).toBe(sample.validation.passRows);
    expect(summary.failRows).toBe(sample.validation.failRows);
  });

  it('整改建议按字段汇总', () => {
    const sample = buildSampleAuditData();
    const suggestions = buildFieldSuggestions(sample.validation);
    expect(suggestions.length).toBeGreaterThan(0);
    suggestions.forEach(s => {
      expect(s.count).toBeGreaterThan(0);
      expect(s.suggestion).toBeTruthy();
    });
  });
});

describe('审核记录', () => {
  it('创建记录初始为审核中，完成后按明细汇总得分', () => {
    const sample = buildSampleAuditData();
    const record = createAuditRecord(sample, '李四');
    expect(record.status).toBe('审核中');
    expect(record.score).toBeNull();
    expect(record.corpName).toBe('中国核工业集团有限公司');
    expect(record.submitDate).toBe('2024-07-31');

    const done = finalizeAuditRecord(record);
    expect(done.status).toBe('已完成');
    expect(done.passRows).toBe(sample.validation.passRows);
    expect(done.failRows).toBe(sample.validation.failRows);
    expect(done.score).toBe(sample.validation.score);
  });

  it('本地新增记录持久化并与内置记录合并', () => {
    const storage = createMemoryStorage();
    const sample = buildSampleAuditData();
    const record = createAuditRecord(sample, '李四');
    saveAuditRecords([record], storage);

    const loaded = loadAuditRecords(storage);
    expect(loaded[0].id).toBe(record.id);
    expect(loaded.length).toBeGreaterThan(1);
    expect(loaded.some(r => r.id === 'h1')).toBe(true);
  });

  it('历史 mock 记录回退到示例明细', () => {
    const storage = createMemoryStorage();
    const loaded = loadAuditRecords(storage);
    const h1 = loaded.find(r => r.id === 'h1')!;
    const detail = detailDataOf(h1);
    expect(detail.headers).toEqual(CONTRACT_FIELDS.map(f => f.code));
    expect(detail.rows.length).toBe(10);
    expect(detail.results.length).toBe(10);
  });
});

describe('parseCsvContent', () => {
  it('解析表头与数据行并标注行号', () => {
    const { headers, rows } = parseCsvContent('a,b\n1,2\n3,4\n');
    expect(headers).toEqual(['a', 'b']);
    expect(rows).toEqual([
      { lineNo: 2, data: ['1', '2'] },
      { lineNo: 3, data: ['3', '4'] }
    ]);
  });
});
