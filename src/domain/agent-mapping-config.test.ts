import { beforeEach, describe, expect, it } from 'vitest';
import {
  deleteMappingTemplate,
  isSystemMappingTemplate,
  mappingTemplateStats,
  mappingTemplatesForAgent,
  refreshMappingTemplateCoverage,
  resetMappingTemplate,
  saveMappingTemplate
} from './agent-mapping-config';

describe('agent mapping coverage', () => {
  beforeEach(() => localStorage.clear());

  it('separates required and optional fields in the standard template', () => {
    const template = mappingTemplatesForAgent('financing').find(item => item.id === 'financing-standard');
    expect(template).toBeDefined();

    const stats = mappingTemplateStats(template!);
    expect(stats.requiredFields).toBeGreaterThan(0);
    expect(stats.optionalFields).toBeGreaterThan(0);
    expect(stats.requiredMappedFields).toBe(stats.requiredFields);
    expect(stats.optionalMappedFields).toBe(stats.optionalFields);
    expect(stats.canRun).toBe(true);
  });

  it('blocks runtime when a required field is missing but keeps optional gaps non-blocking', () => {
    const template = mappingTemplatesForAgent('financing').find(item => item.id === 'financing-ledger');
    expect(template).toBeDefined();

    const requiredField = template!.tables.flatMap(table => table.fields).find(field => field.requirement === 'required');
    const optionalField = template!.tables.flatMap(table => table.fields).find(field => field.requirement === 'optional');
    expect(requiredField).toBeDefined();
    expect(optionalField).toBeDefined();

    requiredField!.mapped = false;
    optionalField!.mapped = false;
    const stats = refreshMappingTemplateCoverage(template!);

    expect(stats.missingRequiredFields).toBeGreaterThan(0);
    expect(stats.missingOptionalFields).toBeGreaterThan(0);
    expect(stats.canRun).toBe(false);
    expect(stats.requiredCoverage).toBeLessThan(100);
    expect(stats.optionalCoverage).toBeLessThan(100);
  });

  it('persists custom templates and removes them without changing system templates', () => {
    const base = mappingTemplatesForAgent('financing').find(item => item.id === 'financing-standard');
    expect(base).toBeDefined();
    const custom = {
      ...base!,
      id: 'custom-financing-bank-a',
      name: '银行 A 融资台账',
      tables: base!.tables.map(table => ({ ...table, fields: table.fields.map(field => ({ ...field })) }))
    };

    saveMappingTemplate('financing', custom);

    expect(mappingTemplatesForAgent('financing').some(item => item.id === custom.id && item.name === custom.name)).toBe(true);
    expect(isSystemMappingTemplate('financing', custom.id)).toBe(false);

    deleteMappingTemplate('financing', custom.id);

    expect(mappingTemplatesForAgent('financing').some(item => item.id === custom.id)).toBe(false);
    expect(mappingTemplatesForAgent('financing').find(item => item.id === base!.id)?.name).toBe(base!.name);
  });

  it('supports editing a system template as an override and restoring its baseline', () => {
    const base = mappingTemplatesForAgent('financing').find(item => item.id === 'financing-standard');
    expect(base).toBeDefined();

    saveMappingTemplate('financing', { ...base!, name: '融资管理标准模板（已调整）' });
    expect(mappingTemplatesForAgent('financing').find(item => item.id === base!.id)?.name).toBe('融资管理标准模板（已调整）');

    resetMappingTemplate('financing', base!.id);

    expect(mappingTemplatesForAgent('financing').find(item => item.id === base!.id)?.name).toBe(base!.name);
  });
});
