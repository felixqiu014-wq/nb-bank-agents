<template>
  <div class="audit-page">
    <!-- 标尺导航 -->
    <AgentRail active="audit" variant="audit" />

    <main class="stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <div class="agent-title-heading">
          <AgentBackButton label="返回 Agent 列表" />
          <h1 class="display">方案预审</h1>
        </div>
      </header>

      <!-- I7 吸顶层级轨道：场景(父 segment) → 材料/白名单/制度依据(孙 chips)；右端快照区三态 -->
      <ScopeRails
        class="audit-rails"
        :levels="railLevels"
        sticky
        glass
        :active="railActive"
        :tools="railTools"
        @update:active="railActive = $event"
        @change="onRailChange"
      >
        <template #snapshot>
          <SnapshotCapsule v-if="!isReadonly" :status="snapshotStatus" :text="snapshotText" :detail="snapshotDetail" />
        </template>
      </ScopeRails>

      <section class="main-flow" data-reveal :class="{ in: revealed }" style="--i:2">
        <!-- 未上传材料：引导去统一上传入口 -->
        <section v-if="!uploadedFiles.length" class="panel">
          <div class="panel-pad">
            <div class="audit-empty">
              <span class="ae-icon">⇪</span>
              <p>尚未上传审核材料</p>
              <span class="ae-sub">审核材料经统一上传入口接收（与融资管理等智能体一致），确认后回到本页执行规则校验与审批意见生成。</span>
              <button v-if="!isReadonly" class="primary-btn" type="button" @click="goUpload">去上传材料 →</button>
            </div>
          </div>
        </section>

        <!-- ============ Step2 审批意见 ============ -->
        <section v-else class="panel">
          <div class="panel-head">
            <div class="panel-head-title">
              <h2>审批意见</h2>
              <button class="basis-toggle" type="button" :class="{ open: showBasis }" :aria-expanded="showBasis" @click="showBasis = !showBasis">
                <span class="bt-mark">⚖</span>审核依据<i class="bt-caret">▾</i>
              </button>
            </div>
            <div class="export-actions">
              <button class="ghost-btn" type="button" :title="wideReview ? '恢复双栏布局' : '正文占满全宽，结论收为底部横排'" @click="wideReview = !wideReview">{{ wideReview ? '退出宽屏' : '宽屏审阅' }}</button>
              <button v-if="!isReadonly" class="soft-btn" type="button" title="调用上传审阅页的 AI 辅助对齐：表格字段归一 / 文档要素抽取" :disabled="alignRunning" @click="runAlign">{{ alignRunning ? '对齐中…' : 'AI 辅助对齐' }}</button>
              <button v-if="!isReadonly" class="soft-btn" type="button" title="调用合同审批审核工作流，按 Section 识别合同要素并生成审批结论卡" :disabled="aiReviewRunning" @click="runAiReview">{{ aiReviewRunning ? 'AI 审批中…' : 'AI 辅助审批' }}</button>
              <button v-if="!isReadonly" class="soft-btn" type="button" :disabled="auditConfirmed || !panelReady || !conclusions.length" @click="confirmAuditDraft">{{ auditConfirmed ? '审核已确认' : '确认审核结论' }}</button>
              <button v-if="!isReadonly" class="ghost-btn" type="button" @click="restart">再审一份</button>
            </div>
          </div>

          <!-- 审核依据：默认收起，点「审核依据」按钮展开 -->
          <div v-if="showBasis" class="basis-drawer">
            <div class="basis-card">
              <div class="basis-head">
                <h3>审核依据</h3>
              </div>
              <div class="basis-body">
                <div class="basis-item">
                  <div><div class="bi-label">知识库要点</div><div class="bi-name">{{ checklistSummary }}</div></div>
                  <button class="ghost-btn" type="button" @click="openTpl">查看清单</button>
                </div>
                <div class="basis-item">
                  <div><div class="bi-label">制度文件</div><div class="bi-name">{{ ruleName }}</div></div>
                  <button class="ghost-btn" type="button" @click="openRule">查看原文</button>
                </div>
              </div>
            </div>
          </div>

          <div class="panel-pad">
            <!-- 顶部：总体审批意见 -->
            <div class="overall-band">
              <span ref="actionChip" class="ob-chip">{{ actionLabel }}</span>
              <div class="ob-text" ref="overallText" :title="isReadonly ? '' : '双击可编辑'" @dblclick="!isReadonly && enableOverallEdit()" @focusout="disableOverallEdit"></div>
            </div>
            <div class="opinion-grid" :class="{ 'is-wide': wideReview }">
              <!-- 左：原文件（内嵌文件上传与审阅页，复用其解析 / 高亮 / 批注能力）；只读模式下不渲染，防止批注增删 -->
              <div v-if="!isReadonly">
                <div class="doc-frame-wrap">
                  <UploadReviewPanel
                    ref="reviewPanel"
                    class="audit-review-panel"
                    target="audit"
                    :scene="currentScene"
                    mode="embedded"
                    :embedded="true"
                    :review-context="reviewContext"
                    :key="`${currentScene}-${panelEpoch}`"
                    @ready="onReviewPanelReady"
                    @remark-added="onRemarkAdded"
                    @remark-removed="onRemarkRemoved"
                    @align-done="onAlignDone"
                  />
                </div>
              </div>
              <!-- 右：AI 审批结论明细列表；原文定位保留在卡片点击行为中，不在此重复展示 -->
              <div class="conclusion-col">
                <div class="cc-head">
                  <div class="cc-head-left">
                    <h3>审批结论明细</h3>
                    <span>{{ conclusions.length }} 条</span>
                  </div>
                  <!-- A-06 一键导出挪到审批结论明细的右边 -->
                  <div class="cc-export">
                    <button class="ghost-btn" type="button" title="以 Word 批注样式导出审批意见" :disabled="!auditConfirmed" @click="exportWord">导出 Word</button>
                    <button class="ghost-btn" type="button" title="导出审批意见 PDF" :disabled="!auditConfirmed" @click="exportPdf">导出 PDF</button>
                  </div>
                </div>
                <!-- A-04 一句话审核结论 -->
                <div class="cc-overall">{{ overallSummary }}</div>
                <!-- A-04 存疑/不通过放上面，通过放最下面 -->
                <div class="cc-list" v-gloss @click="onCcListClick">
                  <template v-if="groupedConclusions.risks.length">
                    <div class="cc-group cc-group-risk"><span>存疑 / 不通过</span><i>{{ groupedConclusions.risks.length }}</i></div>
                    <div v-for="c in groupedConclusions.risks" :key="c.id" class="conclusion-card" :data-id="c.id" :data-quote="c.quote || ''" tabindex="0">
                      <div class="cc-top">
                        <span class="cc-type" :class="{ 'is-manual': c.manual }">{{ c.manual ? '人工批注' : c.type }}</span>
                        <span class="cc-status" :class="ccStatusMeta[c.manual ? 'manual' : c.status].cls">{{ ccStatusMeta[c.manual ? 'manual' : c.status].text }}</span>
                        <button v-if="!isReadonly" class="cc-del" :data-del="c.id" type="button" title="删除该条结论" aria-label="删除">×</button>
                      </div>
                      <div v-if="c.explanation" class="cc-explanation">{{ c.explanation }}</div>
                      <!-- A-05 触发的制度规则，点击查看原文 -->
                      <button v-if="c.ruleName" class="cc-rule" type="button" @click.stop="openRuleByName(c.ruleName, c.ruleRef)">
                        <span class="cc-rule-name">《{{ c.ruleName }}》</span>
                        <span class="cc-rule-ref">{{ c.ruleRef }}</span>
                        <span class="cc-rule-go">查看原文 →</span>
                      </button>
                    </div>
                  </template>
                  <template v-if="groupedConclusions.passes.length">
                    <div class="cc-group cc-group-pass"><span>通过项</span><i>{{ groupedConclusions.passes.length }}</i></div>
                    <div v-for="c in groupedConclusions.passes" :key="c.id" class="conclusion-card is-pass-item" :data-id="c.id" :data-quote="c.quote || ''" tabindex="0">
                      <div class="cc-top">
                        <span class="cc-type" :class="{ 'is-manual': c.manual }">{{ c.manual ? '人工批注' : c.type }}</span>
                        <span class="cc-status" :class="ccStatusMeta[c.manual ? 'manual' : c.status].cls">{{ ccStatusMeta[c.manual ? 'manual' : c.status].text }}</span>
                        <button v-if="!isReadonly" class="cc-del" :data-del="c.id" type="button" title="删除该条结论" aria-label="删除">×</button>
                      </div>
                      <div v-if="c.explanation" class="cc-explanation">{{ c.explanation }}</div>
                      <button v-if="c.ruleName" class="cc-rule" type="button" @click.stop="openRuleByName(c.ruleName, c.ruleRef)">
                        <span class="cc-rule-name">《{{ c.ruleName }}》</span>
                        <span class="cc-rule-ref">{{ c.ruleRef }}</span>
                        <span class="cc-rule-go">查看原文 →</span>
                      </button>
                    </div>
                  </template>
                </div>
                <div v-if="!conclusions.length" class="cc-empty">{{ isReadonly ? '当前结果尚未生成审批结论。' : '点击「AI 辅助审批」生成结论，或在左侧原文中选中文字添加人工批注' }}</div>
              </div>
            </div>
          </div>
        </section>

        <!-- 导出渲染宿主（隐藏，供 Word/PDF 导出读取） -->
        <div class="report-preview" ref="reportPreview" hidden></div>
      </section>
    </main>

    <!-- 制度原文弹层 -->
    <div v-if="modalOpen.rule" class="tpl-layer" role="dialog" aria-modal="false">
      <div class="tpl-modal">
        <header>
          <div><h2>{{ ruleModalTitle }}</h2></div>
          <button class="ghost-btn" type="button" @click="closeModal('rule')">关闭</button>
        </header>
        <div class="tpl-body" v-gloss><article class="rule-doc">{{ ruleDoc }}</article></div>
      </div>
    </div>

    <!-- 审核模板弹层 -->
    <div v-if="modalOpen.tpl" class="tpl-layer" role="dialog" aria-modal="false">
      <div class="tpl-modal">
        <header>
          <div><h2>{{ tplModalTitle }}</h2></div>
          <button class="ghost-btn" type="button" @click="closeModal('tpl')">关闭</button>
        </header>
        <div class="tpl-body">
          <section><h4>材料清单</h4><ol><li v-for="(m, i) in tplMaterials" :key="i">{{ m }}</li></ol></section>
          <section><h4>校验规则分组</h4><ol><li v-for="(r, i) in tplRules" :key="i">{{ r }}</li></ol></section>
        </div>
      </div>
    </div>

    <ToastNotice :visible="toastVisible" :text="toastText" />

    <!-- 统一机器人挂载点（src/bot 唯一 runtime） -->
    <div ref="botRoot" data-bot-key="audit"></div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, reactive, ref, markRaw } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import ToastNotice from '../components/ToastNotice.vue';
