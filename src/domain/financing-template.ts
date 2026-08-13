import rawSchema from '../data/financing-template-schema.json';

export interface FinancingTemplateField {
  order: number;
  label: string;
  key: string;
  uiKey?: string;
  type: string;
  requirement?: string;
  visible?: boolean;
  backendOnly?: boolean;
  templateNote?: string;
  templateRemark?: string;
  [key: string]: unknown;
}

export interface FinancingTemplateTable {
  id: string;
  label: string;
  templateSheet?: string;
  acceptedSources?: string[];
  fields: FinancingTemplateField[];
  [key: string]: unknown;
}

export interface FinancingTemplateSchema {
  version: string;
  sourceFile: string;
  headerPolicy: Record<string, unknown>;
  tables: FinancingTemplateTable[];
}

export interface FinancingTemplateTag {
  label: string;
  key: string;
  uiKey?: string;
  type: string;
  requirement?: string;
  visible?: boolean;
  backendOnly?: boolean;
  metadataRef: string;
  note: string;
}

const schema = rawSchema as FinancingTemplateSchema;

export const financingTemplate = {
  ...schema,
  getTable(id: string): FinancingTemplateTable | null {
    return schema.tables.find(table => table.id === id) || null;
  },
  getDisplayFields(id: string): FinancingTemplateField[] {
    return this.getTable(id)?.fields.filter(field => field.visible && !field.backendOnly) || [];
  },
  getAllFields(id: string): FinancingTemplateField[] {
    return this.getTable(id)?.fields || [];
  },
  getTagGroups(): Array<{
    name: string;
    tableId: string;
    tags: FinancingTemplateTag[];
  }> {
    return schema.tables.map(table => ({
      name: table.templateSheet || table.label,
      tableId: table.id,
      tags: table.fields.map(field => ({
        label: field.label,
        key: field.key,
        uiKey: field.uiKey,
        type: field.type,
        requirement: field.requirement,
        visible: field.visible,
        backendOnly: field.backendOnly,
        metadataRef: `financing:${table.id}:${field.key}`,
        note: field.templateNote || ''
      }))
    }));
  }
};

export type FinancingTemplate = typeof financingTemplate;
