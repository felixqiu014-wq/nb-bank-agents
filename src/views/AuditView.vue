<template>
  <div class="audit-page">
    <!-- 标尺导航 -->
    <AgentRail active="audit" variant="audit" />

    <main class="stage">
      <div class="title-band" data-reveal :class="{ in: revealed }" style="--i:0">
        <div class="agent-title-stack audit-title-stack">
          <div class="agent-heading-row">
            <AgentBackButton />
            <h1 class="display">申请辅助审核智能体</h1>
          </div>
          <!-- 客户意见：各类申请材料入口放在智能体标题下方，一眼可见 -->
          <div class="scene-entry">
            <div class="mode-segment">
              <button v-for="(sc, key) in SCENARIOS" :key="key" type="button" :class="{ active: currentScene === key }" @click="switchScene(key, true)">{{ sc.name }}</button>
            </div>
          </div>
        </div>
      </div>

      <section class="main-flow" data-reveal :class="{ in: revealed }" style="--i:1">
        <!-- 未上传材料：引导去统一上传入口 -->
        <section v-if="!uploadedFiles.length" class="panel">
          <div class="panel-pad">
            <div class="audit-empty">
              <span class="ae-icon">⇪</span>
              <p>尚未上传审核材料</p>
              <span class="ae-sub">审核材料经统一上传入口接收（与融资管理等智能体一致），确认后回到本页执行规则校验与审批意见生成。</span>
              <button class="primary-btn" type="button" @click="goUpload">去上传材料 →</button>
            </div>
          </div>
        </section>

        <!-- ============ Step2 审批意见 ============ -->
        <section v-else class="panel">
          <div class="panel-head">
            <div class="panel-head-title">
              <h2>审批意见</h2>
              <button class="basis-toggle" type="button" :class="{ open: modalOpen.basis }" :aria-expanded="modalOpen.basis" @click="openBasis">
                <span class="bt-mark">⚖</span>审核依据<i class="bt-caret">▾</i>
              </button>
            </div>
            <div class="export-actions">
              <button class="ghost-btn" type="button" :title="wideReview ? '恢复双栏布局' : '正文占满全宽，结论收为底部横排'" @click="wideReview = !wideReview">{{ wideReview ? '退出宽屏' : '宽屏审阅' }}</button>
              <button class="soft-btn" type="button" title="调用上传审阅页的 AI 辅助对齐：表格字段归一 / 文档要素抽取" :disabled="alignRunning" @click="runAlign">{{ alignRunning ? '对齐中…' : 'AI 辅助对齐' }}</button>
              <button class="soft-btn" type="button" title="调用合同审批审核工作流，按 Section 识别合同要素并生成审批结论卡" :disabled="aiReviewRunning" @click="runAiReview">{{ aiReviewRunning ? 'AI 审批中…' : 'AI 辅助审批' }}</button>
              <button class="soft-btn" type="button" :disabled="auditConfirmed || !panelReady || !conclusions.length" @click="confirmAuditDraft">{{ auditConfirmed ? '审核已确认' : '确认审核结论' }}</button>
              <button class="ghost-btn" type="button" @click="restart">再审一份</button>
            </div>
          </div>

          <div class="panel-pad">
            <!-- 顶部：总体审批意见 -->
            <div class="overall-band">
              <span ref="actionChip" class="ob-chip">{{ actionLabel }}</span>
              <div class="ob-text" ref="overallText" title="双击可编辑" @dblclick="enableOverallEdit" @focusout="disableOverallEdit"></div>
            </div>
            <div class="opinion-grid" :class="{ 'is-wide': wideReview }">
              <!-- 左：原文件（内嵌文件上传与审阅页，复用其解析 / 高亮 / 批注能力） -->
              <div>
                <div class="doc-frame-wrap">
                  <UploadReviewPanel
                    ref="reviewPanel"
                    class="audit-review-panel"
                    target="audit"
                    :scene="currentScene"
                    :embedded="true"
                    mode="inline"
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
                <div class="cc-list" @click="onCcListClick">
                  <template v-if="groupedConclusions.risks.length">
                    <div class="cc-group cc-group-risk"><span>存疑 / 不通过</span><i>{{ groupedConclusions.risks.length }}</i></div>
                    <div v-for="c in groupedConclusions.risks" :key="c.id" class="conclusion-card" :data-id="c.id" :data-quote="c.quote || ''" tabindex="0">
                      <div class="cc-top">
                        <span class="cc-type" :class="{ 'is-manual': c.manual }">{{ c.manual ? '人工批注' : c.type }}</span>
                        <span class="cc-status" :class="ccStatusMeta[c.manual ? 'manual' : c.status].cls">{{ ccStatusMeta[c.manual ? 'manual' : c.status].text }}</span>
                        <button class="cc-del" :data-del="c.id" type="button" title="删除该条结论" aria-label="删除">×</button>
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
                        <button class="cc-del" :data-del="c.id" type="button" title="删除该条结论" aria-label="删除">×</button>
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
                <div v-if="!conclusions.length" class="cc-empty">点击「AI 辅助审批」生成结论，或在左侧原文中选中文字添加人工批注</div>
              </div>
            </div>
          </div>
        </section>

        <!-- 导出渲染宿主（隐藏，供 Word/PDF 导出读取） -->
        <div class="report-preview" ref="reportPreview" hidden></div>
      </section>
    </main>

    <!-- 审核依据弹层，仅提供业务人员可用的查看入口 -->
    <div
      v-if="modalOpen.basis"
      class="basis-modal-layer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="basis-modal-title"
      @click.self="closeModal('basis')"
    >
      <section class="basis-modal-panel">
        <header class="basis-modal-head">
          <div>
            <span>当前审批口径</span>
            <h2 id="basis-modal-title">审核依据</h2>
            <p>查看本次审批使用的知识库要点与制度文件</p>
          </div>
          <button class="basis-modal-close" type="button" aria-label="关闭审核依据" @click="closeModal('basis')">×</button>
        </header>
        <div class="basis-modal-body">
          <div class="basis-modal-item">
            <div>
              <div class="bi-label">知识库要点</div>
              <div class="bi-name">{{ checklistSummary }}</div>
            </div>
            <button class="ghost-btn" type="button" @click="openTpl">查看清单</button>
          </div>
          <div class="basis-modal-item">
            <div>
              <div class="bi-label">制度文件</div>
              <div class="bi-name">{{ ruleName }}</div>
            </div>
            <button class="ghost-btn" type="button" @click="openRule">查看原文</button>
          </div>
        </div>
      </section>
    </div>

    <!-- 制度原文弹层 -->
    <div v-if="modalOpen.rule" class="tpl-layer" role="dialog" aria-modal="true" @click.self="closeModal('rule')">
      <div class="tpl-modal">
        <header>
          <div><h2>{{ ruleModalTitle }}</h2></div>
          <button class="ghost-btn" type="button" @click="closeModal('rule')">关闭</button>
        </header>
        <div class="tpl-body"><article class="rule-doc">{{ ruleDoc }}</article></div>
      </div>
    </div>

    <!-- 审核模板弹层 -->
    <div v-if="modalOpen.tpl" class="tpl-layer" role="dialog" aria-modal="true" @click.self="closeModal('tpl')">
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
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, reactive, ref, markRaw, toRaw } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import ToastNotice from '../components/ToastNotice.vue';
import type {
  UploadReviewAlignPayload,
  UploadReviewRemarkPayload
} from '../components/upload-review/UploadReviewPanel.vue';
import { useAgentBot } from '../composables/useAgentBot';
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
  collectAuditItems,
  exportAnnotations,
  reportParas,
  buildReportHtml
} from '../services/audit/audit-domain';
import { buildAuditAiContext } from '../services/audit/audit-ai-context';
import { validateAuditReviewDraft } from '../services/audit/audit-review-session';
import { useAuditReviewSession } from '../composables/audit/useAuditReviewSession';
import { sanitizeDomTemplateHtml, sanitizeTableSectionHtml } from '../utils/html';

