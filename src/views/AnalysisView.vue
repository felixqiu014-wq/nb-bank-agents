<template>
  <div class="analysis-page">
    <AgentRail active="analysis" />

    <main class="stage">
      <div class="title-band" data-reveal :class="{ in: revealed }" style="--i:1">
        <div class="agent-title-stack analysis-title-stack">
          <div class="agent-heading-row">
            <AgentBackButton />
            <h1 class="display">数据指标动态看板</h1>
          </div>
          <!-- 口径切换（PRD 3.2）：集团合并 / 子公司拆分 -->
          <div class="mode-segment analysis-scope" role="group" aria-label="口径切换">
            <button type="button" :class="{ active: scopeMode === 'group' }" @click="setScopeMode('group')">集团合并口径</button>
            <button type="button" :class="{ active: scopeMode === 'split' }" @click="setScopeMode('split')">子公司拆分</button>
          </div>
          <UiSelect v-if="scopeMode === 'split'" v-model="subEntity" :options="subEntityOptions" :width="180" label="主体" @update:model-value="onSubEntityChange" />
        </div>
        <div class="title-actions analysis-period-actions">
          <!-- 期间选择（PRD 3.2）：本期 + 对比期间（支持历史缓存） -->
          <label class="analysis-period">
            <span>本期</span>
            <UiSelect :model-value="periods.current.key" :options="currentPeriodOptions" :width="150" disabled />
          </label>
          <label class="analysis-period">
            <span>对比期间</span>
            <UiSelect v-model="previousPeriodKey" :options="historyPeriodOptions" :width="180" @update:model-value="onPreviousPeriodChange" />
          </label>
          <!-- 上传入口：统一上传审阅（上传 → 解析 → 审核预览 → 确认） -->
          <button class="primary-btn" type="button" @click="openUpload">＋ 上传资料</button>
        </div>
      </div>

      <DataStateNotice :source="dataSource" target="analysis" />

      <template v-if="dataSource !== 'empty'">
        <!-- 口径切换的演示提示：粗糙底表仅含集团合并口径 -->
        <p v-if="scopeMode !== 'group'" class="analysis-scope-note">演示底表仅提供集团合并口径数据，当前为口径切换交互演示；生产接入后按主体拆分重算。</p>

        <!-- 两栏布局：左 2/3 核心分析区 + 右 1/3 数据中心（PRD 3.1） -->
        <section class="analysis-layout" data-reveal :class="{ in: revealed }" style="--i:2">
          <div class="analysis-main">
            <AnalysisMetricPanel :store="analysisStore" :tick="storeTick" @drilldown="openDrilldown" @toast="toast" />
            <!-- 分析模块切换位于左侧图表区域之前。 -->
            <div class="analysis-chart-switcher">
              <div class="mode-segment analysis-module-tabs" role="tablist" aria-label="分析模块">
                <button
                  v-for="module in modules"
                  :key="module.key"
                  type="button"
                  role="tab"
                  :aria-selected="activeModule === module.key"
                  :class="{ active: activeModule === module.key }"
                  @click="switchModule(module.key)"
                >{{ module.label }}</button>
              </div>
            </div>
            <AnalysisChartsPanel :store="analysisStore" :tick="storeTick" @drilldown="openDrilldown" />
          </div>
          <AnalysisDataCenter :store="analysisStore" :tick="storeTick" />
        </section>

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

    <!-- 统一上传审阅抽屉 -->
    <UploadReviewDrawer
      v-if="uploadDrawerOpen"
      v-model:open="uploadDrawerOpen"
      target="analysis"
      source=""
      title="上传财务分析资料"
      subtitle="上传本期 / 对比期间 / 历史财务资料，解析、校验与字段审核均在此完成"
      @confirmed="handleUploadConfirmed"
      @error="handleUploadError"
    />

    <!-- 机器人挂载点 -->
    <div ref="botRoot" data-bot-key="analysis"></div>

    <ToastNotice :visible="toastVisible" :text="toastText" />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import DataStateNotice from '../components/DataStateNotice.vue';
import ToastNotice from '../components/ToastNotice.vue';
import AnalysisMetricPanel from '../components/analysis/AnalysisMetricPanel.vue';
import AnalysisChartsPanel from '../components/analysis/AnalysisChartsPanel.vue';
import AnalysisDataCenter from '../components/analysis/AnalysisDataCenter.vue';
import AnalysisConclusionPanel from '../components/analysis/AnalysisConclusionPanel.vue';
import AnalysisDrilldownModal from '../components/analysis/AnalysisDrilldownModal.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import { useAgentBot } from '../composables/useAgentBot';
import { useEventListeners } from '../composables/useEventListeners';
import { useToast } from '../composables/useToast';
import { createAnalysisStore } from '../services/analysis/analysis-store';
import { loadAnalysisSession, answerAnalysisQuestion, analysisQuestions, type AnalysisDataSource } from '../services/analysis/analysis-session';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import type { AnalysisModuleKey, AnalysisStore } from '../types/business-analysis';
import '../styles/financing.css';
import '../styles/analysis.css';

/* ---------- 工具 ---------- */
const toastController = useToast();
const toastVisible = computed<boolean>(() => Boolean(toastController.visible.value));
const toastText = computed<string>(() => String(toastController.text.value || ''));
const toast = toastController.show;