import ScopeRails from '../components/scope-rails/ScopeRails.vue';
import SnapshotCapsule, { type SnapshotStatus } from '../components/scope-rails/SnapshotCapsule.vue';
import type { ActiveMap, RailsChangePayload, RailsItem, RailsLevel } from '../components/scope-rails/types';
import { gloss } from '../directives/gloss';
import { AUDIT_TERMS, registerTerms } from '../data/term-dict';
import type {
  UploadReviewAlignPayload,
  UploadReviewRemarkPayload
} from '../components/upload-review/UploadReviewPanel.vue';
import { useAgentBot } from '../composables/useAgentBot';
import { useReadonlyView } from '../composables/useReadonlyView';
import { useToast } from '../composables/useToast';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import '../styles/audit.css';
import {
  SCENARIOS,
  ccStatusMeta,
  type AuditConclusion,
  type AuditSceneKey
} from '../services/audit/audit-data';
import { loadConfirmedChecklist, type ChecklistGroup, type ChecklistRule } from '../bot/checklist-bridge';
import { loadReviewDataset } from '../services/storage/review-dataset-store';
import type { ReviewDataset } from '../types/review-dataset';
import {
  exportAnnotations,
  reportParas,
  buildReportHtml
} from '../services/audit/audit-domain';
import { buildAuditAiContext } from '../services/audit/audit-ai-context';
import { validateAuditReviewDraft } from '../services/audit/audit-review-session';
import { useAuditReviewSession } from '../composables/audit/useAuditReviewSession';
import { useAuditAiReview, cleanExplanation } from '../composables/audit/useAuditAiReview';
import { createAuditReportExport, isAuditSceneKey } from '../utils/audit-report-export';
import { buildReviewContext } from '../pages/upload-review/upload-review-directory-bridge';
import type { ReviewContext, ReviewFeatures, ReviewPackage, ReviewPackageFile } from '../types/upload-review';
import type { UploadReviewSourceInput } from '../types/upload-review';
import type { ReviewDocument } from '../types/review-dataset';

