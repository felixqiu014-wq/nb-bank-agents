<template>
  <div class="analysis-page">
    <AgentRail active="analysis" />

    <main class="stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <div class="agent-title-heading">
          <AgentBackButton label="返回 Agent 列表" />
          <h1 class="display">数据指标动态看板</h1>
        </div>
      </header>

      <!-- 吸顶层级轨道（A1-A5）：口径/主体 → 模块 → 指标组/期间 参数（ScopeRails 公共组件，规格 §1.1）
           层级勘探结论见 v3/docs/ux改造/analysis-轨道接入-勘探与实施.md：父层=口径、条件二级=子公司、子层=模块、孙层=指标组/期间 -->
      <ScopeRails
        class="analysis-rails"
        :levels="railLevels"
        sticky
        glass
        :active="railActive"
        aria-label="数据指标动态看板维度导航：口径、模块、指标组与期间"
        @update:active="railActive = $event"
        @change="onRailsChange"
      >
        <!-- 快照区三态（A4）：数据源 / 人工补录 dirty / 自动暂存恢复 -->
        <template #snapshot>
          <SnapshotCapsule
            v-if="!isReadonly"
            :status="snapshotStatus"
            :text="snapshotText"
            :detail="snapshotDetail"
            :restore-visible="restoreVisible"
            @restore="onRestoreStash"
            @discard="onDiscardStash"
          />
        </template>
      </ScopeRails>

      <DataStateNotice
        :source="dataSource"
        target="analysis"
        :readonly="isReadonly"
      />

      <template v-if="dataSource !== 'empty'">
        <!-- 两栏布局：左 2/3 核心分析区 + 右 1/3 数据中心（PRD 3.1）；模块切换内容滑动（kb-slide） -->
        <div class="analysis-module-body" data-reveal :class="{ in: revealed }" style="--i:2">
          <Transition :name="moduleTransition" mode="out-in">
            <section :key="activeModuleKeyForContent" class="analysis-layout">
              <div class="analysis-main">
                <AnalysisMetricPanel
                  :store="analysisStore"
                  :tick="storeTick"
                  :active-group-key="activeGroupKey"
                  :readonly="isReadonly"
                  @update:active-group-key="onGroupKeyChange"
                  @drilldown="openDrilldown"
                  @toast="toast"
                />
                <AnalysisChartsPanel :store="analysisStore" :tick="storeTick" @drilldown="openDrilldown" />
              </div>
              <AnalysisDataCenter :store="analysisStore" :tick="storeTick" :readonly="isReadonly" />
            </section>
          </Transition>
        </div>

        <!-- 页面底部固定结论区（PRD 7） -->
        <AnalysisConclusionPanel :store="analysisStore" :tick="storeTick" @toast="toast" />
      </template>
    </main>

    <!-- 异动穿透模态（PRD 6.2 统一异常穿透路径） -->
    <AnalysisDrilldownModal
      v-if="drilldownKey"
      :store="analysisStore"
      :anomaly-key="drilldownKey"
      @close="drilldownKey = ''"
    />

    <!-- 机器人挂载点 -->
    <div ref="botRoot" data-bot-key="analysis"></div>

    <ToastNotice :visible="toastVisible" :text="toastText" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import DataStateNotice from '../components/DataStateNotice.vue';
