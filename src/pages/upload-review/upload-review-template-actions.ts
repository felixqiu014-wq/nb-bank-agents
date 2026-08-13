// 上传审阅页模板动作：保存、导出、应用、导入字段映射模板。

export interface UploadReviewTemplate {
  name: string;
  columnMappings: unknown[];
  [key: string]: unknown;
}

interface TemplateDeps {
  buildTemplateFromActiveTable: () => UploadReviewTemplate;
  storeTemplate: (template: UploadReviewTemplate) => unknown;
  downloadJson: (value: unknown, filename: string) => unknown;
  templateMessage: HTMLElement;
  loadTemplates: () => UploadReviewTemplate[];
  templateSelect: HTMLSelectElement;
  applyTemplate: (template: UploadReviewTemplate) => unknown;
  templateFileInput: HTMLInputElement;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || '未知错误');
}

function isTemplate(value: unknown): value is UploadReviewTemplate {
  return typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && typeof (value as Record<string, unknown>).name === 'string'
    && Array.isArray((value as Record<string, unknown>).columnMappings);
}

export function createUploadReviewTemplateActions(deps: TemplateDeps) {
  if (!deps) throw new Error('缺少上传审阅模板依赖对象');

  function saveTemplateAction(): void {
    try {
      const template = deps.buildTemplateFromActiveTable();
      deps.storeTemplate(template);
      deps.downloadJson(template, template.name);
      deps.templateMessage.textContent = `已保存模板：${template.name}`;
    } catch (error) {
      deps.templateMessage.textContent = errorMessage(error);
    }
  }

  function exportTemplateAction(): void {
    const templates = deps.loadTemplates();
    const selected = templates[Number(deps.templateSelect.value)];
    if (!selected) {
      deps.templateMessage.textContent = '暂无可导出的模板';
      return;
    }
    deps.downloadJson(selected, selected.name);
    deps.templateMessage.textContent = `已导出模板：${selected.name}`;
  }

  function applyTemplateAction(): void {
    const templates = deps.loadTemplates();
    const selected = templates[Number(deps.templateSelect.value)];
    if (!selected) {
      deps.templateMessage.textContent = '请选择模板';
      return;
    }
    try {
      deps.applyTemplate(selected);
    } catch (error) {
      deps.templateMessage.textContent = errorMessage(error);
    }
  }

  function openImportTemplateDialog(): void {
    deps.templateFileInput.click();
  }

  async function importTemplateFileAction(): Promise<void> {
    const file = deps.templateFileInput.files?.[0];
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isTemplate(parsed)) throw new Error('模板格式不正确');
      deps.storeTemplate(parsed);
      deps.templateMessage.textContent = `已导入模板：${parsed.name}`;
    } catch (error) {
      deps.templateMessage.textContent = `导入失败：${errorMessage(error)}`;
    }
    deps.templateFileInput.value = '';
  }

  return {
    saveTemplateAction,
    exportTemplateAction,
    applyTemplateAction,
    openImportTemplateDialog,
    importTemplateFileAction
  };
}