// 审阅内核只在进入「审批意见」步骤后加载，审核首页的材料上传首屏无需承担这部分体积。
const UploadReviewPanel = defineAsyncComponent(() => import('../components/upload-review/UploadReviewPanel.vue'));

const SCENE_KEY = 'audit_scene_v1';

/* ---------- I7 层级轨道：场景(父) × 材料/白名单/制度依据(孙) ---------- */
registerTerms(AUDIT_TERMS);
/** v-gloss 局部指令：术语标注（GlossTooltip 体系用法 C，scope-rails-spec §1.3）。 */
const vGloss = gloss;

/** 6 类审核场景顺序（audit-data.ts SCENARIOS 键序）与轨道短名/术语气泡。 */
const SCENE_KEYS: AuditSceneKey[] = ['open', 'change', 'finance', 'expense', 'capital', 'adjust'];
const SCENE_SHORT: Record<AuditSceneKey, string> = {
  open: '开户',
  change: '变更销户',
  finance: '融资',
  expense: '费用预算',
  capital: '资本预算',
  adjust: '预算调整'
};
const SCENE_TOOLTIP: Record<AuditSceneKey, string> = {
  open: '银行账户开户申请审核（合作银行白名单 / 银企直联合规）',
  change: '账户变更 / 销户备案审核',
  finance: '融资申请审核（预算纳入、内部决策、偿债能力）',
  expense: '费用性预算审核（开支标准、三公经费）',
  capital: '资本性预算审核（投向、预期回报率、投资周期）',
  adjust: '预算调整审核（理由属实、调整幅度上限、审议程序）'
};
const sceneItems: RailsItem[] = SCENE_KEYS.map((key, index) => ({
  key,
  label: `${String(index + 1).padStart(2, '0')} ${SCENE_SHORT[key]}`,
  tooltip: SCENE_TOOLTIP[key]
}));

interface UploadReviewPanelApi {
  /** R2：接受带 slot 归属的 legacy sources（当前包文件），content 模式下仅当前包文件进入链路。 */
  loadFiles: (files: File[] | UploadReviewSourceInput[]) => unknown;
  focusText: (text: string) => boolean;
  removeRemark: (remarkId: string) => unknown;
  getDocumentText: () => { text: string; fileName: string };
  getDocumentSections: () => {
    sections: Array<{ sectionId: string; text: string }>;
    documentId: string;
    fileName: string;
    ready: boolean;
  };
  runAutoAlign: () => Promise<UploadReviewAlignPayload>;
}

/* ---------- toast ---------- */
const toastController = useToast();
const { isReadonly } = useReadonlyView();
const toastVisible = computed<boolean>(() => Boolean(toastController.visible.value));
const toastText = computed<string>(() => String(toastController.text.value || ''));
const toast = toastController.show;

/* ---------- 状态 ---------- */
const currentScene = ref<AuditSceneKey>('open');
// 组件渲染前恢复上次场景，保证审阅面板首次挂载即使用正确场景。
try {
  const savedScene = localStorage.getItem(SCENE_KEY);
  if (savedScene && isAuditSceneKey(savedScene)) currentScene.value = savedScene;
} catch { /* 存储不可用时使用默认场景 */ }
const uploadedFiles = ref<File[]>([]);
const conclusions = ref<AuditConclusion[]>([]);
/* R2：当前场景确认数据与资料包。packageId 独立于 slotId（audit:scene 场景包），包内保留全部 slot 文件。 */
const auditDataset = ref<ReviewDataset | null>(null);
const reviewPackages = computed<ReviewPackage[]>(() => buildAuditReviewPackages(auditDataset.value, currentScene.value));
const currentPackage = computed<ReviewPackage | null>(() => reviewPackages.value[0] ?? null);

/* ---------- A-04 结论分组：存疑/不通过置顶，通过置底；一句话总结 ---------- */
/** 按状态分组：人工批注与 fail/warn 归入 risks，pass 归入 passes。 */
const groupedConclusions = computed(() => {
  const risks = conclusions.value.filter(c => c.manual || c.status === 'fail' || c.status === 'warn');
  const passes = conclusions.value.filter(c => !c.manual && c.status === 'pass');
  return { risks, passes };
});

/** A-04 一句话审核结论：优先取总体意见文本，其次按分组生成摘要。 */
const overallSummary = computed(() => {
  const overall = overallText.value?.textContent?.trim();
  if (overall && overall !== '待上传材料并完成 AI 审批后生成总体意见。') return overall;
  const { risks, passes } = groupedConclusions.value;
  if (!risks.length && !passes.length) return '待完成 AI 审批后生成审核结论。';
  if (risks.length) {
    return `识别到 ${risks.length} 项存疑/不通过事项与 ${passes.length} 项通过项，建议复核存疑事项后确认。`;
  }
  return `共 ${passes.length} 项审核要点全部通过，建议批准。`;
});

let pendingFocusText = '';
const pendingDocText = ref('');
let panelPushedSignature = '';
const panelReady = ref(false);
const panelEpoch = ref(0);
const session = useAuditReviewSession({ scene: currentScene, toast });
const auditConfirmed = session.confirmed;
const confirmedAudit = session.confirmation;