import ToastNotice from '../components/ToastNotice.vue';
import AnalysisMetricPanel from '../components/analysis/AnalysisMetricPanel.vue';
import AnalysisChartsPanel from '../components/analysis/AnalysisChartsPanel.vue';
import AnalysisDataCenter from '../components/analysis/AnalysisDataCenter.vue';
import AnalysisConclusionPanel from '../components/analysis/AnalysisConclusionPanel.vue';
import AnalysisDrilldownModal from '../components/analysis/AnalysisDrilldownModal.vue';
import ScopeRails from '../components/scope-rails/ScopeRails.vue';
import SnapshotCapsule, { type SnapshotStatus } from '../components/scope-rails/SnapshotCapsule.vue';
import type { ActiveMap, RailsChangePayload, RailsItem, RailsLevel } from '../components/scope-rails/types';
import { useAgentBot } from '../composables/useAgentBot';
import { useReadonlyView } from '../composables/useReadonlyView';
import { useAutoStash } from '../composables/useAutoStash';
import { useEventListeners } from '../composables/useEventListeners';
import { useToast } from '../composables/useToast';
import { registerTerms, ANALYSIS_TERMS } from '../data/term-dict';
import { createAnalysisStore } from '../services/analysis/analysis-store';
import { loadAnalysisSession, answerAnalysisQuestion, analysisQuestions, type AnalysisDataSource } from '../services/analysis/analysis-session';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import type { AnalysisModuleKey, AnalysisStore } from '../types/business-analysis';
import '../styles/base.css';
import '../styles/analysis.css';

// 轨道胶囊 tooltip 与指标面板 relation 副标题共用同一术语词典（A9，registerTerms 幂等）。
registerTerms(ANALYSIS_TERMS);

/* ---------- 工具 ---------- */
const toastController = useToast();
const { isReadonly } = useReadonlyView();
const toastVisible = computed<boolean>(() => Boolean(toastController.visible.value));
const toastText = computed<string>(() => String(toastController.text.value || ''));
const toast = toastController.show;

/* 数据装配：仅从正式确认数据（loadAnalysisSession → 快照/缓存）装配模型；
 * 无已确认数据时保持空态，引导先上传（不伪造/兜底演示数据）。 */
const initialSession = loadAnalysisSession();
const analysisStore: AnalysisStore = createAnalysisStore({ model: initialSession.model });
const dataSource = ref<AnalysisDataSource>(initialSession.source);
/** 快照更新时间（confirmedAt，上传确认后刷新）。 */
const dataUpdatedAt = ref<string>(initialSession.snapshotId);
const storeTick = ref(0);
const revealed = ref(false);
const botRoot = ref<HTMLElement | null>(null);

let unsubscribe = analysisStore.subscribe((_state, event) => {
  storeTick.value += 1;
  // 手动补录（AnalysisMetricPanel.applyManual → store.applyManualMetric）→ 快照区置 dirty + 自动暂存。
  if (event.type === 'manual-metric') autoStash.dirty.value = true;
});

/* ---------- 层级轨道（ScopeRails，A1-A5）：父层=口径 / 条件二级=子公司 / 子层=模块 / 孙层=指标组·期间 ----------
 * 勘探结论：口径与模块是内容切换父子集（演示底表口径不切内容，但生产态按主体重算）；
 * 子公司是「子公司拆分」口径下的条件二级（ai-config 范式）；指标组/期间为孙层参数。
 * 注意：store 非响应式，轨道一律由响应式 railActive（v-model 受控）驱动，不依赖缓存 computed。 */
const railActive = ref<ActiveMap>({
  scope: 'group',
  entity: '',
  module: 'finance',
  group: [],
  period: ['current', 'previous']
});

