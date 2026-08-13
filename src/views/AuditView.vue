<template>
  <div class="audit-page">
    <!-- 标尺导航 -->
    <AgentRail active="audit" variant="audit" />

    <main class="stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <p class="eyebrow">Application Review · 合规审查</p>
        <span class="stage-pill">{{ auditConfirmed ? '审核已确认 · 可导出' : '三步审核流 · 待上传材料' }}</span>
      </header>

      <div class="title-band" data-reveal :class="{ in: revealed }" style="--i:1">
        <h1 class="display">申请辅助审核智能体</h1>
        <!-- 客户意见：各类申请材料入口放在智能体标题下方，一眼可见 -->
        <div class="scene-entry">
          <div class="mode-segment">
            <button v-for="(sc, key) in SCENARIOS" :key="key" type="button" :class="{ active: currentScene === key }" @click="switchScene(key, true)">{{ sc.name }}</button>
          </div>
        </div>
      </div>

      <section class="main-flow" data-reveal :class="{ in: revealed }" style="--i:2">
        <!-- 步骤条（三步：材料接收与分类 → 审批意见 → 一键导出） -->
        <div class="step-rail">
          <div v-for="(item, index) in stepItems" :key="index" class="step-item" :class="{ 'is-active': step === index, 'is-done': step > index }" :data-step="index" @click="gotoStep(index)">
            <span class="si-no">{{ item.no }}</span><div><div class="si-title">{{ item.title }}</div></div>
          </div>
        </div>

        <!-- ============ Step1 材料接收与分类 ============ -->
        <section class="panel" :hidden="step !== 0">
          <div class="panel-head">
            <div><h2>材料接收与分类</h2></div>
            <button class="primary-btn" type="button" @click="gotoStep(1)">下一步 →</button>
          </div>
          <div class="panel-pad">
            <div class="step1-grid">
              <!-- 左：仅保留「添加文件」 -->
              <div>
                <div class="dropzone" ref="dropzone" role="button" tabindex="0" @click="openFileDialog" @keydown.enter="openFileDialog" @dragover.prevent="onDragOver(true)" @dragenter.prevent="onDragOver(true)" @dragleave.prevent="onDragOver(false)" @drop.prevent="onDrop">
                  <span class="dz-icon">＋</span>
                  <span class="dz-main">添加文件</span>
                  <span class="dz-sub">点击选择或拖拽文件到此处 · 支持 PDF / Word / 图片</span>
                </div>
                <input type="file" ref="fileInput" multiple accept=".pdf,.doc,.docx,.md,.txt,.png,.jpg,.jpeg" hidden @change="onFileChange" />
                <div class="file-list">
                  <div v-for="(f, i) in uploadedFiles" :key="i" class="file-row">
                    <span class="fr-name">{{ f.name }}</span>
                    <span class="fr-meta"><span>{{ fmtSize(f.size) }}</span><button class="fr-del" type="button" aria-label="移除" @click="removeFile(i)">×</button></span>
                  </div>
                </div>
                <p class="recv-hint">{{ recvHint }}</p>
              </div>

              <!-- 右：审核依据 -->
              <div class="basis-card">
                <div class="basis-head">
                  <h3>审核依据</h3>
                  <button class="ghost-btn" type="button" @click="openConfig">配置</button>
                </div>
                <div class="basis-body">
                  <div class="basis-item">
                    <div><div class="bi-label">制度文件</div><div class="bi-name">{{ ruleName }}</div></div>
                    <button class="ghost-btn" type="button" @click="openRule">查看原文</button>
                  </div>
                  <div class="basis-item">
                    <div><div class="bi-label">审核模板</div><div class="bi-name">{{ tplName }}</div></div>
                    <button class="ghost-btn" type="button" @click="openTpl">查看原文</button>
                  </div>

                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- ============ Step2 审批意见 ============ -->
        <section class="panel" :hidden="step !== 1">
          <div class="panel-head">
            <div><h2>审批意见</h2></div>
            <div class="export-actions">
              <button class="ghost-btn" type="button" :title="wideReview ? '恢复双栏布局' : '正文占满全宽，结论收为底部横排'" @click="wideReview = !wideReview">{{ wideReview ? '退出宽屏' : '宽屏审阅' }}</button>
              <button class="soft-btn" type="button" title="调用上传审阅页的 AI 辅助对齐：表格字段归一 / 文档要素抽取" :disabled="alignRunning" @click="runAlign">{{ alignRunning ? '对齐中…' : 'AI 辅助对齐' }}</button>
              <button class="soft-btn" type="button" title="调用合同审批审核工作流，按 Section 识别合同要素并生成审批结论卡" :disabled="aiReviewRunning" @click="runAiReview">{{ aiReviewRunning ? 'AI 审批中…' : 'AI 辅助审批' }}</button>
              <button class="soft-btn" type="button" :disabled="auditConfirmed || !panelReady || !conclusions.length" @click="confirmAuditDraft">{{ auditConfirmed ? '审核已确认' : '确认审核结论' }}</button>
              <button class="primary-btn" type="button" @click="gotoStep(2)">下一步 →</button>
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
                    v-if="step !== 0"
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
                <div class="cc-head"><h3>审批结论明细</h3><span>{{ conclusions.length }} 条</span></div>
                <div class="cc-list" @click="onCcListClick">
                  <div v-for="c in conclusions" :key="c.id" class="conclusion-card" :data-id="c.id" :data-quote="c.quote || ''" tabindex="0">
                    <div class="cc-top">
                      <span class="cc-type" :class="{ 'is-manual': c.manual }">{{ c.manual ? '人工批注' : c.type }}</span>
                      <span class="cc-status" :class="ccStatusMeta[c.manual ? 'manual' : c.status].cls">{{ ccStatusMeta[c.manual ? 'manual' : c.status].text }}</span>
                      <button class="cc-del" :data-del="c.id" type="button" title="删除该条结论" aria-label="删除">×</button>
                    </div>
                    <div v-if="c.explanation" class="cc-explanation">{{ c.explanation }}</div>
                  </div>
                </div>
                <div v-if="!conclusions.length" class="cc-empty">点击「AI 辅助审批」生成结论，或在左侧原文中选中文字添加人工批注</div>
              </div>
            </div>
          </div>
        </section>

        <!-- ============ Step3 一键导出 ============ -->
        <section class="panel" :hidden="step !== 2">
          <div class="panel-head">
            <div><h2>一键导出</h2></div>
            <div class="export-actions">
              <button class="soft-btn" type="button" @click="exportPdf">导出 PDF</button>
              <button class="soft-btn" type="button" @click="exportWord">导出 Word</button>
              <button class="primary-btn" type="button" @click="restart">再审一份</button>
            </div>
          </div>
          <div class="panel-pad">
            <div class="report-preview" ref="reportPreview"></div>
          </div>
        </section>
      </section>
    </main>

    <!-- 制度原文弹层 -->
    <div v-if="modalOpen.rule" class="tpl-layer" role="dialog" aria-modal="false">
      <div class="tpl-modal">
        <header>
          <div><h2>{{ ruleModalTitle }}</h2></div>
          <button class="ghost-btn" type="button" @click="closeModal('rule')">关闭</button>
        </header>
        <div class="tpl-body"><article class="rule-doc">{{ ruleDoc }}</article></div>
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

    <!-- 审核依据 · 本次配置弹层 -->
    <div v-if="modalOpen.config" class="tpl-layer" role="dialog" aria-modal="false">
      <div class="tpl-modal" style="width:min(520px,100%)">
        <header>
          <div><h2>审核依据配置</h2></div>
          <button class="ghost-btn" type="button" @click="closeModal('config')">关闭</button>
        </header>
        <div class="tpl-body">
          <div class="form-note">本次配置仅影响本次审批，不会保存为全局配置。</div>
          <div class="form-grid">
            <label>制度文件
              <select v-model="configRule"><option v-for="r in RULE_LIBRARY" :key="r" :value="r">{{ r }}</option></select>
            </label>
            <label>审核模板
              <select v-model="configTpl"><option v-for="(sc, key) in SCENARIOS" :key="key" :value="sc.name + '审核模板 v3.2'">{{ sc.name }}审核模板 v3.2</option></select>
            </label>
          </div>
        </div>
        <div class="tpl-foot">
          <button class="primary-btn" type="button" @click="applyConfig">应用到本次审批</button>
          <button class="ghost-btn" type="button" @click="closeModal('config')">取消</button>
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
  RULE_LIBRARY,
  ccStatusMeta,
  type AuditConclusion,
  type AuditSceneKey
} from '../services/audit/audit-data';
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
type AuditStep = 0 | 1 | 2;
type AuditIdentification = 'auto' | 'manual';
interface AuditBasisOverride { ruleFile: string; tplName: string }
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
const step = ref<AuditStep>(0);
let identified: AuditIdentification = 'auto';
const uploadedFiles = ref<File[]>([]);
const conclusions = ref<AuditConclusion[]>([]);
let basisOverride: AuditBasisOverride | null = null;
let pendingFocusText = '';
let autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingDocText = '';
let panelPushedSignature = '';
const panelReady = ref(false);
const panelEpoch = ref(0);
const session = useAuditReviewSession({ scene: currentScene, toast });
const auditConfirmed = session.confirmed;
const confirmedAudit = session.confirmation;