const revealed = ref(false);
const ruleName = ref('—');
const checklistSummary = ref('未配置要点清单 · 使用内置模板');
const ruleModalTitle = ref('制度文件原文');
const ruleDoc = ref('');
const tplModalTitle = ref('审核模板');
const tplMaterials = ref<string[]>([]);
const tplRules = ref<string[]>([]);
const modalOpen = reactive({ rule: false, tpl: false });
/* 宽屏审阅：正文占满全宽，结论列收为底部横排 */
const wideReview = ref(false);
/* 审核依据：默认收起，点按钮展开 */
const showBasis = ref(false);

const overallText = ref<HTMLElement | null>(null);
const actionChip = ref<HTMLElement | null>(null);
const actionLabel = ref('待上传材料');
const reviewPanel = ref<UploadReviewPanelApi | null>(null);
const reportPreview = ref<HTMLElement | null>(null);
const botRoot = ref<HTMLElement | null>(null);

/* ---------- 材料加载（统一上传入口：上传审阅页确认后读回） ---------- */
function datasetToFiles(dataset: ReviewDataset | null): File[] {
  return (dataset?.documents || []).map(doc => {
    const markdown = typeof doc.rawMarkdown === 'string' && doc.rawMarkdown ? doc.rawMarkdown : '';
    // 重建文件统一用 .md 扩展名：内容就是解析后的 Markdown，
    // 若保留原 .docx/.pdf 扩展名，审核页会再次把「Markdown 伪装成 docx」上传 FastGPT 解析而报 500。
    const base = (doc.fileName || '审核材料').replace(/\.[^.]+$/, '') || '审核材料';
    const name = `${base}.md`;
    return markRaw(new File([markdown], name, { type: 'text/markdown; charset=utf-8' }));
  });
}

/**
 * R2 从统一入口确认数据构建当前场景资料包：packageId 独立于 slotId（优先确认数据 packageId，
 * 缺省 `${target}:${scene}` 场景包），包内包含该场景**全部 slot 文件**（slotId 只是包内分组/归属，
 * 不构成包边界，禁止把一个场景的多材料槽拆成多个包）。确认数据文件级 scene 标记存在时按当前场景过滤。
 */
function buildAuditReviewPackages(dataset: ReviewDataset | null, scene: AuditSceneKey): ReviewPackage[] {
  if (!dataset) return [];
  const docByFileName = new Map<string, ReviewDocument>();
  (dataset.documents || []).forEach(doc => {
    const key = doc.fileName || doc.documentId;
    if (key && !docByFileName.has(key)) docByFileName.set(key, doc);
  });
  const records = (Array.isArray(dataset.files) ? dataset.files : [])
    .filter(raw => {
      const record = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
      const fileScene = String(record.scene || '').trim();
      return !fileScene || fileScene === scene;
    });
  const pkgFiles: ReviewPackageFile[] = [];
  records.forEach(raw => {
    const record = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const fileName = String(record.fileName || '').trim();
    if (!fileName) return;
    const doc = docByFileName.get(fileName);
    const slotId = String(record.slotId || '').trim();
    // 优先使用确认数据随文件记录保留的真实内容与 URL（序列化已带 previewUrl/sourceKey/markdown/content），
    // documents 按文件名匹配只作兜底——不能只按名字匹配，真实文件内容/地址不能因名字归一差异丢失。
    const previewUrl = String(record.previewUrl || record.url || '') || doc?.previewUrl || '';
    const sourceKey = String(record.sourceKey || '') || doc?.sourceKey || '';
    const markdown = String(record.markdown ?? record.content ?? '') || (typeof doc?.rawMarkdown === 'string' ? doc.rawMarkdown : '');
    pkgFiles.push({
      fileId: fileName,
      fileName,
      uploadId: String(record.uploadId || '') || undefined,
      slotId: slotId || undefined,
      slotIndex: record.slotIndex == null ? null : Number(record.slotIndex),
      slotLabel: String(record.slotLabel || '') || undefined,
      tableId: String(record.tableId || '') || undefined,
      previewUrl,
      sourceKey,
      markdown
    });
  });
  // 兼容旧确认数据（无 files 数组）：documents 全部归入当前场景包。
  if (!pkgFiles.length) {
    (dataset.documents || []).forEach(doc => {
      const fileName = doc.fileName || '审核材料';
      pkgFiles.push({
        fileId: doc.fileId || fileName,
        fileName,
        markdown: typeof doc.rawMarkdown === 'string' ? doc.rawMarkdown : '',
        previewUrl: doc.previewUrl,
        sourceKey: doc.sourceKey
      });
    });
  }
  if (!pkgFiles.length) return [];
  // 当前场景包：packageId 按 target+scene 识别（独立于 slotId），包内保留该场景全部 slot 文件。
  return [{
    packageId: `audit:${scene}`,
    label: String(dataset.packageLabel || '').trim() || SCENARIOS[scene].name,
    files: pkgFiles,
    fileCount: pkgFiles.length,
    index: 0
  }];
}

function loadConfirmedMaterials(): void {
  const dataset = loadReviewDataset('audit');
  auditDataset.value = dataset;
  uploadedFiles.value = datasetToFiles(dataset);
  pendingDocText.value = '';
  panelReady.value = false;
  panelPushedSignature = '';
  panelEpoch.value += 1; // 触发审阅面板重新挂载并载入材料
}

function goUpload(): void {
  location.hash = `#/upload-review?target=audit&scene=${currentScene.value}`;
}

/* ---------- 审核依据（知识库在机器人配置页统一管理，此处只读消费） ---------- */
let checklist: ChecklistGroup[] = [];

/** 从配置页读取已人工确认的审核要点清单；未配置时回退内置场景模板。 */
function refreshChecklist(): void {
  checklist = loadConfirmedChecklist('audit');
  const total = checklist.reduce((sum, group) => sum + group.rules.length, 0);
  const docs = [...new Set(checklist.flatMap(group => group.rules.map(rule => rule.docName)))];
  checklistSummary.value = total
    ? `已确认 ${total} 项审核要点 · ${docs.length} 部制度`
    : '未配置要点清单 · 使用内置模板';
}