const railLevels = computed<RailsLevel[]>(() => {
  void storeTick.value;
  const model = analysisStore.getState().model;
  if (!model || !model.modules.length) return [];
  const periods = model.periods;
  // 口径二级：子公司（仅 scope=split 时由 parent 契约跳出）
  const entityItems: RailsItem[] = model.entities
    .filter(item => item.id !== 'group')
    .map(item => ({ key: item.id, label: item.name, tooltip: `按「${item.name}」主体口径拆分（演示底表仅集团合并口径）` }));
  // 子层：四模块 + 模块级异动徽标（A8 低成本项，store.getAnomalies 已有）
  const moduleItems: RailsItem[] = model.modules.map(mod => ({
    key: mod.key,
    label: mod.label,
    badge: analysisStore.getAnomalies(mod.key).length || undefined,
    tooltip: `切换到「${mod.label}」模块分析`
  }));
  // 孙层：指标组随当前模块（railActive 驱动，规避缓存 computed）
  const activeModuleKey = (railActive.value.module as string) || 'finance';
  const currentModule = model.modules.find(mod => mod.key === activeModuleKey);
  const groupItems: RailsItem[] = (currentModule?.groups || []).map(group => ({
    key: group.key,
    label: group.label,
    tooltip: `「${group.label}」指标组`
  }));
  // 孙层：期间（本期只读 disabled；对比期仅上一期可选 B1/L1；历史缓存 disabled 并说明原因，评审 11）
  const periodItems: RailsItem[] = [
    { key: 'current', label: `本期 · ${periods.current.label}`, disabled: true, tooltip: '本期固定为当前分析期间（只读）' },
    { key: 'previous', label: `对比期 · ${periodLabelPlain(periods.previous.key)}（已确认）`, tooltip: '对比期用于环比口径（上一期间），历史缓存期间暂不可选（B1/L1）' },
    ...periods.history
      .filter(period => period !== periods.current.key && period !== periods.previous.key)
      .map(period => ({ key: period, label: `${periodLabelPlain(period)}（历史缓存）`, disabled: true, tooltip: '历史缓存暂不可选（B1/L1），生产接入后支持任选历史期间对比' }))
  ];
  return [
    {
      key: 'scope',
      mode: 'segment',
      label: '口径',
      defaultItem: 'group',
      items: [
        { key: 'group', label: '集团合并口径', tooltip: '全集团合并报表口径：集团内资金池归集与内部往来已单独标识（见术语词典「集团合并口径」）。' },
        { key: 'split', label: '子公司拆分', tooltip: '按子公司主体拆分口径；选中后跳出主体二级选择。演示底表仅提供集团合并口径数据。' }
      ]
    },
    {
      key: 'entity',
      mode: 'segment',
      label: '主体',
      parent: { levelKey: 'scope', itemKey: 'split' },
      defaultItem: entityItems[0]?.key || '',
      items: entityItems
    },
    {
      key: 'module',
      mode: 'segment',
      label: '模块',
      defaultItem: 'finance',
      items: moduleItems
    },
    { key: 'group', mode: 'chips', param: true, label: '指标组', items: groupItems },
    { key: 'period', mode: 'chips', param: true, label: '期间', items: periodItems }
  ];
});

function periodLabelPlain(period: string): string {
  const [year, month] = period.split('-');
  return `${year} 年 ${Number(month)} 月`;
}