const revealed = ref(false);
const recvHint = ref('');
const ruleName = ref('—');
const tplName = ref('—');
const ruleModalTitle = ref('制度文件原文');
const ruleDoc = ref('');
const tplModalTitle = ref('审核模板');
const tplMaterials = ref<string[]>([]);
const tplRules = ref<string[]>([]);
const configRule = ref<string>(RULE_LIBRARY[0]);
const configTpl = ref('');
const modalOpen = reactive({ rule: false, tpl: false, config: false });
/* 宽屏审阅：Step2 正文占满全宽，结论列收为底部横排 */
const wideReview = ref(false);

const stepItems = [
  { no: '01', title: '材料接收与分类' },
  { no: '02', title: '审批意见' },
  { no: '03', title: '一键导出' }
];

const dropzone = ref<HTMLElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const overallText = ref<HTMLElement | null>(null);
const actionChip = ref<HTMLElement | null>(null);
const actionLabel = ref('待上传材料');
const reviewPanel = ref<UploadReviewPanelApi | null>(null);
const reportPreview = ref<HTMLElement | null>(null);
const botRoot = ref<HTMLElement | null>(null);

/* ---------- 工具 ---------- */
function fmtSize(bytes: number | undefined): string {
  if (!bytes && bytes !== 0) return '--';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}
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

