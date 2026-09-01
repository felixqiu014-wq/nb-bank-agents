// 上传审阅页标签入口动作：标签搜索与标签分组快捷提交。

interface TagGroup {
  name: string;
  tags?: unknown[];
  [key: string]: unknown;
}

interface TagDropData {
  key?: string;
  label?: string;
  sourceGroup?: string;
  [key: string]: unknown;
}

interface TagDeps {
  tagInput: HTMLInputElement;
  setTagSearchKeyword: (value: string) => void;
  renderFieldTags: () => unknown;
  addFieldTagGroup: () => unknown;
  applyTagToColumn: (columnIndex: number, key: string, label: string) => unknown;
  getActiveColumnIndex: () => number;
  getStoredActiveTagGroupName: () => string;
  setActiveTagGroupName: (value: string) => unknown;
  moveTagToGroup: (data: TagDropData, groupName: string) => unknown;
  loadFieldTagGroups: () => TagGroup[];
  saveFieldTagGroups: (groups: TagGroup[]) => unknown;
  DEFAULT_FIELD_TAG_GROUPS: TagGroup[];
  addFieldTagToGroup: (groupName: string) => unknown;
}

function readDropData(event: DragEvent): TagDropData {
  try {
    const value: unknown = JSON.parse(event.dataTransfer?.getData('application/json') || '{}');
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as TagDropData
      : {};
  } catch {
    return { key: event.dataTransfer?.getData('text/plain') || '' };
  }
}

function hasTagTransfer(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types || [])
    .some(type => ['application/json', 'text/plain'].includes(type));
}

export function createUploadReviewTagActions(deps: TagDeps) {
  if (!deps) throw new Error('缺少上传审阅标签依赖对象');

  function handleTagSearchInput(): void {
    deps.setTagSearchKeyword(deps.tagInput.value.trim());
    deps.renderFieldTags();
  }

  function handleTagGroupInputKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      deps.addFieldTagGroup();
    }
  }

  function bindFieldTagEvents(scope: ParentNode = document): void {
    scope.querySelectorAll<HTMLElement>('.field-tag').forEach(button => {
      button.addEventListener('dragstart', event => {
        const data = {
          key: button.dataset.key || '',
          label: button.dataset.label || button.textContent?.trim() || '',
          sourceGroup: button.dataset.group || ''
        };
        event.dataTransfer?.setData('application/json', JSON.stringify(data));
        event.dataTransfer?.setData('text/plain', data.key);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copyMove';
      });
      button.addEventListener('click', () => {
        // 外置标签只用于提示 AI 映射结果，不允许写入字段映射或进入计算链路。
        if (button.dataset.external === 'true') return;
        deps.applyTagToColumn(
          deps.getActiveColumnIndex(),
          button.dataset.key || '',
          button.dataset.label || button.textContent?.trim() || ''
        );
      });
    });
  }

  function bindTagGroupEvents(scope: ParentNode): void {
    scope.querySelectorAll<HTMLElement>('.tag-group-btn').forEach(button => {
      button.addEventListener('click', () => {
        const groupName = button.dataset.group || '';
        const current = deps.getStoredActiveTagGroupName();
        deps.setActiveTagGroupName(current === groupName ? '' : groupName);
        deps.setTagSearchKeyword('');
        deps.tagInput.value = '';
        deps.renderFieldTags();
      });
      button.addEventListener('dragover', event => {
        if (!hasTagTransfer(event)) return;
        event.preventDefault();
        button.classList.add('drop-ready');
      });
      button.addEventListener('dragleave', () => button.classList.remove('drop-ready'));
      button.addEventListener('drop', event => {
        event.preventDefault();
        button.classList.remove('drop-ready');
        deps.moveTagToGroup(readDropData(event), button.dataset.group || '');
      });
    });

    scope.querySelectorAll<HTMLElement>('.tag-group-remove').forEach(button => {
      button.addEventListener('click', event => {
        event.stopPropagation();
        const groupName = button.dataset.removeGroup || '';
        const groups = deps.loadFieldTagGroups().filter(group => group.name !== groupName);
        deps.saveFieldTagGroups(
          groups.length ? groups : structuredClone(deps.DEFAULT_FIELD_TAG_GROUPS)
        );
        if (deps.getStoredActiveTagGroupName() === groupName) deps.setActiveTagGroupName('');
        deps.renderFieldTags();
      });
    });

    scope.querySelectorAll<HTMLElement>('.tag-inline-add').forEach(button => {
      button.addEventListener('click', () => (
        deps.addFieldTagToGroup(button.dataset.addTagGroup || '')
      ));
    });

    bindFieldTagEvents(scope);
  }

  return {
    handleTagSearchInput,
    handleTagGroupInputKeydown,
    bindFieldTagEvents,
    bindTagGroupEvents,
    addFieldTagGroup: deps.addFieldTagGroup
  };
}