function currentRuleFile(): string {
  const docs = [...new Set(checklist.flatMap(group => group.rules.map(rule => rule.docName)))];
  return docs.length ? docs.join('；') : SCENARIOS[currentScene.value].ruleFile;
}

/** 制度原文：优先取配置页已确认清单的条款原文，回退场景内置原文。 */
function currentRuleText(): string {
  if (!checklist.length) return SCENARIOS[currentScene.value].ruleText;
  const byDoc = new Map<string, ChecklistRule[]>();
  checklist.flatMap(group => group.rules).forEach(rule => {
    const list = byDoc.get(rule.docName) || [];
    list.push(rule);
    byDoc.set(rule.docName, list);
  });
  return [...byDoc.entries()]
    .map(([doc, rules]) => `${doc}\n${rules.map(rule => `${rule.article}　${rule.text}`).join('\n')}`)
    .join('\n\n');
}

function renderBasis(): void {
  refreshChecklist();
  ruleName.value = currentRuleFile();
}

function openRule(): void {
  ruleModalTitle.value = `制度文件原文 · ${currentRuleFile()}`;
  ruleDoc.value = currentRuleText();
  modalOpen.rule = true;
}

/** 在已确认清单中按「制度名 + 条款号」定位规则。 */
function findChecklistRule(ruleName: string, ruleRef?: string): ChecklistRule | undefined {
  const all = checklist.flatMap(group => group.rules);
  return all.find(rule => {
    const docHit = rule.docName.includes(ruleName) || ruleName.includes(rule.docName.replace(/[《》]/g, ''));
    const refHit = !ruleRef || ruleRef.includes(rule.article);
    return docHit && refHit;
  });
}

/** A-05 从结论卡的触发规则名打开对应制度原文（优先查已确认清单）。 */
function openRuleByName(ruleName: string, ruleRef?: string): void {
  const rule = findChecklistRule(ruleName, ruleRef);
  if (rule) {
    ruleModalTitle.value = `制度原文 · ${rule.docName}`;
    ruleDoc.value = `${rule.docName}\n${rule.article}　${rule.text}`;
  } else {
    ruleModalTitle.value = `制度原文 · 《${ruleName}》`;
    ruleDoc.value = ruleRef && ruleRef.trim()
      ? `《${ruleName}》相关条款\n\n${ruleRef.trim()}\n\n（完整制度原文以管理员维护的全文为准，可回到「审核依据」查看）`
      : currentRuleText();
  }
  modalOpen.rule = true;
}
function openTpl(): void {
  const sc = SCENARIOS[currentScene.value];
  tplModalTitle.value = '审核清单 · 材料与规则要点';
  tplMaterials.value = sc.materials.map(m => `${m.name}（${m.req} · ${m.fmt}）`);
  tplRules.value = checklist.length
    ? checklist.map(g => `${g.group}（${g.rules.length} 条）`)
    : sc.verdicts.map(g => `${g.title}（${g.items.length} 条）`);
  modalOpen.tpl = true;
}
function closeModal(key: keyof typeof modalOpen): void { modalOpen[key] = false; }

/* ---------- Step2 审批意见（UploadReviewPanel 同窗口宿主） ---------- */
/* R2 场景壳：内嵌审阅能力（R0 ReviewFeatures 局部覆盖，embedded 预设之上仅开启当前包内文件导航）。 */
const auditReviewFeatures: Partial<ReviewFeatures> = { showFileNav: true };

/**
 * R2 当前审阅上下文：只注入当前场景当前包（currentPackage，从确认数据恢复 slot 归属），
 * Review 不再从全局 reviewFiles 推断并展示整个场景的全部资料包；
 * 切换场景时 currentScene 变化 → reviewContext 重算，面板随 key 重挂并重置包。
 */
const reviewContext = computed<ReviewContext | null>(() => {
  const pkg = currentPackage.value;
  if (!pkg) return null;
  return buildReviewContext({
    target: 'audit',
    scene: currentScene.value,
    mode: 'embedded',
    package: pkg,
    features: auditReviewFeatures
  });
});

/** R2：把当前包文件转成 legacy source（保留 slot 归属与真实 URL/内容），content 模式只加载当前包文件。 */
function reviewFileToSource(file: ReviewPackageFile): UploadReviewSourceInput {
  const markdown = typeof file.markdown === 'string' ? file.markdown : '';
  const previewUrl = typeof file.previewUrl === 'string' ? file.previewUrl : '';
  const sourceKey = typeof file.sourceKey === 'string' ? file.sourceKey : '';
  const base = (file.fileName || '审核材料').replace(/\.[^.]+$/, '') || '审核材料';
  // 图片/无 markdown 但携带真实 URL 的文件：用 URL 构造图片 Markdown，保证真实方案进入预览
  // （安全的 blob/object URL 与已上传 URL 都能渲染；不引入 fixture/demo 分支）。
  const isImage = /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.fileName || '');
  const effectiveMarkdown = markdown || (isImage && previewUrl ? `![${file.fileName}](${previewUrl})` : '');
  const fileObj = markRaw(new File([effectiveMarkdown], `${base}.md`, { type: 'text/markdown; charset=utf-8' }));
  return {
    file: fileObj,
    uploadId: file.uploadId,
    slotId: file.slotId,
    slotIndex: file.slotIndex,
    slotLabel: file.slotLabel,
    tableId: file.tableId,
    previewUrl,
    sourceKey,
    markdown: effectiveMarkdown,
    content: effectiveMarkdown
  };
}

/** 当前包文件（仅当前场景当前包；包外文件不进入审阅链路）。 */
function currentPackageSources(): UploadReviewSourceInput[] {
  const pkg = currentPackage.value;
  if (!pkg) return [];
  return pkg.files.map(reviewFileToSource);
}

function pushFilesToPanel(): void {
  const panel = reviewPanel.value;
  if (!panel || !panelReady.value) return;
  const sources = currentPackageSources();
  // 内容签名去重：同一文件集只推一次；只有真实文件才能进入审核链路。
  const signature = sources.length ? `pkg:${sources.length}:${sources[0]?.file?.name || ''}` : 'empty';
  if (panelPushedSignature === signature) return;
  panelPushedSignature = signature;
  if (sources.length) {
    try {
      panel.loadFiles(sources);
    } catch (error) {
      console.error('[AuditView] 向审阅面板传递文件失败：', error);
      toast('文件无法传递到审阅面板，请重新选择文件后重试');
    }
  }
}