/* ---------- Step1 材料接收与分类 ---------- */
function renderFileList(): void {
  recvHint.value = uploadedFiles.value.length
    ? `已接收 ${uploadedFiles.value.length} 份材料，系统将按「${SCENARIOS[currentScene.value].name}」审核模板自动分类，即将进入审批意见…`
    : '';
}

function openFileDialog(): void { fileInput.value?.click(); }
function onDragOver(active: boolean): void { dropzone.value?.classList.toggle('is-drag', active); }
function onDrop(event: DragEvent): void {
  dropzone.value?.classList.remove('is-drag');
  if (event.dataTransfer) addFiles(event.dataTransfer.files);
}
function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  addFiles(input.files);
  input.value = '';
}

function addFiles(fileList: FileList | File[] | null): void {
  // File 不能以 Vue Proxy 形式跨 iframe 传递；保留原生 File 对象供 structured clone 使用。
  const files = Array.from(fileList || [], file => markRaw(file));
  if (!files.length) return;
  invalidateAuditConfirmation();
  uploadedFiles.value.push(...files);
  renderFileList();
  toast(`已接收 ${files.length} 份材料，完成自动分类`);
  if (autoAdvanceTimer) clearTimeout(autoAdvanceTimer);
  if (step.value === 0) {
    autoAdvanceTimer = setTimeout(() => { if (step.value === 0) gotoStep(1); }, 1400);
  } else if (panelReady.value) {
    // 已在审批意见页：追加文件后立即重新推送给审阅面板（签名变化触发）。
    pushFilesToPanel();
  }
}

function removeFile(index: number): void {
  invalidateAuditConfirmation();
  uploadedFiles.value.splice(index, 1);
  renderFileList();
  toast('已移除该文件');
}

