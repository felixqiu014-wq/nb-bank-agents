// utils/coerce 值清洗工具函数测试：覆盖各散落实现合并后的关键行为。
// 语义基准：financing-derivations（numberValue/dateKey/text，有既有测试）、
// agent-data（toNumber/dateKeyStrict）、各文件一致的 isRecord/asRecord。

import { describe, expect, it } from 'vitest';
import {
  asRecord,
  dateKey,
  dateKeyStrict,
  isRecord,
  numberValue,
  stringValue,
  text,
  toNumber
} from './coerce';

describe('text', () => {
  it('空值返回空串，普通值 trim', () => {
    expect(text(null)).toBe('');
    expect(text(undefined)).toBe('');
    expect(text('  abc  ')).toBe('abc');
    expect(text(0)).toBe('0');
  });

  it('支持 fallback 兜底（financing-derivations 语义）', () => {
    expect(text('  ', '--')).toBe('--');
    expect(text('ok', '--')).toBe('ok');
  });
});

describe('stringValue', () => {
  it('不 trim 的字符串化（metadata-registry 语义）', () => {
    expect(stringValue(null)).toBe('');
    expect(stringValue('  abc  ')).toBe('  abc  ');
    expect(stringValue(12)).toBe('12');
  });
});

describe('numberValue / toNumber', () => {
  it('解析数值文本（去千分位/币种符号/空格）', () => {
    expect(numberValue(12.5)).toBe(12.5);
    expect(numberValue('1,234.56')).toBe(1234.56);
    expect(numberValue('￥ 1,000')).toBe(1000);
    expect(numberValue('--')).toBe(0);
    expect(numberValue('abc')).toBe(0);
    expect(numberValue('3.5%')).toBe(3.5);
    expect(numberValue('')).toBe(0);
  });

  it('toNumber 与 numberValue 语义一致（agent-data 别名）', () => {
    expect(toNumber('1,234.56')).toBe(1234.56);
    expect(toNumber('￥ 1,000')).toBe(1000);
    expect(toNumber('--')).toBe(0);
    expect(toNumber(12.5)).toBe(12.5);
  });

  it('非有限数值回退到 fallback', () => {
    expect(numberValue(Number.NaN, -1)).toBe(-1);
    expect(numberValue(Number.POSITIVE_INFINITY, -1)).toBe(-1);
  });
});

describe('isRecord / asRecord', () => {
  it('仅普通对象为 true', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord('x')).toBe(false);
  });

  it('asRecord 非对象返回空对象（review-dataset-store 语义）', () => {
    expect(asRecord({ a: 1 })).toEqual({ a: 1 });
    expect(asRecord(null)).toEqual({});
    expect(asRecord([1])).toEqual({});
  });
});

describe('dateKey', () => {
  it('归一化多种日期格式为 yyyy-MM-dd（financing-derivations 语义）', () => {
    expect(dateKey('2026-08-15')).toBe('2026-08-15');
    expect(dateKey('2026/8/5')).toBe('2026-08-05');
    expect(dateKey('2026年8月15日')).toBe('2026-08-15');
    expect(dateKey('2026.08.01')).toBe('2026-08-01');
    expect(dateKey('')).toBe('');
  });

  it('支持 Date 实例与时间戳（agent-data 增强）', () => {
    expect(dateKey(new Date(2026, 7, 5))).toBe('2026-08-05');
  });

  it('解析失败返回原文前 10 位', () => {
    expect(dateKey('not-a-date-long')).toBe('not-a-date');
  });
});

describe('dateKeyStrict', () => {
  it('解析失败返回空串（agent-data 语义，供空串过滤）', () => {
    expect(dateKeyStrict('not-a-date')).toBe('');
    expect(dateKeyStrict('2026-08-15')).toBe('2026-08-15');
    expect(dateKeyStrict('')).toBe('');
  });
});