/* ---------- 轨道事件 → 现有 store 契约（setScope / setActiveModule 原样保留） ---------- */
function onRailsChange(payload: RailsChangePayload): void {
  const { levelKey, itemKey, activeMap } = payload;
  const model = analysisStore.getState().model;
  const entityName = (id: string): string => model?.entities.find(item => item.id === id)?.name || id;

  if (levelKey === 'scope') {
    // 父层切换：子层模块与孙层指标组复位（组件 parent 契约只覆盖 entity 条件层，module/group 页面侧复位）
    if (itemKey === 'group') {
      analysisStore.setScope('group');
      railActive.value = { ...activeMap, entity: '', module: 'finance', group: [] };
      analysisStore.setActiveModule('finance');
      toast('口径已切换为集团合并口径（演示底表仅集团合并口径，生产接入后按主体重算）');
    } else {
      const firstEntity = model?.entities.find(item => item.id !== 'group')?.id || 'group';
      const entityKey = (typeof activeMap.entity === 'string' && activeMap.entity) || firstEntity;
      analysisStore.setScope(entityKey);
      railActive.value = { ...activeMap, entity: entityKey, module: 'finance', group: [] };
      analysisStore.setActiveModule('finance');
      toast(`口径已切换为子公司拆分口径（${entityName(entityKey)}）（演示底表仅集团合并口径，生产接入后按主体拆分重算）`);
    }
    return;
  }
  if (levelKey === 'entity') {
    analysisStore.setScope(itemKey);
    toast(`已按 ${entityName(itemKey)} 口径过滤（演示底表仅集团合并口径，生产接入后按主体拆分重算）`);
    return;
  }
  if (levelKey === 'module') {
    analysisStore.setActiveModule(itemKey as AnalysisModuleKey);
    // 模块切换 → 指标组复位默认组（孙层随模块动态）
    const firstGroup = analysisStore.getModule(itemKey as AnalysisModuleKey)?.groups[0]?.key || '';
    railActive.value = { ...activeMap, group: firstGroup ? [firstGroup] : [] };
    activeGroupKey.value = firstGroup;
    return;
  }
  if (levelKey === 'group') {
    // param 多选 toggle → 页面受控为单选语义：取最后点击项，其余清除（规格 §1.1「清空语义由页面决定」）
    const arr = Array.isArray(activeMap[levelKey]) ? (activeMap[levelKey] as string[]) : [];
    const key = arr.length ? arr[arr.length - 1] : '';
    railActive.value = { ...activeMap, [levelKey]: key ? [key] : [] };
    if (key) activeGroupKey.value = key;
    return;
  }
  if (levelKey === 'period') {
    // 期间：本期 disabled（组件不触发）；对比期/历史缓存演示态仅提示（B1/L1 契约保留），恒保持两枚分析期间胶囊选中
    if (itemKey === 'previous') toast('对比期间：上一期间（环比口径）');
    else toast('历史缓存期间暂不可选（B1/L1），生产接入后支持任选历史期间对比');
    railActive.value = { ...activeMap, [levelKey]: ['current', 'previous'] };
  }
}

/* ---------- 指标组（孙层上收：activeGroupKey 提升到页面，与轨道 chips 共享） ---------- */
const activeGroupKey = ref('');

function onGroupKeyChange(key: string): void {
  activeGroupKey.value = key;
  // 面板侧 watch 回退（模块变化导致 key 失效）同步轨道孙层
  if (Array.isArray(railActive.value.group)) {
    railActive.value = { ...railActive.value, group: key ? [key] : [] };
  }
}

/* ---------- 快照区三态（A4）：数据源 / 人工补录 dirty / 自动暂存恢复（规格 §1.2 + useAutoStash） ---------- */
const autoStash = useAutoStash({
  key: 'analysis-manual-draft',
  source: () => JSON.stringify(analysisStore.getState().manualMetrics),
  debounce: 2000,
  beforeUnload: true
});

const manualCount = computed(() => {
  void storeTick.value;
  return Object.keys(analysisStore.getState().manualMetrics).length;
});

const snapshotStatus = computed<SnapshotStatus>(() => {
  void storeTick.value;
  if (autoStash.dirty.value) return 'dirty';
  if (manualCount.value > 0) return 'saved';
  return dataSource.value === 'uploaded' ? 'saved' : 'info';
});
const snapshotText = computed(() => {
  void storeTick.value;
  if (autoStash.dirty.value) return '未保存修改';
  if (manualCount.value > 0) return '已暂存补录';
  return dataSource.value === 'uploaded' ? '业务数据' : '待上传数据';
});
const snapshotDetail = computed(() => {
  void storeTick.value;
  if (autoStash.dirty.value) return `${manualCount.value} 项人工补录待暂存`;
  if (manualCount.value > 0) return '刷新后可恢复';
  if (dataSource.value === 'uploaded') {
    return `${analysisStore.getState().model?.periods.current.label || '--'} 期 · ${formatUpdatedAt(dataUpdatedAt.value)}`;
  }
  return '上传并确认财务资料后开始分析';
});