// 审阅内核只在进入「审批意见」步骤后加载，审核首页的材料上传首屏无需承担这部分体积。
const UploadReviewPanel = defineAsyncComponent(() => import('../components/upload-review/UploadReviewPanel.vue'));

const SCENE_KEY = 'audit_scene_v1';
interface UploadReviewPanelApi {
  loadFiles: (files: File[]) => unknown;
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

function isAuditSceneKey(value: string): value is AuditSceneKey {
  return value in SCENARIOS;
}

/* ---------- toast ---------- */
const toastController = useToast();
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

const DEMO_DATASET_KEY = 'bon_review_confirmed_dataset_v2_audit';
const isDemoRequested = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('demo') === '1';

function primeAuditFixture(): void {
  if (!isDemoRequested()) return;
  try {
    const request = new XMLHttpRequest();
    request.open('GET', '/tests/fixtures/audit/standard-dataset.json', false);
    request.send();
    if (request.status === 200) localStorage.setItem(DEMO_DATASET_KEY, request.responseText);
  } catch (error) {
    console.error('[AuditView] 演示材料加载失败：', error);
  }
}

primeAuditFixture();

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
let pendingDocText = '';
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
const modalOpen = reactive({ basis: false, rule: false, tpl: false });
/* 宽屏审阅：正文占满全宽，结论列收为底部横排 */
const wideReview = ref(false);

const overallText = ref<HTMLElement | null>(null);
const actionChip = ref<HTMLElement | null>(null);
const actionLabel = ref('待上传材料');
const reviewPanel = ref<UploadReviewPanelApi | null>(null);
const reportPreview = ref<HTMLElement | null>(null);
const botRoot = ref<HTMLElement | null>(null);

/* ---------- 工具 ---------- */
function escapeHtml(s: unknown): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
function cleanExplanation(value: unknown): string {
  return String(value ?? '').replace(/^审核说明\s*[：:]\s*/, '').trim();
}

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

function loadConfirmedMaterials(): void {
  const dataset = loadReviewDataset('audit');
  uploadedFiles.value = datasetToFiles(dataset);
  pendingDocText = '';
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

function openBasis(): void {
  renderBasis();
  modalOpen.basis = true;
}

function openRule(): void {
  modalOpen.basis = false;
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
  modalOpen.basis = false;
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
  modalOpen.basis = false;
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
function getFilesForPanel(): File[] {
  // ref 会把数组和 File 包装成 Vue Proxy，统一还原为原生 File 再传给审阅内核。
  return Array.from(toRaw(uploadedFiles.value), file => toRaw(file));
}

function pushFilesToPanel(): void {
  const panel = reviewPanel.value;
  if (!panel || !panelReady.value) return;
  const files = getFilesForPanel();
  // 内容签名去重：同一文件集只推一次；只有真实文件才能进入审核链路。
  const signature = files.length ? `files:${files.length}:${files[0]?.name || ''}` : 'empty';
  if (panelPushedSignature === signature) return;
  panelPushedSignature = signature;
  if (files.length) {
    try {
      panel.loadFiles(files);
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
  invalidateAuditConfirmation();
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
    aiCards = aiCards.filter(c => c.id !== delBtn.dataset.del);
    aiManualCards = aiManualCards.filter(c => c.id !== delBtn.dataset.del);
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

/* ---------- AI 辅助审批 ---------- */
const aiReviewRunning = ref(false);
let auditAbortController: AbortController | null = null;
let auditReviewRunId = 0;
let pendingAuditDocId = '';
let pendingAuditFileName = '';
let aiCards: AuditConclusion[] = [];
let aiSeenItems = new Set<string>();
let aiSeq = 0;
let aiParseTimer: ReturnType<typeof setTimeout> | undefined;
let aiCurrentAnswer = '';
let aiFocusedFirst = false;
let aiManualCards: AuditConclusion[] = [];

/* ---------- L1 联动：AI 结论按已确认要点清单标注触发规则 ---------- */
const checklistCursor = new Map<string, number>();

/** 结论归入清单大类，按轮询顺序标注可点击的制度规则（demo 级启发式，无真实请求）。 */
function annotateWithChecklist(): void {
  if (!checklist.length) return;
  checklistCursor.clear();
  aiCards.forEach(card => {
    if (card.ruleName) return;
    const group = matchChecklistGroup(card.type);
    const rules = group.rules;
    const index = (checklistCursor.get(group.group) || 0) % rules.length;
    checklistCursor.set(group.group, index + 1);
    const rule = rules[index];
    if (rule) {
      card.ruleName = rule.docName.replace(/[《》]/g, '');
      card.ruleRef = `${rule.article}　${rule.text}`;
    }
  });
}

function matchChecklistGroup(type: string): ChecklistGroup {
  return checklist.find(group => group.group === type)
    || checklist.find(group => group.group.includes(type) || type.includes(group.group))
    || checklist[0];
}

function scheduleAiIncrementalParse(): void {
  if (aiParseTimer) return;
  aiParseTimer = setTimeout(() => {
    aiParseTimer = undefined;
    const items = collectAuditItems(aiCurrentAnswer);
    let added = 0;
    for (const item of items) {
      const key = `${item.tag}::${item.values.join('|')}`;
      if (aiSeenItems.has(key)) continue;
      aiSeenItems.add(key);
      const evidence = item.evidence && typeof item.evidence === 'object'
        ? item.evidence as Record<string, unknown>
        : null;
      aiCards.push({
        id: `cc-ai-${Date.now()}-${aiSeq++}`,
        type: item.tag,
        desc: item.values.join('；'),
        explanation: cleanExplanation(item.annotation),
        status: 'warn',
        ref: '',
        quote: typeof evidence?.quote === 'string' ? evidence.quote : item.values[0] || '',
        manual: false,
        ai: true
      });
      added += 1;
    }
    if (added) {
      annotateWithChecklist();
      conclusions.value = [...aiCards, ...aiManualCards];
      const firstCard = aiCards.find(c => c.quote);
      if (firstCard && !aiFocusedFirst) {
        aiFocusedFirst = true;
        document.querySelectorAll('.conclusion-card.is-active').forEach(el => el.classList.remove('is-active'));
        const target = Array.from(document.querySelectorAll<HTMLElement>('.conclusion-card'))
          .find(element => element.dataset.id === firstCard.id);
        if (target) target.classList.add('is-active');
        requestFocusText(firstCard.quote);
      }
      toast(`AI 辅助审批中… 已识别 ${aiCards.length} 项审核要素`);
    }
  }, 200);
}

async function runAuditReviewWithSections(sections: Array<{ sectionId: string; text: string }>): Promise<void> {
  const runId = ++auditReviewRunId;
  invalidateAuditConfirmation();
  aiCards = [];
  aiSeenItems = new Set();
  aiSeq = 0;
  aiParseTimer = undefined;
  aiCurrentAnswer = '';
  aiFocusedFirst = false;
  aiManualCards = conclusions.value.filter(c => c.manual);
  conclusions.value = [...aiManualCards];
  try {
    if (!sections.length) {
      toast('未获取到可审核的文档 Section，请先在上传审阅页完成解析');
      return;
    }
    const { streamAuditReview } = await import('../services/audit/audit-review');
    if (runId !== auditReviewRunId) return;
    toast(`AI 辅助审批中… 共 ${sections.length} 个 Section，结果将分批返回`);
    const payload = { documentId: pendingAuditDocId || '', filename: pendingAuditFileName || '', target: 'audit', sections };
    const controller = new AbortController();
    auditAbortController = controller;
    const answer = await streamAuditReview(payload, (_delta, acc) => {
      if (controller.signal.aborted || runId !== auditReviewRunId) return;
      aiCurrentAnswer = acc;
      scheduleAiIncrementalParse();
    }, controller.signal);
    if (controller.signal.aborted || runId !== auditReviewRunId) return;
    aiCurrentAnswer = answer;
    if (aiParseTimer) clearTimeout(aiParseTimer);
    aiParseTimer = undefined;
    scheduleAiIncrementalParse();
    await new Promise(resolve => setTimeout(resolve, 260));
    if (!aiCards.length) {
      actionLabel.value = '未形成明确结论 · 转人工复核';
      actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
      actionChip.value?.classList.add('is-refer');
      toast('AI 审批完成：未识别到明确审核要素，请补充材料或转人工复核');
      return;
    }
    actionLabel.value = 'AI 已完成 · 待人工确认';
    actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
    actionChip.value?.classList.add('is-refer');
    const overall = overallText.value?.textContent?.trim() || '';
    if ((!overall || overall === '待上传材料并完成 AI 审批后生成总体意见。') && overallText.value) {
      overallText.value.textContent = `AI 已识别 ${aiCards.length} 项审核要素，请逐条复核后确认；存疑项已在右侧结论卡标注。`;
    }
    toast(`AI 辅助审批完成：识别 ${aiCards.length} 项审核要素`);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      actionLabel.value = 'AI 审批失败 · 转人工复核';
      actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
      actionChip.value?.classList.add('is-return');
      toast(`AI 辅助审批失败：${error instanceof Error ? error.message : String(error)}`);
    }
  } finally {
    if (runId === auditReviewRunId) {
      aiReviewRunning.value = false;
      auditAbortController = null;
    }
  }
}

function confirmAuditDraft(): void {
  if (auditConfirmed.value) return;
  const sectionResult = reviewPanel.value?.getDocumentSections();
  const textResult = reviewPanel.value?.getDocumentText();
  if (textResult?.text) pendingDocText = textResult.text;
  const documentId = sectionResult?.documentId || pendingAuditDocId || '';
  const fileName = sectionResult?.fileName || pendingAuditFileName || '';
  const overall = overallText.value?.textContent || '';
  const draft = {
    documentId,
    fileName,
    documentReady: Boolean(sectionResult?.ready || panelReady.value)
      && Boolean(pendingDocText || sectionResult?.sections?.length),
    conclusions: conclusions.value,
    overall,
    reportHtml: buildReportHtml(
      SCENARIOS[currentScene.value],
      reportParas(pendingDocText, []),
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

async function runAiReview(): Promise<void> {
  if (aiReviewRunning.value) return;
  if (!panelReady.value) {
    toast('请先上传合同材料并完成解析（进入审批意见页）');
    return;
  }
  aiReviewRunning.value = true;
  try {
    const result = reviewPanel.value?.getDocumentSections?.();
    if (!result?.ready || !result.sections?.length) {
      toast('未获取到可审核的文档 Section：请先上传合同材料并在审阅页完成解析，稍后再试');
      return;
    }
    pendingAuditDocId = result.documentId || '';
    pendingAuditFileName = result.fileName || '';
    if (!conclusions.value.length
      && restoreAuditConfirmation(pendingAuditDocId, pendingAuditFileName, true)) {
      const textResult = reviewPanel.value?.getDocumentText();
      if (textResult?.text) pendingDocText = textResult.text;
      return;
    }
    await runAuditReviewWithSections(result.sections);
  } catch (error) {
    toast(`AI 辅助审批失败：${error instanceof Error ? error.message : String(error)}`);
  } finally {
    aiReviewRunning.value = false;
  }
}

/* ---------- Step3 一键导出 ---------- */
function renderReportPreview(): void {
  const snapshot = confirmedAudit.value;
  if (!auditConfirmed.value || !snapshot || !reportPreview.value) {
    toast('请先确认审核结论，再进入导出步骤');
    return;
  }
  const sceneKey = isAuditSceneKey(snapshot.scene) ? snapshot.scene : currentScene.value;
  const sc = SCENARIOS[sceneKey];
  if (!snapshot.reportHtml) {
    const paras = reportParas(pendingDocText, []);
    const annotations = exportAnnotations(snapshot.conclusions);
    snapshot.reportHtml = buildReportHtml(sc, paras, annotations, snapshot.overall);
  }
  reportPreview.value.innerHTML = sanitizeDomTemplateHtml(snapshot.reportHtml);
}

function buildWordExportHtml(): string {
  if (!reportPreview.value) return '';
  const clone = reportPreview.value.cloneNode(true) as HTMLElement;
  clone.querySelectorAll<HTMLElement>('.anno-para').forEach((para: HTMLElement) => {
    const text = para.querySelector<HTMLElement>('.ap-text')?.innerHTML || '';
    const bubble = para.querySelector<HTMLElement>('.anno-bubble')?.innerHTML || '';
    const table = document.createElement('table');
    table.setAttribute('class', 'anno-table');
    table.innerHTML = sanitizeTableSectionHtml(`<tr><td class="anno-text">${text}</td><td class="anno-bubble">${bubble}</td></tr>`, 'tbody');
    para.replaceWith(table);
  });
  return `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8">
    <style>
      body { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 12pt; line-height: 2; color: #222735; }
      h1 { font-size: 16pt; text-align: center; } h4 { font-size: 12pt; }
      .rp-meta { text-align: center; color: #707684; font-size: 9pt; }
      .rp-opinion { background: #FFF4E5; padding: 8px 12px; }
      .anno-table { width: 100%; border-collapse: collapse; margin: 6px 0; }
      .anno-table td { vertical-align: top; padding: 4px 6px; }
      .anno-text { border-bottom: 1px dashed #CCCCCC; }
      .anno-bubble { width: 30%; background: #FFF7EC; border: 1px solid #FFB60A; font-size: 9pt; line-height: 1.6; }
      .anno-bubble small { color: #FF8503; font-size: 8pt; }
      .anno-mark { color: #FF8503; font-size: 8pt; }
      mark { background: #FFE8C7; }
      .anno-plain { margin: 6px 0; }
    </style></head><body>${clone.innerHTML}</body></html>`;
}

function exportWord(): void {
  if (!reportPreview.value?.innerHTML) renderReportPreview();
  const blob = new Blob(['﻿' + buildWordExportHtml()], { type: 'application/msword' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${SCENARIOS[currentScene.value].name}审批意见报告.doc`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('报告已导出 Word（批注内嵌原文对应位置）');
}

function exportPdf(): void {
  if (!reportPreview.value?.innerHTML) renderReportPreview();
  const win = window.open('', '_blank');
  if (!win) { toast('请允许弹出窗口后重试'); return; }
  win.document.write(`<html><head><meta charset="utf-8"><title>${escapeHtml(SCENARIOS[currentScene.value].name)}审批意见报告</title>
    <style>
      body { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; padding: 40px; font-size: 12pt; line-height: 2; color: #222735; }
      h1 { font-size: 16pt; text-align: center; } .rp-meta { text-align: center; color: #707684; font-size: 9pt; }
      h4 { border-left: 3px solid #FF8503; padding-left: 8px; }
      .rp-opinion { background: #FFF4E5; padding: 8px 12px; }
      .anno-para { display: grid; grid-template-columns: 1fr 180px; gap: 12px; padding: 6px 0; }
      .anno-bubble { background: #FFF7EC; border: 1px solid #FFB60A; padding: 6px 8px; font-size: 9pt; line-height: 1.6; }
      .anno-bubble small { display: block; color: #FF8503; font-size: 8pt; }
      .anno-mark { color: #FF8503; font-size: 8pt; } mark { background: #FFE8C7; }
      .anno-plain { padding: 6px 0; }
    </style></head><body>${sanitizeDomTemplateHtml(reportPreview.value?.innerHTML || '')}</body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 350);
  toast('已打开打印视图，选择「另存为 PDF」即可');
}

function cancelAuditReview(): void {
  auditReviewRunId += 1;
  auditAbortController?.abort();
  auditAbortController = null;
  if (aiParseTimer) clearTimeout(aiParseTimer);
  aiParseTimer = undefined;
  aiReviewRunning.value = false;
}

function restart(): void {
  cancelAuditReview();
  session.clear();
  invalidateAuditConfirmation();
  conclusions.value = [];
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
  try { localStorage.setItem(SCENE_KEY, scene); } catch { /* 存储不可用时保留内存态 */ }
  pendingDocText = '';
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
      documentReady: panelReady.value && Boolean(pendingDocText),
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
    documentReady: panelReady.value && Boolean(pendingDocText),
    confirmed: auditConfirmed.value
  }),
  onError: (error) => console.error('[AuditView] 机器人挂载失败：', error)
});

/* ---------- 初始化 ---------- */
onMounted(() => {
  document.title = '申请辅助审核 · 财资智能体';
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