function onReviewPanelReady(): void {
  panelReady.value = true;
  renderOverall();
  pushFilesToPanel();
  if (pendingFocusText) {
    requestFocusText(pendingFocusText);
    pendingFocusText = '';
  }
}

function requestFocusText(text: string): void {
  const panel = reviewPanel.value;
  if (!panel || !panelReady.value) {
    pendingFocusText = text;
    return;
  }
  if (!panel.focusText(text)) {
    toast('当前上传材料中未定位到该结论原文，请核对材料或转人工复核');
  }
}

function invalidateAuditConfirmation(): void {
  session.invalidate();
}

function restoreAuditConfirmation(documentId: string, fileName: string, showToast = false): boolean {
  if (!session.restore(documentId, fileName, showToast)) return false;
  const saved = session.confirmation.value;
  if (!saved) return false;
  conclusions.value = saved.conclusions.map(conclusion => ({ ...conclusion }));
  if (overallText.value) overallText.value.textContent = saved.overall;
  actionLabel.value = '审核已确认 · 可导出';
  actionChip.value?.classList.remove('is-refer', 'is-return');
  actionChip.value?.classList.add('is-approve');
  return true;
}

function renderOverall(): void {
  // AI 审批运行中或已识别出结论时，不覆盖当前审批状态：
  // 面板重挂（如场景切换后重挂）触发的 ready 不得把运行中的 AI 状态/已生成结论清回占位文案。
  if (aiReviewRunning.value || conclusions.value.length) return;
  invalidateAuditConfirmation();
  overallDirty.value = false;
  actionLabel.value = '待上传材料';
  actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
  if (overallText.value) overallText.value.textContent = '待上传材料并完成 AI 审批后生成总体意见。';
}
function enableOverallEdit(): void {
  if (!overallText.value) return;
  overallText.value.contentEditable = 'true';
  overallText.value.focus();
  toast('总体审批意见编辑中，点击空白处完成');
}
function disableOverallEdit(): void {
  if (overallText.value?.contentEditable === 'true') {
    overallText.value.contentEditable = 'false';
    const edited = overallText.value.textContent?.trim() || '';
    overallDirty.value = Boolean(edited && edited !== '待上传材料并完成 AI 审批后生成总体意见。');
    invalidateAuditConfirmation();
    toast('总体审批意见已修改，请重新确认审核结论');
  }
}

/* ---------- 结论卡交互 ---------- */
function onCcListClick(event: Event): void {
  const target = event.target as Element | null;
  const delBtn = target?.closest('[data-del]') as HTMLElement | null;
  if (delBtn) {
    event.stopPropagation();
    const deleted = conclusions.value.find(c => c.id === delBtn.dataset.del);
    if (deleted?.manual && deleted.remarkId) {
      reviewPanel.value?.removeRemark(deleted.remarkId);
    }
    conclusions.value = conclusions.value.filter(c => c.id !== delBtn.dataset.del);
    invalidateAuditConfirmation();
    removeAiCard(delBtn.dataset.del || '');
    toast('该条结论已删除');
    return;
  }
  const card = target?.closest('.conclusion-card') as HTMLElement | null;
  if (!card) return;
  document.querySelectorAll('.conclusion-card.is-active').forEach(el => el.classList.remove('is-active'));
  card.classList.add('is-active');
  const quote = card.dataset.quote;
  if (quote) requestFocusText(quote);
  else toast('该条为人工批注，原文位置请在左侧批注栏中查看');
}
/* ---------- 审阅面板事件（原 audit bridge 消息 → Vue 事件） ---------- */
function onRemarkAdded(msg: UploadReviewRemarkPayload): void {
  const remarkId = msg.remarkId || `remark-${Date.now()}`;
  const existing = conclusions.value.find(item => item.manual && item.remarkId === remarkId);
  const manualConclusion: AuditConclusion = {
    id: existing?.id || `cc-m-${Date.now()}`,
    remarkId,
    type: '人工批注',
    desc: msg.note || '（批注内容为空）',
    status: 'warn',
    explanation: cleanExplanation(msg.note || '（批注内容为空）'),
    ref: msg.quote ? `原文选区：「${msg.quote}」` : '',
    quote: msg.quote || '',
    manual: true
  };
  if (existing) Object.assign(existing, manualConclusion);
  else conclusions.value.unshift(manualConclusion);
  invalidateAuditConfirmation();
  toast('原文批注已同步为「人工批注」结论卡');
}

function onRemarkRemoved(msg: { remarkId: string; quote: string }): void {
  const idx = conclusions.value.findIndex(c => c.manual && (
    (msg.remarkId && c.remarkId === msg.remarkId)
    || (!msg.remarkId && msg.quote && c.quote === msg.quote)
  ));
  if (idx >= 0) {
    conclusions.value.splice(idx, 1);
    invalidateAuditConfirmation();
    toast('对应人工批注卡已同步移除，请重新确认审核结论');
  }
}

function onAlignDone(msg: UploadReviewAlignPayload): void {
  alignRunning.value = false;
  if (alignTimeoutTimer) clearTimeout(alignTimeoutTimer);
  alignTimeoutTimer = undefined;
  toast(msg.summary || (msg.ok ? 'AI 辅助对齐已完成' : 'AI 辅助对齐失败'));
}

/* ---------- AI 辅助对齐 ---------- */
const alignRunning = ref(false);
let alignTimeoutTimer: ReturnType<typeof setTimeout> | undefined;
function runAlign() {
  if (alignRunning.value) return;
  if (!panelReady.value) {
    toast('请先上传材料并完成解析（进入审批意见页）');
    return;
  }
  alignRunning.value = true;
  if (alignTimeoutTimer) clearTimeout(alignTimeoutTimer);
  alignTimeoutTimer = setTimeout(() => {
    if (alignRunning.value) {
      alignRunning.value = false;
      toast('AI 辅助对齐超时，请确认审阅页已就绪后重试');
    }
    alignTimeoutTimer = undefined;
  }, 90000);
  reviewPanel.value?.runAutoAlign().finally(() => {
    alignRunning.value = false;
    if (alignTimeoutTimer) clearTimeout(alignTimeoutTimer);
    alignTimeoutTimer = undefined;
  });
}

