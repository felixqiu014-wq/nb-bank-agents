// 融资命令面板 composable：管理 / 事件清单、参数补充和多动作提交。

import { computed, reactive, ref, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import { addCredit, updateLoanBalance, updateLprRate } from '../../services/financing/financing-use-cases';
import type { FinancingStore } from '../../types/financing';

interface CommandRuntime {
  input: HTMLInputElement | null;
  form: HTMLFormElement | null;
  appendMessage: (text: string, type?: 'bot' | 'user') => HTMLDivElement;
}

interface FinancingCommand {
  id: string;
  label: string;
  prompt: string;
  hint: string;
  action: string[];
  needNumber: boolean;
  context: () => Record<string, unknown>;
  run: (query: string, value: number | null) => string;
}

interface FinancingCommandPanelOptions {
  store: FinancingStore;
  runtime: ShallowRef<CommandRuntime | null>;
  generateReport: () => void;
}

export interface FinancingCommandPanelController {
  commandPanel: { visible: boolean; keyword: string };
  selectedActions: { value: FinancingCommand[] };
  keyboardIndex: Ref<number>;
  filteredCommands: ComputedRef<FinancingCommand[]>;
  isActionSelected: (command: FinancingCommand) => boolean;
  toggleAction: (command: FinancingCommand) => void;
  removeAction: (id: string) => void;
  closeCommandPanel: () => void;
  clearAllActions: () => void;
  bindCommandPanel: () => void;
  unbindCommandPanel: () => void;
}

export function useFinancingCommandPanel({
  store,
  runtime,
  generateReport
}: FinancingCommandPanelOptions): FinancingCommandPanelController {
  const commands: FinancingCommand[] = [
    {
      id: 'ledger.balance',
      label: '修改贷款余额',
      prompt: '/修改余额',
      hint: '补数字回车',
      action: ['update', 'ledger.balance'],
      needNumber: true,
      context: () => ({
        ledger: 'loans',
        rows: store.getLedger('loans', 'all').rows.slice(0, 5)
      }),
      run(_query, value) {
        const rows = store.getLedger('loans', 'all').rows;
        if (!rows.length || !rows[0].__id) return '当前没有贷款记录可修改';
        const result = updateLoanBalance(store, rows[0].__id, value);
        return result.ok ? `${result.message}，KPI 与图表已同步刷新` : result.message;
      }
    },
    {
      id: 'lpr.update',
      label: '更新 1 年期 LPR',
      prompt: '/更新LPR',
      hint: '补利率数字回车',
      action: ['update', 'lpr.y1'],
      needNumber: true,
      context: () => ({ lpr: store.getLpr() }),
      run(_query, value) {
        const result = updateLprRate(store, 'y1', value);
        return result.ok ? `${result.message}，利率测算已同步刷新` : result.message;
      }
    },
    {
      id: 'lpr.check',
      label: '查询 LPR',
      prompt: '/查LPR',
      hint: '直接回车',
      action: ['check', 'lpr'],
      needNumber: false,
      context: () => ({ lpr: store.getLpr() }),
      run() {
        const lpr = store.getLpr();
        const current = lpr.current;
        const history = (lpr.history || []).slice(0, 3).map(row => row.join(' · ')).join('\n');
        return `当前 LPR：${current.date} 起，1 年期 ${current.y1}，5 年期以上 ${current.y5}。\n近期历史：\n${history || '暂无历史'}`;
      }
    },
    {
      id: 'credit.add',
      label: '新增授信额度',
      prompt: '/新增授信',
      hint: '补额度数字回车',
      action: ['update', 'credit.add'],
      needNumber: true,
      context: () => ({ credit: store.getCreditSummary() }),
      run(_query, value) {
        const result = addCredit(store, value);
        return result.ok ? `${result.message}，授信摘要与敞口图已同步刷新` : result.message;
      }
    },
    {
      id: 'report.generate',
      label: '生成融资分析报告',
      prompt: '/生成报告',
      hint: '直接回车',
      action: ['local', 'report.generate'],
      needNumber: false,
      context: () => ({ kpis: store.getKpis(), credit: store.getCreditSummary() }),
      run() {
        generateReport();
        return '融资分析报告已生成（流式展示中）';
      }
    }
  ];

  const commandPanel = reactive({ visible: false, keyword: '' });
  const selectedActions = ref<FinancingCommand[]>([]);
  /* 键盘导航高亮下标：-1 表示未进入键盘选择态 */
  const keyboardIndex = ref(-1);
  let actionChipWrap: HTMLSpanElement | null = null;
  let commandInputHandler: ((event: Event) => void) | null = null;
  let commandKeydownHandler: ((event: KeyboardEvent) => void) | null = null;
  let commandSubmitHandler: ((event: Event) => void) | null = null;

  const filteredCommands = computed(() => {
    const keyword = commandPanel.keyword.trim();
    if (!keyword) return commands;
    return commands.filter(command => (
      command.label.includes(keyword)
      || command.id.includes(keyword)
      || command.prompt.includes(keyword)
    ));
  });

  function extractNumber(text: unknown): number | null {
    const match = String(text || '').match(/\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : null;
  }

  function handleBotInput(): void {
    const input = runtime.value?.input;
    const text = input?.value || '';
    if (text.startsWith('/')) {
      commandPanel.visible = true;
      const nextKeyword = text.slice(1).trim();
      if (nextKeyword !== commandPanel.keyword) keyboardIndex.value = -1;
      commandPanel.keyword = nextKeyword;
    } else if (text.trim()) {
      commandPanel.visible = false;
      keyboardIndex.value = -1;
    }
  }

  /* 面板可见时的键盘导航：↑↓ 循环高亮、Enter 选中、Esc 关闭。
     Enter 选中后输入框清空（toggleAction 内），用户继续输入参数或再次 / 。 */
  function handleCommandKeydown(event: KeyboardEvent): void {
    if (!commandPanel.visible) return;
    const items = filteredCommands.value;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!items.length) return;
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      keyboardIndex.value = (keyboardIndex.value + delta + items.length) % items.length;
      // 高亮项保持可见
      requestAnimationFrame(() => {
        document.querySelector('.financing-cmd__item.is-keyboard-active')
          ?.scrollIntoView({ block: 'nearest' });
      });
      return;
    }
    if (event.key === 'Enter' && keyboardIndex.value >= 0 && items[keyboardIndex.value]) {
      event.preventDefault();
      event.stopPropagation();
      toggleAction(items[keyboardIndex.value]);
      keyboardIndex.value = -1;
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeCommandPanel();
    }
  }

  function sendActionPayload(query: string): string {
    return selectedActions.value.map(command => {
      const value = command.needNumber ? extractNumber(query) : null;
      return command.run(query, value);
    }).join('\n');
  }

  function handleCommandSubmit(event: Event): void {
    if (!selectedActions.value.length) return;
    event.preventDefault();
    event.stopPropagation();
    const currentRuntime = runtime.value;
    const input = currentRuntime?.input;
    const query = input?.value?.trim() || '';
    if (selectedActions.value.some(command => command.needNumber && extractNumber(query) == null)) {
      const example = selectedActions.value.find(command => command.needNumber)?.prompt || '';
      currentRuntime?.appendMessage(`未识别到数字，例如：${example} 200`, 'bot');
      return;
    }
    currentRuntime?.appendMessage(`🎯 ${query || selectedActions.value.map(command => command.label).join('、')}`, 'user');
    let message = '';
    try {
      message = sendActionPayload(query);
    } catch (error) {
      message = `执行失败：${error instanceof Error ? error.message : String(error)}`;
    }
    currentRuntime?.appendMessage(`✅ ${message}`, 'bot');
    if (input) input.value = '';
    clearAllActions();
  }

  function isActionSelected(command: FinancingCommand): boolean {
    return selectedActions.value.some(action => action.id === command.id);
  }

  function renderActionChips(): void {
    if (!actionChipWrap) return;
    const actions = selectedActions.value;
    if (!actions.length) {
      actionChipWrap.hidden = true;
      actionChipWrap.replaceChildren();
      return;
    }
    const fragment = document.createDocumentFragment();
    actions.forEach(action => {
      const chip = document.createElement('span');
      chip.className = 'financing-cmd-chip';
      const label = document.createElement('span');
      label.className = 'fcc-label';
      label.textContent = action.label;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'fcc-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `移除事件${action.label}`);
      remove.addEventListener('click', () => removeAction(action.id));
      chip.append(label, remove);
      fragment.appendChild(chip);
    });
    actionChipWrap.replaceChildren(fragment);
    actionChipWrap.hidden = false;
  }

  function toggleAction(command: FinancingCommand): void {
    const index = selectedActions.value.findIndex(action => action.id === command.id);
    if (index >= 0) selectedActions.value.splice(index, 1);
    else selectedActions.value.push(command);
    renderActionChips();
    const input = runtime.value?.input;
    if (input) {
      input.value = '';
      input.focus();
    }
  }

  function removeAction(id: string): void {
    const index = selectedActions.value.findIndex(action => action.id === id);
    if (index >= 0) selectedActions.value.splice(index, 1);
    renderActionChips();
  }

  function closeCommandPanel(): void {
    commandPanel.visible = false;
    commandPanel.keyword = '';
  }

  function clearAllActions(): void {
    selectedActions.value = [];
    renderActionChips();
    closeCommandPanel();
    const input = runtime.value?.input;
    if (input) input.value = '';
  }

  function bindCommandPanel(): void {
    unbindCommandPanel();
    const currentRuntime = runtime.value;
    const input = currentRuntime?.input;
    const form = currentRuntime?.form;
    if (input) {
      commandInputHandler = handleBotInput;
      input.addEventListener('input', commandInputHandler);
      commandKeydownHandler = handleCommandKeydown;
      input.addEventListener('keydown', commandKeydownHandler);
      actionChipWrap = document.createElement('span');
      actionChipWrap.className = 'financing-cmd-chip-wrap';
      actionChipWrap.hidden = true;
      input.before(actionChipWrap);
    }
    if (form) {
      commandSubmitHandler = handleCommandSubmit;
      form.addEventListener('submit', commandSubmitHandler, true);
    }
  }

  function unbindCommandPanel(): void {
    const currentRuntime = runtime.value;
    if (currentRuntime?.input && commandInputHandler) currentRuntime.input.removeEventListener('input', commandInputHandler);
    if (currentRuntime?.input && commandKeydownHandler) currentRuntime.input.removeEventListener('keydown', commandKeydownHandler);
    if (currentRuntime?.form && commandSubmitHandler) currentRuntime.form.removeEventListener('submit', commandSubmitHandler, true);
    actionChipWrap?.remove();
    actionChipWrap = null;
    commandInputHandler = null;
    commandKeydownHandler = null;
    commandSubmitHandler = null;
    keyboardIndex.value = -1;
  }

  return {
    commandPanel,
    selectedActions,
    keyboardIndex,
    filteredCommands,
    isActionSelected,
    toggleAction,
    removeAction,
    closeCommandPanel,
    clearAllActions,
    bindCommandPanel,
    unbindCommandPanel
  };
}