/* ---------- 明确 demo 参数时加载演示数据 ---------- */
const DEMO_DATASET_URL = '/tests/fixtures/analysis/indicator-dataset.json';
const DEMO_KEY = 'bon_review_confirmed_dataset_v2_analysis';
const isDemoRequested = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('demo') === '1';

function primeAnalysisFixture(): boolean {
  try {
    const request = new XMLHttpRequest();
    request.open('GET', DEMO_DATASET_URL, false);
    request.send();
    if (request.status !== 200) return false;
    localStorage.setItem(DEMO_KEY, request.responseText);
    return true;
  } catch (error) {
    console.error('[AnalysisView] 底表数据加载失败：', error);
    return false;
  }
}

if (isDemoRequested()) primeAnalysisFixture();

const initialSession = loadAnalysisSession();
const analysisStore: AnalysisStore = createAnalysisStore({ model: initialSession.model });
const dataSource = ref<AnalysisDataSource>(initialSession.source);
const storeTick = ref(0);
const revealed = ref(false);
const botRoot = ref<HTMLElement | null>(null);

let unsubscribe = analysisStore.subscribe(() => {
  storeTick.value += 1;
});

/* ---------- 口径 / 期间 ---------- */
const scopeMode = ref<'group' | 'split'>('group');
const subEntity = ref('a');
const subEntities = computed(() => analysisStore.getState().model?.entities.filter(item => item.id !== 'group') || []);
const subEntityOptions = computed(() => subEntities.value.map(entity => ({ value: entity.id, label: entity.name })));
const periods = computed(() => analysisStore.getState().model?.periods || { current: { key: '', label: '--' }, previous: { key: '', label: '--' }, relation: '', history: [] });
const historyPeriods = computed(() => periods.value.history?.length ? periods.value.history : [periods.value.previous.key]);
const currentPeriodOptions = computed(() => [{ value: periods.value.current.key, label: periods.value.current.label }]);
const historyPeriodOptions = computed(() => historyPeriods.value.map(period => ({ value: period, label: periodLabel(period) })));
const previousPeriodKey = ref(periods.value.previous.key);

function periodLabel(period: string): string {
  return period === periods.value.previous.key ? `${periodLabelPlain(period)}（已确认）` : `${periodLabelPlain(period)}（历史缓存）`;
}

function periodLabelPlain(period: string): string {
  const [year, month] = period.split('-');
  return `${year} 年 ${Number(month)} 月`;
}

function setScopeMode(mode: 'group' | 'split'): void {
  scopeMode.value = mode;
  analysisStore.setScope(mode === 'group' ? 'group' : subEntity.value);
  toast(mode === 'group'
    ? '已切换为集团合并口径，指标 / 图表 / 结论已联动刷新'
    : `已切换为子公司拆分口径（${subEntities.value.find(item => item.id === subEntity.value)?.name || ''}），全页已联动刷新`);
}

function onSubEntityChange(): void {
  analysisStore.setScope(subEntity.value);
  toast(`已按 ${subEntities.value.find(item => item.id === subEntity.value)?.name || ''} 口径过滤`);
}

function onPreviousPeriodChange(value: string): void {
  if (value !== periods.value.previous.key) {
    toast('演示底表仅缓存上一期间的完整对比口径，已回退；生产接入后支持任选历史期间对比');
    previousPeriodKey.value = periods.value.previous.key;
    return;
  }
  toast('对比期间：上一期间（2026 年 7 月），环比口径');
}

/* ---------- 模块 ---------- */
const modules = computed(() => analysisStore.getState().model?.modules || []);
const activeModule = computed<AnalysisModuleKey>(() => {
  void storeTick.value;
  return analysisStore.getState().activeModule;
});

function switchModule(key: AnalysisModuleKey): void {
  analysisStore.setActiveModule(key);
}

/* ---------- 异动穿透 ---------- */
const drilldownKey = ref('');

function openDrilldown(key: string): void {
  drilldownKey.value = key;
}

/* ---------- 统一上传审阅 ---------- */
const UploadReviewDrawer = defineAsyncComponent(() => import('../components/upload-review/UploadReviewDrawer.vue'));
const uploadDrawerOpen = ref(false);

function openUpload(): void {
  uploadDrawerOpen.value = true;
}

function handleUploadConfirmed(): void {
  uploadDrawerOpen.value = false;
  if (!primeAnalysisFixture()) {
    toast('底表数据加载失败，请刷新重试');
    return;
  }
  refreshAnalysisData();
}

function handleUploadError(error: Error): void {
  toast(`上传审阅失败：${error.message}`);
}

/** 无刷新回流：重新装配模型 → store 原地更新 → 重算全部视图。 */
function refreshAnalysisData(): void {
  const next = loadAnalysisSession();
  dataSource.value = next.source;
  analysisStore.refresh(next.model);
  scopeMode.value = 'group';
  toast('上传审阅确认完成，经营分析看板已原地更新');
}

/* ---------- 机器人（本地规则回答） ---------- */
const analysisBot = useAgentBot({
  botKey: 'analysis',
  root: botRoot,
  autoMount: false,
  getConfig: () => v2BotConfigs.analysis,
  buildConfig: baseConfig => ({
    ...baseConfig,
    quickActions: [
      ...analysisQuestions(analysisStore.getState().activeModule).map(q => ({ label: q, type: 'prompt' })),
      { label: '📖 页面引导', type: 'local', action: 'replayTour' }
    ]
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