function formatUpdatedAt(at: string): string {
  if (!at) return '已确认';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return at;
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** 刷新后检测到未暂存补录 → 恢复浮层（stashedVersion !== 当前版本）。 */
const restoreVisible = computed(
  () => !autoStash.dirty.value && autoStash.hasStash() && autoStash.stashedVersion.value !== autoStash.currentVersion()
);

function onRestoreStash(): void {
  const record = autoStash.restore();
  if (!record) return;
  try {
    const parsed = JSON.parse(record.payload) as Record<string, { value: number; inputValue: number; note: string }>;
    const state = analysisStore.getState();
    state.manualMetrics = parsed;
    storeTick.value += 1;
    autoStash.stash();
    toast(`已恢复 ${Object.keys(parsed).length} 项未保存的人工补录`);
  } catch {
    toast('补录数据恢复失败，已放弃暂存');
    autoStash.discard();
  }
}

function onDiscardStash(): void {
  autoStash.discard();
}

/* ---------- 异动穿透 ---------- */
const drilldownKey = ref('');

function openDrilldown(key: string): void {
  drilldownKey.value = key;
}

/* ---------- 机器人（本地规则回答） ---------- */
/** 推荐提问词表：随当前模块切换（PRD 表 15），避免词表固化在 finance。 */
function currentQuickActions(): Array<{ label: string; type: 'prompt' | 'local'; action?: string }> {
  const moduleKey = (railActive.value.module as AnalysisModuleKey) || 'finance';
  return [
    ...analysisQuestions(moduleKey).map(q => ({ label: q, type: 'prompt' as const })),
    { label: '📖 页面引导', type: 'local' as const, action: 'replayTour' }
  ];
}

const analysisBot = useAgentBot({
  botKey: 'analysis',
  root: botRoot,
  autoMount: false,
  getConfig: () => v2BotConfigs.analysis,
  buildConfig: baseConfig => ({
    ...baseConfig,
    quickActions: currentQuickActions()
  }),
  send: (text, { runtime }) => {
    const model = analysisStore.getState().model;
    const loading = runtime.appendMessage('正在结合当前口径分析…', 'bot');
    window.setTimeout(() => {
      loading.remove();
      runtime.appendMessage(model ? answerAnalysisQuestion(text, model) : '暂无业务数据，请先上传并确认财务资料。', 'bot');
    }, 350);
  },
  actions: {
    replayTour: () => '已为你重新打开页面引导。'
  },
  onError: error => console.error('[AnalysisView] 机器人挂载失败：', error)
});

// 模块内容区切换动效（kb-slide，rails.css 已定义）与推荐提问词表刷新（L4）。
// 轨道模块层由响应式 railActive 驱动（store 非响应式，规避缓存 computed）。
const activeModuleKeyForContent = computed<AnalysisModuleKey>(() => (railActive.value.module as AnalysisModuleKey) || 'finance');
const moduleDirection = ref(1);
const moduleTransition = computed(() => (moduleDirection.value >= 0 ? 'kb-slide-left' : 'kb-slide-right'));

watch(
  () => railActive.value.module,
  (next, previous) => {
    const moduleList = analysisStore.getState().model?.modules || [];
    const nextIndex = moduleList.findIndex(mod => mod.key === next);
    const prevIndex = moduleList.findIndex(mod => mod.key === previous);
    moduleDirection.value = nextIndex >= prevIndex ? 1 : -1;
    const runtime = analysisBot.runtime.value;
    if (!runtime) return;
    runtime.config.quickActions = currentQuickActions();
    runtime.appendQuickActions();
  }
);

/* ---------- 生命周期 ---------- */
function handleKeydown(event: Event): void {
  const keyboardEvent = event as KeyboardEvent;
  if (keyboardEvent.key !== 'Escape') return;
  if (drilldownKey.value) drilldownKey.value = '';
}

useEventListeners([{ target: document, type: 'keydown', listener: handleKeydown }]);

onMounted(() => {
  document.title = '数据指标动态看板 · 财资智能体';
  requestAnimationFrame(() => { revealed.value = true; });
  if (dataSource.value === 'empty') return;
  window.setTimeout(() => { void analysisBot.mount(); }, 300);
});

onBeforeUnmount(() => {
  unsubscribe?.();
  analysisBot.destroy();
});
</script>