/* ---------- AI 辅助审批（编排下沉 composables/audit/useAuditAiReview） ---------- */
const {
  aiReviewRunning,
  runAiReview,
  cancel: cancelAuditReview,
  removeAiCard,
  getPendingDocument
} = useAuditAiReview({
  conclusions,
  toast,
  panelReady,
  getPanel: () => reviewPanel.value,
  actionLabel,
  actionChip,
  overallText,
  pendingDocText,
  invalidateAuditConfirmation,
  restoreAuditConfirmation,
  requestFocusText,
  getChecklist: () => checklist
});

/* ================= I7 层级轨道（ScopeRails 公共组件） ================= */
/** k1 顶部栏状态：场景(segment) / 四步流程(steps) / 材料(chips 多选)。 */
const FLOW_STEPS: Array<{ key: string; label: string }> = [
  { key: 'receive', label: '材料接收' },
  { key: 'extract', label: '要素提取' },
  { key: 'check', label: '规则校验' },
  { key: 'opinion', label: '意见生成' }
];
const railActive = ref<ActiveMap>({ scene: currentScene.value, flow: 'receive', material: [] });
const railTools = { backTop: true };

function currentStage(): number {
  if (auditConfirmed.value) return 4;
  if (aiReviewRunning.value) return 2;
  if (alignRunning.value) return 1;
  if (conclusions.value.length) return 3;
  if (panelReady.value) return 1;
  return 0;
}
const stepsStates = computed<Array<'done' | 'active' | 'todo'>>(() => {
  const stage = currentStage();
  return FLOW_STEPS.map((_, index) => index < stage ? 'done' : index === stage ? 'active' : 'todo');
});
const riskCount = computed(() => groupedConclusions.value.risks.length);

/** 当前场景单份材料 + 白名单（开户）+ 制度依据 → 孙层 chips 参数。 */
const materialChips = computed<RailsItem[]>(() => {
  const sc = SCENARIOS[currentScene.value];
  const items: RailsItem[] = sc.materials.map(material => ({
    key: `mat-${material.name}`,
    label: material.name,
    tooltip: `${material.req} · ${material.fmt}`
  }));
  if (currentScene.value === 'open') {
    items.push({
      key: 'whitelist',
      label: '合作银行白名单',
      tooltip: '集团合作银行白名单：名单内银行可简化开户审批，名单外须报集团总部审批'
    });
  }
  items.push({ key: 'rule', label: '制度依据', tooltip: ruleName.value });
  return items;
});

/** k1 顶部栏三层：场景 segment / 四步 steps / 材料 chips。 */
const railLevels = computed<RailsLevel[]>(() => {
  const levels: RailsLevel[] = [
    { key: 'scene', mode: 'segment', label: '审核场景', defaultItem: currentScene.value, items: sceneItems },
    {
      key: 'flow', mode: 'steps', label: '流程',
      items: FLOW_STEPS.map((step, index) => ({
        ...step,
        state: stepsStates.value[index],
        badge: step.key === 'check' && riskCount.value > 0 ? riskCount.value : undefined
      }))
    }
  ];
  if (uploadedFiles.value.length) {
    levels.push({ key: 'material', mode: 'chips', param: true, label: '参数', items: materialChips.value });
  }
  return levels;
});

/** 轨道事件 → 页面驱动：场景切换走既有 switchScene（含孙层复位）；材料参数选中 → 原文定位。 */
function onRailChange({ levelKey, itemKey, activeMap }: RailsChangePayload): void {
  if (levelKey === 'scene') {
    switchScene(itemKey, true);
    return;
  }
  if (levelKey === 'material') {
    const selected = (activeMap.material as string[]) || [];
    if (selected.includes(itemKey)) focusMaterial(itemKey);
  }
}

/** 孙层材料/白名单/制度依据：选中时定位原文或打开依据弹层。 */
function focusMaterial(key: string): void {
  if (!panelReady.value) {
    toast('材料就绪后才能定位原文，请先确认材料并等待解析完成');
    return;
  }
  if (key === 'whitelist') {
    requestFocusText('白名单');
    return;
  }
  if (key === 'rule') {
    openRule();
    return;
  }
  const material = SCENARIOS[currentScene.value].materials.find(item => `mat-${item.name}` === key);
  if (!material) return;
  const keyword = material.name.replace(/（[^）]*）|\([^)]*\)/g, '').trim().slice(0, 12);
  requestFocusText(keyword);
}

/* ================= I7 快照区三态（SnapshotCapsule，audit.md §4.3） ================= */
/** 总体意见被人工编辑过（与默认占位不同）→ 未确认草稿 dirty 信号。 */
const overallDirty = ref(false);
const reviewDirty = computed(() => !auditConfirmed.value && (conclusions.value.length > 0 || overallDirty.value));

const snapshotStatus = computed<SnapshotStatus>(() => {
  if (aiReviewRunning.value || alignRunning.value) return 'computing';
  if (auditConfirmed.value) return 'saved';
  if (reviewDirty.value) return 'dirty';
  return 'info';
});
const snapshotText = computed(() => {
  if (aiReviewRunning.value) return 'AI 审批中';
  if (alignRunning.value) return 'AI 对齐中';
  if (auditConfirmed.value) return '已确认快照';
  if (reviewDirty.value) return '未保存修改';
  return uploadedFiles.value.length ? '材料已就绪 · 待审核' : '待上传材料';
});
const snapshotDetail = computed(() => {
  if (auditConfirmed.value && confirmedAudit.value?.confirmedAt) {
    return `确认于 ${formatSnapshotTime(confirmedAudit.value.confirmedAt)}`;
  }
  if (aiReviewRunning.value && conclusions.value.length) return `已识别 ${conclusions.value.length} 项`;
  return '';
});