/* ---------- 审核依据 ---------- */
function currentRuleFile(): string { return basisOverride?.ruleFile || SCENARIOS[currentScene.value].ruleFile; }
function currentRuleText(): string {
  return basisOverride?.ruleFile && basisOverride.ruleFile !== SCENARIOS[currentScene.value].ruleFile
    ? `${basisOverride.ruleFile}（本次临时指定）\n\n该制度原文已由本次配置临时切换，条文内容以管理员维护的全文为准；审批结论将按本次所选制度口径生成。`
    : SCENARIOS[currentScene.value].ruleText;
}
function currentTplName(): string { return basisOverride?.tplName || `${SCENARIOS[currentScene.value].name}审核模板 v3.2`; }

function renderBasis(): void {
  ruleName.value = currentRuleFile();
  tplName.value = currentTplName() + (identified === 'manual' ? '（手动匹配）' : '');
}

function openRule(): void {
  ruleModalTitle.value = `制度文件原文 · ${currentRuleFile()}`;
  ruleDoc.value = currentRuleText();
  modalOpen.rule = true;
}
function openTpl(): void {
  const sc = SCENARIOS[currentScene.value];
  tplModalTitle.value = `审核模板原文 · ${currentTplName()}`;
  tplMaterials.value = sc.materials.map(m => `${m.name}（${m.req} · ${m.fmt}）`);
  tplRules.value = sc.verdicts.map(g => `${g.title}（${g.items.length} 条）`);
  modalOpen.tpl = true;
}
function openConfig(): void {
  configRule.value = currentRuleFile();
  configTpl.value = currentTplName();
  modalOpen.config = true;
}
function applyConfig(): void {
  basisOverride = { ruleFile: configRule.value, tplName: configTpl.value };
  renderBasis();
  modalOpen.config = false;
  toast('已应用到本次审批（不影响全局配置）');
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
  const blob = new Blob(['﻿' + buildWordExportHtml()], { type: 'application/msword' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${SCENARIOS[currentScene.value].name}审批意见报告.doc`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('报告已导出 Word（批注内嵌原文对应位置）');
}

function exportPdf(): void {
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
  uploadedFiles.value = [];
  pendingDocText = '';
  basisOverride = null;
  conclusions.value = [];
  actionLabel.value = '待上传材料';
  actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
  renderFileList();
  renderBasis();
  panelReady.value = false;
  panelPushedSignature = '';
  pendingFocusText = '';
  panelEpoch.value += 1; // 强制重挂载审阅面板，清空本次解析内容
  gotoStep(0);
  toast('已清空本次数据，可重新开始审核');
}

/* ---------- 步骤切换 ---------- */
function gotoStep(n: number): void {
  if (![0, 1, 2].includes(n)) return;
  const nextStep = n as AuditStep;
  if (nextStep === 2 && !auditConfirmed.value) {
    toast('请先在审批意见步骤确认审核结论');
    return;
  }
  step.value = nextStep;
  if (nextStep === 1) {
    renderOverall();
    pushFilesToPanel();
  }
  if (nextStep === 2) {
    const textResult = reviewPanel.value?.getDocumentText?.();
    if (textResult?.text) pendingDocText = textResult.text;
    renderReportPreview();
  }
}

/* ---------- 场景切换 ---------- */
function switchScene(scene: string, byUser: boolean): void {
  if (!isAuditSceneKey(scene)) return;
  cancelAuditReview();
  currentScene.value = scene;
  try { localStorage.setItem(SCENE_KEY, scene); } catch { /* 存储不可用时保留内存态 */ }
  identified = byUser ? 'manual' : 'auto';
  basisOverride = null;
  pendingDocText = '';
  panelReady.value = false;
  panelPushedSignature = '';
  pendingFocusText = '';
  conclusions.value = [];
  invalidateAuditConfirmation();
  actionLabel.value = '待上传材料';
  actionChip.value?.classList.remove('is-refer', 'is-approve', 'is-return');
  gotoStep(0);
  renderBasis();
  renderFileList();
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
      step: step.value,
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
    step: step.value,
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
  renderFileList();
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
  if (autoAdvanceTimer) clearTimeout(autoAdvanceTimer);
  if (alignTimeoutTimer) clearTimeout(alignTimeoutTimer);
  cancelAuditReview();
});
</script>