/** 确认快照时间戳 → 'MM-DD HH:MM'（tabular 排版由组件承担）。 */
function formatSnapshotTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function confirmAuditDraft(): void {
  if (auditConfirmed.value) return;
  const sectionResult = reviewPanel.value?.getDocumentSections();
  const textResult = reviewPanel.value?.getDocumentText();
  if (textResult?.text) pendingDocText.value = textResult.text;
  // 文档标识优先取审阅面板当前状态，回退到 AI 编排内部记录的上次审批文档。
  const pending = getPendingDocument();
  const documentId = sectionResult?.documentId || pending.documentId || '';
  const fileName = sectionResult?.fileName || pending.fileName || '';
  const overall = overallText.value?.textContent || '';
  const draft = {
    documentId,
    fileName,
    documentReady: Boolean(sectionResult?.ready || panelReady.value)
      && Boolean(pendingDocText.value || sectionResult?.sections?.length),
    conclusions: conclusions.value,
    overall,
    reportHtml: buildReportHtml(
      SCENARIOS[currentScene.value],
      reportParas(pendingDocText.value, []),
      exportAnnotations(conclusions.value),
      overall
    )
  };
  const validation = validateAuditReviewDraft({ scene: currentScene.value, ...draft });
  if (!validation.ok) {
    toast(validation.message);
    return;
  }
  try {
    session.confirm(draft);
    actionLabel.value = '审核已确认 · 可导出';
    actionChip.value?.classList.remove('is-refer', 'is-return');
    actionChip.value?.classList.add('is-approve');
    toast('审核结论已确认，后续导出使用本次确认快照');
  } catch (error) {
    toast(`审核确认失败：${error instanceof Error ? error.message : String(error)}`);
  }
}

/* ---------- Step3 一键导出（下沉 utils/audit-report-export） ---------- */
const { exportWord, exportPdf } = createAuditReportExport({
  reportPreview,
  confirmed: auditConfirmed,
  confirmation: confirmedAudit,
  currentScene,
  pendingDocText,
  toast
});

function restart(): void {
  cancelAuditReview();
  session.clear();
  invalidateAuditConfirmation();
  conclusions.value = [];
  // I7：重审时孙层材料参数清空
  railActive.value = { ...railActive.value, flow: 'receive', material: [] };
  actionLabel.value = '待上传材料';
  actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
  pendingFocusText = '';
  renderBasis();
  loadConfirmedMaterials(); // 重新读取统一入口确认的材料并重挂审阅面板
  toast('已重置本次审核，材料已重新载入');
}

/* ---------- 场景切换 ---------- */
function switchScene(scene: string, byUser: boolean): void {
  if (!isAuditSceneKey(scene)) return;
  cancelAuditReview();
  currentScene.value = scene;
  // I7：父层切换 → 孙层材料参数清空（随 @change 一并下发）
  railActive.value = { scene, material: [] };
  try { localStorage.setItem(SCENE_KEY, scene); } catch { /* 存储不可用时保留内存态 */ }
  pendingDocText.value = '';
  panelReady.value = false;
  panelPushedSignature = '';
  pendingFocusText = '';
  conclusions.value = [];
  invalidateAuditConfirmation();
  actionLabel.value = '待上传材料';
  actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
  renderBasis();
  if (byUser) toast(`已手动调整申请类型：${SCENARIOS[currentScene.value].name}，重新匹配审核模板`);
}

/* ---------- 机器人 ---------- */
let cancelBotSchedule = () => {};

const auditBot = useAgentBot({
  botKey: 'audit',
  root: botRoot,
  autoMount: false,
  getConfig: () => v2BotConfigs.audit,
  buildConfig: (baseConfig) => ({
    ...baseConfig,
    // 每次提问时重新组装，保证机器人看到当前材料和人工复核结果。
    variables: () => ({ ...buildAuditAiContext({
      scene: currentScene.value,
      step: uploadedFiles.value.length ? 1 : 0,
      fileNames: uploadedFiles.value.map(file => file.name),
      conclusions: conclusions.value.map(conclusion => ({
        type: conclusion.type,
        status: conclusion.status,
        desc: conclusion.desc,
        manual: conclusion.manual
      })),
      documentReady: panelReady.value && Boolean(pendingDocText.value),
      confirmed: auditConfirmed.value
    }) }),
    quickActions: [
      ...(baseConfig.quickActions || []),
      { label: '📖 页面引导', type: 'local', action: 'replayTour' }
    ]
  }),
  actions: {
    replayTour: () => '已为你重新打开页面引导。'
  },
  getContext: () => ({
    scene: currentScene.value,
    step: uploadedFiles.value.length ? 1 : 0,
    fileNames: uploadedFiles.value.map(file => file.name),
    conclusions: conclusions.value.map(conclusion => ({
      type: conclusion.type,
      status: conclusion.status,
      desc: conclusion.desc,
      manual: conclusion.manual
    })),
    documentReady: panelReady.value && Boolean(pendingDocText.value),
    confirmed: auditConfirmed.value
  }),
  onError: (error) => console.error('[AuditView] 机器人挂载失败：', error)
});

/* ---------- 初始化 ---------- */
onMounted(() => {
  document.title = '方案预审 · 财资智能体';
  // 初始场景已经在 setup 阶段恢复；此处只初始化展示，避免在子组件 ready 后再次清空 panelReady。
  renderBasis();
  loadConfirmedMaterials();
  const scheduleBotMount = () => {
    cancelBotSchedule = () => {};
    void auditBot.mount();
  };
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const frameId = window.requestAnimationFrame(() => {
    timerId = setTimeout(scheduleBotMount, 300);
  });
  cancelBotSchedule = () => {
    window.cancelAnimationFrame(frameId);
    if (timerId !== undefined) clearTimeout(timerId);
  };
  requestAnimationFrame(() => { revealed.value = true; });
});

onBeforeUnmount(() => {
  cancelBotSchedule();
  cancelBotSchedule = () => {};
  if (alignTimeoutTimer) clearTimeout(alignTimeoutTimer);
  cancelAuditReview();
});
</script>
