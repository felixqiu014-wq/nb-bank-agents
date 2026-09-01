<!--
  EvidenceReviewDrawer —— 材料审查工作区（点击清单支付记录弹出）。
  定位：纯展示 + 选择交互的 UI 壳，只通过 props 接收数据、通过 emits 抛出动作；
  候选排序 / 相关度评分 / 匹配理由 / 审查 API 均由逻辑层（主 agent）注入与接管。

  接口契约：
  - props.candidates：发票候选集（调用方已按相关度降序排好，组件原样展示顺序与名次）；
    score(0-100)/reason 缺省时对应徽章自动隐藏，不渲染占位假数据。
  - props.materials：其他材料包分组（支付记录截图、审批单等），仅预览不参与选择。
  - props.payment：支付记录摘要（头部上下文条）。
  - v-model:selected：已进入加载区的候选 id；打开时仅默认加载业务日期最近的一份。
  - 顶部流水线只展示未加载文件索引；只有底部当前激活文件才创建完整预览。
  - emits.review：点击「开始审查」，payload 为加载区中的候选数组与材料 ID。
-->
<template>
  <Teleport to="body">
    <Transition name="erd">
      <section v-if="open" ref="drawerEl" class="evidence-review-drawer" role="dialog" aria-modal="false" :aria-label="title">
        <header class="erd-head">
          <div class="erd-title">
            <strong>{{ title }}</strong>
            <span>{{ subtitle }}</span>
          </div>
          <button class="erd-close" type="button" aria-label="关闭材料审查工作区" @click="close">×</button>
        </header>

        <!-- 有真实支付信息时才展示，避免空数据伪造成“支付记录 ¥0.00”。 -->
        <div v-if="hasPaymentSummary" class="erd-payment-strip">
          <span class="eps-label">支付记录</span>
          <b v-if="payment?.no" class="eps-no">{{ payment.no }}</b>
          <span v-if="payment?.date" class="eps-date">{{ payment.date }}</span>
          <span v-if="payment?.payee" class="eps-payee">{{ payment.payee }}</span>
          <b class="eps-amount">{{ payment?.amount }}</b>
        </div>

        <!-- 流水线仅展示尚未加载的文件索引；拖入下方后该标签从这里移除。 -->
        <section class="erd-material-index" :class="{ 'is-empty': !availableMaterials.length }" aria-label="待加载文件索引">
          <header class="erd-index-head">
            <div>
              <span class="erd-conclusion-kicker">MATERIAL INDEX</span>
              <h3>待加载材料</h3>
            </div>
            <span>{{ availableMaterials.length }} 份 · 拖入下方预览区加载</span>
          </header>
          <div v-if="availableMaterials.length" class="erd-index-track">
            <article
              v-for="material in availableMaterials"
              :key="material.id"
              class="erd-index-tag"
              draggable="true"
              @dragstart="dragMaterial($event, material.id)"
            >
              <span class="erd-object-type">{{ material.typeLabel }}</span>
              <strong :title="material.fileName">{{ material.fileName }}</strong>
              <small v-if="material.date">{{ material.date }}</small>
              <small v-else-if="material.reason">{{ material.reason }}</small>
              <span v-if="material.score != null" class="erd-browser-score">{{ material.score }}</span>
            </article>
          </div>
          <span v-else class="erd-index-empty">全部材料已进入加载区</span>
        </section>

        <div class="erd-body">
          <!-- 所有拖入材料按载入顺序完整渲染，在同一工作区内连续纵向滚动。 -->
          <section
            class="erd-material-browser"
            :class="{ 'is-drop-target': dragActive }"
            aria-label="材料加载与预览"
            @dragenter.prevent="dragActive = true"
            @dragover.prevent
            @dragleave="onDragLeave"
            @drop.prevent="dropMaterial"
          >
            <header class="erd-browser-head">
              <div>
                <span class="erd-conclusion-kicker">DOCUMENT PREVIEW</span>
                <h3>原件预览</h3>
              </div>
              <div class="erd-browser-head-actions">
                <span>已加载 {{ sectionMaterials.length }} 份</span>
                <!-- 远端地址失效（FastGPT 文件有保留期）时在此重新上传，确认后自动回到当前支付记录 -->
                <button v-if="!readonly" type="button" class="erd-reupload-btn" @click="emit('reupload')">重新上传原件</button>
              </div>
            </header>
            <div class="erd-browser-preview" aria-label="多文件连续预览">
              <article v-for="(material, index) in sectionMaterials" :key="`${material.id}:${material.url}`" class="erd-preview-document">
                <header class="erd-preview-document-head">
                  <span>{{ index + 1 }}</span>
                  <strong>{{ material.fileName }}</strong>
                  <small :class="{ 'is-warning': materialStateLabel(material) === '待关联' }">{{ materialStateLabel(material) }}</small>
                  <button v-if="!readonly" type="button" aria-label="卸载并放回材料索引" @click="unloadMaterial(material.id)">移回流水线</button>
                </header>
                <InlineFilePreview :url="material.url" :title="material.fileName" flow />
              </article>
              <div v-if="!sectionMaterials.length" class="erd-preview-drop-empty">
                <strong>将上方材料拖入此处</strong>
                <span>支持连续载入多份 PDF 或图片，按载入顺序纵向展示</span>
              </div>
            </div>
          </section>

          <!-- 右侧仅展示 AI 辅助意见，不冒充规则或人工审批结论。 -->
          <section class="erd-conclusion" aria-label="AI 辅助意见">
            <header class="erd-conclusion-head">
              <div>
                <span class="erd-conclusion-kicker">REVIEW RESULT</span>
                <h3>AI 辅助意见</h3>
              </div>
              <span class="erd-conclusion-status" :class="reviewDisplayClass">
                {{ reviewDisplayStatus }}
              </span>
            </header>
            <div class="erd-review-snapshot" aria-label="本次审核数据快照">
              <span>报销人 <b>{{ claimSummary?.person || '未提供' }}</b></span>
              <span>申请 <b>{{ claimSummary ? `¥${claimSummary.amount.toFixed(2)}` : '未提供' }}</b></span>
              <span>发票合计 <b>{{ invoiceTotal ? `¥${invoiceTotal.toFixed(2)}` : '待提取' }}</b></span>
              <span>Metadata <b>{{ metadataReadyCount }}/{{ sectionMaterials.length }}</b></span>
              <span v-if="unlinkedCount" class="is-warning">待关联 <b>{{ unlinkedCount }}</b></span>
            </div>
            <section class="erd-object-metadata" aria-label="已加载材料 Metadata">
              <header class="erd-object-metadata-head">
                <div>
                  <span class="erd-conclusion-kicker">MATERIAL METADATA</span>
                  <strong>已加载材料元数据</strong>
                </div>
                <span>{{ loadedMetadata.reduce((sum, file) => sum + file.fields.length, 0) }} 个字段</span>
              </header>
              <div v-if="loadedMetadata.length" class="erd-metadata-groups">
                <section v-for="file in loadedMetadata" :key="file.fileName" class="erd-metadata-group">
                  <h4>{{ file.fileName }} <small>{{ file.fields.length }} 项</small></h4>
                  <dl class="erd-object-metadata-list">
                    <div v-for="field in file.fields" :key="`${file.fileName}:${field.label}:${field.value}`" :class="{ 'is-bad': field.bad }">
                      <dt>{{ field.label }}</dt>
                      <dd>
                        <span>{{ field.value }}</span>
                        <small v-if="field.source || field.confidence != null">
                          {{ field.source ? `来源：${field.source}` : '' }}
                          {{ field.confidence != null ? ` · 置信度 ${Math.round(field.confidence * 100)}%` : '' }}
                        </small>
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>
              <p v-else class="erd-object-metadata-empty">
                {{ reviewState === 'running' ? '正在获取已加载材料 Metadata…' : '当前材料尚未沉淀 Metadata，生成时将自动补齐。' }}
              </p>
            </section>
            <div class="erd-ai-output">
              <div v-if="reviewState === 'idle'" class="erd-conclusion-empty">
                Metadata 就绪后将构建普通发票审核提示词，并由「ai审阅」流式生成辅助意见。
              </div>
              <div v-else-if="reviewState === 'running'" class="erd-conclusion-running" role="status">
                <span class="erd-loading-dot" aria-hidden="true"></span>
                <!-- eslint-disable-next-line vue/no-v-html -- renderSimpleMarkdown 先转义再生成标签，输出可信 -->
                <div class="erd-markdown" v-html="reviewConclusionHtml || '正在准备材料 Metadata…'"></div>
              </div>
              <div v-else-if="reviewState === 'error'" class="erd-conclusion-error" role="alert">
                {{ reviewConclusion || 'AI 辅助意见生成失败，请重试。' }}
              </div>
              <!-- eslint-disable-next-line vue/no-v-html -- renderSimpleMarkdown 先转义再生成标签，输出可信 -->
              <div v-else class="erd-conclusion-text erd-markdown" v-html="reviewConclusionHtml || '暂无 AI 辅助意见。'"></div>
            </div>
          </section>
        </div>

        <!-- 审查动作条：已选摘要 + 开始审查（材料选定后由逻辑层拼接 Section 发送 AI） -->
        <footer class="erd-foot">
          <span class="erd-foot-summary">
            已选择 <b>{{ sectionMaterialIds.length }}</b> 份审核材料
          </span>
          <button
            v-if="!readonly"
            type="button"
            class="erd-review-btn"
            :disabled="!sectionMaterialIds.length || reviewState === 'running'"
            @click="startReview"
          >
            {{ reviewState === 'done' ? '重新生成' : '生成辅助意见' }}{{ sectionMaterialIds.length ? `（${sectionMaterialIds.length} 份）` : '' }}
          </button>
        </footer>
      </section>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import InlineFilePreview from './InlineFilePreview.vue';

/** 发票候选：调用方按相关度降序传入；score/reason 缺省时组件不渲染对应徽章。 */
export interface ReviewCandidate {
  /** 候选唯一标识（如发票号码） */
  id: string;
  fileName: string;
  url: string;
  /** 相关度 0-100（逻辑层注入） */
  score?: number;
  /** 匹配理由（逻辑层注入，如「金额与支付一致」） */
  reason?: string;
  linkStatus?: 'linked' | 'unlinked';
  /** 材料业务日期；用于默认加载最近一份。 */
  date?: string;
  /** 上传序号；业务日期缺失时以较大的序号作为较新的材料。 */
  sequence?: number;
}

/** 材料包分组（支付记录截图、审批单等）：仅预览，不参与候选选择。 */
export interface ReviewMaterialGroup {
  key: string;
  label: string;
  files: Array<{ fileName: string; url: string; id?: string; linkStatus?: 'linked' | 'unlinked' }>;
}

interface ReviewMaterialObject {
  id: string;
  fileName: string;
  url: string;
  typeLabel: string;
  groupKey: string;
  score?: number;
  reason?: string;
  linkStatus?: 'linked' | 'unlinked';
  date?: string;
  sequence?: number;
}

/** 支付记录摘要（头部上下文条）。 */
export interface ReviewClaimSummary {
  claimId: string;
  person: string;
  amount: number;
}

export interface ReviewPaymentSummary {
  no: string;
  date: string;
  payee: string;
  /** 已格式化的金额文本（如 ¥3,160.00） */
  amount: string;
}

/** 单条元数据字段（逻辑层注入；bad=true 时标红，用于差异/异常字段高亮）。 */
export interface ReviewMetaField {
  label: string;
  value: string;
  bad?: boolean;
  source?: string;
  confidence?: number | null;
  status?: string;
}

/** 按文件分组的元数据摘要：type 贯穿 field（字段抽取）/ document（文档解析）/ image（影像识别）。 */
export interface ReviewFileMeta {
  fileName: string;
  /** 来源类型：字段抽取 / 文档 / 影像 */
  type: 'field' | 'document' | 'image';
  /** 所属分组（发票 / 支付记录等，可选展示） */
  group?: string;
  fields: ReviewMetaField[];
}

export type ReviewState = 'idle' | 'running' | 'done' | 'error';

interface Props {
  open: boolean;
  title?: string;
  subtitle?: string;
  /** 支付记录摘要（缺省不渲染上下文条） */
  payment?: ReviewPaymentSummary | null;
  claimSummary?: ReviewClaimSummary | null;
  /** 发票候选集（展示仍按相关度排序；默认加载按日期/上传序号判断最近一份） */
  candidates?: ReviewCandidate[];
  /** 其他材料包分组 */
  materials?: ReviewMaterialGroup[];
  /** 按文件分组的元数据摘要（逻辑层注入；空数组时隐藏元数据区） */
  metadata?: ReviewFileMeta[];
  /** 已选候选 id 列表（v-model:selected；不传则内部托管） */
  selected?: string[];
  /** 审批结论区状态，由宿主控制。 */
  reviewState?: ReviewState;
  /** 审批结论文本，支持流式增量更新。 */
  reviewConclusion?: string;
  /** 只读查看模式：隐藏重新上传 / 移回流水线 / 生成辅助意见等操作。 */
  readonly?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  title: '材料审查',
  subtitle: '',
  payment: null,
  claimSummary: null,
  candidates: () => [],
  materials: () => [],
  metadata: () => [],
  selected: undefined,
  reviewState: 'idle',
  reviewConclusion: ''
});

const emit = defineEmits<{
  'update:open': [value: boolean];
  'update:selected': [ids: string[]];
  /** 点击「开始审查」：payload 为选中的候选数组（保持候选原顺序） */
  review: [selected: ReviewCandidate[], materialIds: string[]];
  /** 点击「重新上传原件」：远端文件地址失效时，由宿主打开上传抽屉并往返回前支付记录 */
  reupload: [];
}>();

const drawerEl = ref<HTMLElement | null>(null);
const hasPaymentSummary = computed(() => {
  if (!props.payment) return false;
  const amount = String(props.payment.amount || '').replace(/[¥￥,\s]/g, '');
  return Boolean(props.payment.no || props.payment.date || props.payment.payee)
    || (Boolean(amount) && Number(amount) !== 0);
});

/* ---------- 候选选择（v-model:selected；缺省内部托管） ---------- */
const sectionMaterialIds = ref<string[]>([]);

function metadataDate(fileName: string): string {
  const metadata = props.metadata.find(item => item.fileName === fileName);
  return metadata?.fields.find(field => /日期|时间|date/i.test(field.label))?.value || '';
}

function dateTimestamp(value: string): number {
  const normalized = value.trim()
    .replace(/年|\//g, '-')
    .replace(/月/g, '-')
    .replace(/日/g, '')
    .replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const timestamp = Date.parse(normalized);
  return Number.isFinite(timestamp) ? timestamp : Number.NEGATIVE_INFINITY;
}

const materialObjects = computed<ReviewMaterialObject[]>(() => {
  const objects: ReviewMaterialObject[] = props.candidates.map(candidate => ({
    id: candidate.id,
    fileName: candidate.fileName,
    url: candidate.url,
    typeLabel: /\.pdf(?:[?#]|$)/i.test(candidate.fileName || candidate.url) ? 'PDF' : '图片',
    groupKey: 'invoice',
    score: candidate.score,
    reason: candidate.reason,
    linkStatus: candidate.linkStatus,
    date: candidate.date || metadataDate(candidate.fileName),
    sequence: candidate.sequence
  }));
  props.materials.forEach(group => group.files.forEach(file => {
    const id = file.id || `${group.key}:${file.fileName}`;
    if (objects.some(item => item.id === id || (item.groupKey === group.key && item.fileName === file.fileName))) return;
    objects.push({ id, fileName: file.fileName, url: file.url, typeLabel: group.label, groupKey: group.key, linkStatus: file.linkStatus });
  }));
  return objects;
});
const availableMaterials = computed(() => (
  materialObjects.value.filter(item => !sectionMaterialIds.value.includes(item.id))
));
const sectionMaterials = computed(() => (
  sectionMaterialIds.value
    .map(id => materialObjects.value.find(item => item.id === id))
    .filter((item): item is ReviewMaterialObject => Boolean(item))
));
const loadedMetadata = computed(() => props.metadata.filter(file => (
  sectionMaterials.value.some(material => material.fileName === file.fileName)
)));
const metadataReadyCount = computed(() => loadedMetadata.value.length);
const unlinkedCount = computed(() => sectionMaterials.value.filter(material => material.linkStatus === 'unlinked').length);
const invoiceTotal = computed(() => loadedMetadata.value.reduce((sum, file) => {
  const field = file.fields.find(item => /价税合计|发票金额/i.test(item.label));
  const parsed = Number(String(field?.value || '').replace(/[^\d.-]/g, ''));
  return sum + (Number.isFinite(parsed) ? parsed : 0);
}, 0));
const reviewDisplayStatus = computed(() => {
  if (props.reviewState === 'running') return '生成中';
  if (props.reviewState === 'error') return '生成失败';
  if (props.reviewState !== 'done') return '待生成';
  if (/待核验|材料不足|未关联/.test(props.reviewConclusion)) return '待核验';
  if (/不予通过|退回|存在异常|风险/.test(props.reviewConclusion)) return '存在异常';
  if (/审核通过|建议通过/.test(props.reviewConclusion)) return '可人工确认';
  return '已生成';
});
const reviewDisplayClass = computed(() => (
  props.reviewState === 'done' && reviewDisplayStatus.value !== '可人工确认'
    ? 'is-warning'
    : `is-${props.reviewState}`
));
const reviewConclusionHtml = computed(() => renderSimpleMarkdown(props.reviewConclusion));

function metadataForMaterial(material: ReviewMaterialObject): ReviewFileMeta | undefined {
  return props.metadata.find(file => file.fileName === material.fileName);
}

function materialStateLabel(material: ReviewMaterialObject): string {
  if (metadataForMaterial(material)?.fields.length) return material.linkStatus === 'unlinked' ? '待关联' : 'Metadata 就绪';
  if (props.reviewState === 'running') return '解析中';
  return '待解析';
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 安全渲染 AI 常用 Markdown，先转义再处理标题、列表、粗体和行内代码。 */
function renderSimpleMarkdown(value: string): string {
  const inline = (line: string) => escapeHtml(line)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
  const output: string[] = [];
  let list: 'ul' | 'ol' | '' = '';
  const closeList = (): void => { if (list) output.push(`</${list}>`); list = ''; };
  String(value || '').split(/\r?\n/).forEach(raw => {
    const line = raw.trim();
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    const unordered = line.match(/^[-*]\s+(.+)$/);
    const ordered = line.match(/^\d+[.、]\s*(.+)$/);
    if (heading) { closeList(); const level = Math.min(4, heading[1].length + 1); output.push(`<h${level}>${inline(heading[2])}</h${level}>`); return; }
    if (unordered || ordered) {
      const next = unordered ? 'ul' : 'ol';
      if (list !== next) { closeList(); list = next; output.push(`<${next}>`); }
      output.push(`<li>${inline((unordered || ordered)?.[1] || '')}</li>`);
      return;
    }
    closeList();
    if (line) output.push(`<p>${inline(line)}</p>`);
  });
  closeList();
  return output.join('');
}

const selectedCandidates = computed<ReviewCandidate[]>(() => (
  props.candidates.filter(candidate => sectionMaterialIds.value.includes(candidate.id))
));
const dragActive = ref(false);

function setSelected(ids: string[]): void {
  emit('update:selected', ids);
}

function syncCandidateSelection(): void {
  setSelected(props.candidates
    .filter(candidate => sectionMaterialIds.value.includes(candidate.id))
    .map(candidate => candidate.id));
}

/** 将索引材料移入加载区；只有激活材料会真正创建 PDF 预览组件。 */
function loadMaterial(id: string): void {
  if (!materialObjects.value.some(item => item.id === id)) return;
  if (!sectionMaterialIds.value.includes(id)) sectionMaterialIds.value = [...sectionMaterialIds.value, id];
  syncCandidateSelection();
}

/** 卸载后材料重新回到顶部索引，若卸载当前材料则切到加载区第一份。 */
function unloadMaterial(id: string): void {
  sectionMaterialIds.value = sectionMaterialIds.value.filter(item => item !== id);
  syncCandidateSelection();
}

function dragMaterial(event: DragEvent, id: string): void {
  event.dataTransfer?.setData('application/x-review-material-id', id);
  event.dataTransfer?.setData('text/plain', id);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
}

function dropMaterial(event: DragEvent): void {
  dragActive.value = false;
  const id = event.dataTransfer?.getData('application/x-review-material-id')
    || event.dataTransfer?.getData('text/plain') || '';
  loadMaterial(id);
}

function onDragLeave(event: DragEvent): void {
  const target = event.currentTarget as HTMLElement | null;
  if (target?.contains(event.relatedTarget as Node | null)) return;
  dragActive.value = false;
}

function mostRecentMaterialId(): string {
  const invoices = materialObjects.value.filter(item => item.groupKey === 'invoice');
  if (!invoices.length) return materialObjects.value[0]?.id || '';
  return [...invoices].sort((a, b) => {
    const aDate = dateTimestamp(a.date || '');
    const bDate = dateTimestamp(b.date || '');
    if (Number.isFinite(aDate) || Number.isFinite(bDate)) {
      if (!Number.isFinite(aDate)) return 1;
      if (!Number.isFinite(bDate)) return -1;
      if (aDate !== bDate) return bDate - aDate;
    }
    return (b.sequence ?? Number.NEGATIVE_INFINITY) - (a.sequence ?? Number.NEGATIVE_INFINITY);
  })[0]?.id || '';
}

/* ---------- 打开 / 切换单据时复位：默认只加载业务日期最近的一份发票。 ---------- */
watch(
  () => [props.open, props.candidates, props.materials] as const,
  ([open]) => {
    if (!open) return;
    const defaultId = mostRecentMaterialId();
    sectionMaterialIds.value = defaultId ? [defaultId] : [];
    syncCandidateSelection();
  },
  { immediate: true, deep: true }
);

/* ---------- 开始审查：抛出选中候选，逻辑层接管后续（拼 Section / 发 AI） ---------- */
function startReview(): void {
  if (!sectionMaterialIds.value.length) return;
  emit('review', selectedCandidates.value, [...sectionMaterialIds.value]);
}

function close(): void {
  emit('update:open', false);
}

/* ---------- ESC 关闭 ---------- */
function onKeydown(event: KeyboardEvent): void {
  if (!props.open) return;
  if (event.key === 'Escape') close();
}

/* ---------- 点击抽屉外部自动收起（清单支付链接点击由宿主切换单据，不收起） ---------- */
function onGlobalPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null;
  const root = drawerEl.value;
  if (!root || !target) return;
  if (target instanceof Element && typeof target.closest === 'function' && target.closest('.cc-payment-link')) return;
  if (!root.contains(target)) close();
}

watch(
  () => props.open,
  open => {
    if (open) {
      document.addEventListener('keydown', onKeydown);
      requestAnimationFrame(() => document.addEventListener('pointerdown', onGlobalPointerDown, true));
    } else {
      document.removeEventListener('keydown', onKeydown);
      document.removeEventListener('pointerdown', onGlobalPointerDown, true);
    }
  },
  { immediate: true }
);

onMounted(() => {
  if (props.open) {
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('pointerdown', onGlobalPointerDown, true);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
  document.removeEventListener('pointerdown', onGlobalPointerDown, true);
});
</script>

<style>
/* 材料审查工作区：无蒙版右侧面板。视觉优先级 = 候选排序 > 预览 > 选择状态 > 审查动作。 */
.erd-enter-active, .erd-leave-active { transition: transform .38s var(--expo, ease), opacity .3s var(--expo, ease); }
.erd-enter-from, .erd-leave-to { transform: translateX(56px); opacity: 0; }
.evidence-review-drawer {
  position: fixed;
  top: 0;
  right: 0;
  z-index: var(--z-drawer);
  width: min(1180px, calc(100vw - 38px));
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--glass-bg-strong, rgba(255, 253, 248, .98));
  border-left: 1px solid var(--line-strong, #d9d6d0);
  box-shadow: -22px 0 60px -34px rgba(42, 36, 28, .55);
}

/* ---------- 头部 ---------- */
.erd-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 58px;
  padding: 0 18px;
  border-bottom: 1px solid var(--line, #e4e1dc);
  flex: 0 0 auto;
}
.erd-title { min-width: 0; }
.erd-title strong {
  display: block;
  color: var(--ink, #222735);
  font-family: var(--serif, serif);
  font-size: 17px;
}
.erd-title span {
  display: block;
  margin-top: 3px;
  color: var(--ink-mute, #707684);
  font-size: 10px;
}
.erd-close {
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 2px;
  background: transparent;
  color: var(--ink-mute, #707684);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}
.erd-close:hover {
  color: var(--risk, #f24b44);
  border-color: rgba(242, 75, 68, .4);
}

/* ---------- 支付记录上下文条 ---------- */
.erd-payment-strip {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding: 10px 18px;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: var(--paper-1, #fffdf9);
  font-size: 11px;
  color: var(--ink-2, #434a57);
  flex: 0 0 auto;
}
.erd-payment-strip .eps-label {
  font-family: var(--mono, monospace);
  font-size: 10px;
  letter-spacing: .1em;
  color: var(--brand-deep, #b25e00);
  padding: 2px 8px;
  border: 1px solid var(--line-gold, rgba(200, 147, 42, .4));
  border-radius: 2px;
  background: var(--brand-faint, rgba(255, 133, 3, .08));
}
.erd-payment-strip .eps-no { font-family: var(--mono, monospace); letter-spacing: .04em; }
.erd-payment-strip .eps-amount {
  margin-left: auto;
  font-family: var(--serif, serif);
  font-size: 17px;
  color: var(--ink, #222735);
}

/* ---------- 顶部轻量文件索引：只渲染标签，不创建 PDF 文档实例 ---------- */
.erd-material-index {
  flex: 0 0 auto;
  padding: 10px 18px 12px;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: var(--paper, #faf6ef);
}
.erd-index-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.erd-material-index.is-empty { display: flex; align-items: center; justify-content: space-between; padding-block: 8px; }
.erd-material-index.is-empty .erd-index-head > span { display: none; }
.erd-material-index.is-empty .erd-index-empty { margin-left: auto; }
.erd-index-head h3 { display: inline; margin: 0 0 0 8px; color: var(--ink, #222735); font-size: 13px; }
.erd-index-head > span { color: var(--ink-mute, #707684); font-size: 10px; }
.erd-index-track {
  display: flex;
  gap: 8px;
  min-height: 48px;
  margin-top: 8px;
  overflow-x: auto;
  scrollbar-width: thin;
}
.erd-index-tag {
  flex: 0 0 220px;
  min-width: 0;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 3px 8px;
  padding: 7px 9px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 4px;
  background: var(--paper-1, #fffdf9);
  text-align: left;
  cursor: grab;
}
.erd-index-tag:hover { border-color: var(--gold, #ff8503); }
.erd-index-tag:active { cursor: grabbing; }
.erd-index-tag strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.erd-index-tag small { grid-column: 2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-mute, #707684); font-size: 9px; }
.erd-index-empty { align-self: center; color: var(--ink-mute, #707684); font-size: 11px; }

/* ---------- 底部加载区：仅当前激活文件创建纵向 PDF 预览 ---------- */
.erd-material-browser {
  grid-column: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 8px;
  background: var(--paper-1, #fffdf9);
}
.erd-browser-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line, #e4e1dc);
}
.erd-browser-head-actions { display: flex; align-items: center; gap: 10px; }
.erd-reupload-btn {
  padding: 4px 10px;
  border: 1px solid rgba(255, 133, 3, .45);
  border-radius: 4px;
  background: rgba(255, 133, 3, .08);
  color: var(--brand-deep, #b25e00);
  font-size: 11px;
  cursor: pointer;
}
.erd-reupload-btn:hover { background: rgba(255, 133, 3, .16); }
.erd-browser-head h3 { margin: 4px 0 0; font-size: 15px; }
.erd-browser-head > span { color: var(--ink-mute, #707684); font-size: 11px; }
.erd-material-browser.is-drop-target { border-color: var(--gold, #ff8503); box-shadow: inset 0 0 0 2px rgba(255, 133, 3, .18); }
.erd-loaded-track {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  min-height: 48px;
  max-height: 92px;
  padding: 7px 10px;
  overflow-y: auto;
  overflow-x: hidden;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: rgba(255, 133, 3, .025);
}
.erd-loaded-tag {
  flex: 1 1 190px;
  max-width: 260px;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 4px;
  background: #fff;
  cursor: pointer;
}
.erd-loaded-tag.is-active { border-color: var(--gold, #ff8503); background: rgba(255, 133, 3, .05); }
.erd-loaded-main { flex: 1; min-width: 0; display: grid; gap: 2px; }
.erd-loaded-main strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.erd-loaded-main small { color: var(--up, #0e7a4f); font-size: 9px; }
.erd-loaded-main small.is-warning { color: var(--risk, #b42318); }
.erd-loaded-tag button { width: 22px; height: 22px; padding: 0; border: 0; background: transparent; color: var(--ink-mute, #707684); font-size: 17px; cursor: pointer; }
.erd-loaded-tag button:hover { color: var(--risk, #b42318); }
.erd-loaded-empty { margin: auto; color: var(--ink-mute, #707684); font-size: 11px; }
.erd-browser-list {
  flex: 0 0 auto;
  max-height: 150px;
  overflow: auto;
  padding: 8px;
  border-bottom: 1px solid var(--line, #e4e1dc);
}
.erd-browser-item {
  display: grid;
  grid-template-columns: 24px auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
}
.erd-browser-item:hover,
.erd-browser-item.is-active { border-color: rgba(255, 133, 3, .45); background: rgba(255, 133, 3, .04); }
.erd-browser-item.is-selected { background: rgba(255, 133, 3, .08); }
.erd-material-check {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--line-strong, #d9d6d0);
  border-radius: 3px;
  background: #fff;
  color: #fff;
  cursor: pointer;
}
.erd-browser-item.is-selected .erd-material-check { border-color: var(--gold, #ff8503); background: var(--gold, #ff8503); }
.erd-browser-item-main { min-width: 0; display: grid; gap: 2px; }
.erd-browser-item-main strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.erd-browser-item-main small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-mute, #707684); font-size: 10px; }
.erd-browser-score { color: var(--brand-deep, #b25e00); font: 11px var(--mono, monospace); }
.erd-browser-preview { flex: 1 1 0; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 10px; background: #e9ebee; }
.erd-preview-document { margin: 0 0 12px; overflow: hidden; border: 1px solid var(--line, #d9d6d0); border-radius: 5px; background: #fff; }
.erd-preview-document:last-child { margin-bottom: 0; }
.erd-preview-document-head { position: sticky; top: 0; z-index: 2; display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; gap: 2px 7px; align-items: center; padding: 8px 9px; border-bottom: 1px solid var(--line, #e4e1dc); background: rgba(255, 253, 249, .97); }
.erd-preview-document-head > span { grid-row: 1 / span 2; width: 20px; height: 20px; display: grid; place-items: center; border-radius: 50%; background: var(--brand-faint, rgba(255, 133, 3, .1)); color: var(--brand-deep, #b25e00); font: 10px var(--mono, monospace); }
.erd-preview-document-head strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.erd-preview-document-head small { color: var(--up, #0e7a4f); font-size: 9px; }
.erd-preview-document-head small.is-warning { color: var(--risk, #b42318); }
.erd-preview-document-head button { grid-column: 3; grid-row: 1 / span 2; padding: 3px 6px; border: 1px solid var(--line, #e4e1dc); border-radius: 3px; background: transparent; color: var(--ink-mute, #707684); font-size: 9px; cursor: pointer; }
.erd-preview-document-head button:hover { color: var(--risk, #b42318); border-color: rgba(180, 35, 24, .35); }
.erd-preview-drop-empty { min-height: 100%; display: grid; place-content: center; gap: 7px; border: 2px dashed rgba(255, 133, 3, .35); border-radius: 6px; color: var(--ink-mute, #707684); text-align: center; }
.erd-preview-drop-empty strong { color: var(--ink, #222735); font-size: 13px; }
.erd-preview-drop-empty span { font-size: 10px; }
.erd-browser-empty { margin: auto; padding: 24px; color: var(--ink-mute, #707684); font-size: 12px; text-align: center; }

/* ---------- 旧材料流水线样式（模板已移除，暂留便于后续清理） ---------- */
.erd-material-pipeline {
  flex: 0 0 auto;
  padding: 12px 18px 14px;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: var(--paper, #faf6ef);
}
.erd-pipeline-head,
.erd-composer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.erd-pipeline-head h3,
.erd-composer-head h3 { margin: 4px 0 0; font-size: 15px; color: var(--ink, #222735); }
.erd-pipeline-head > span { color: var(--ink-mute, #707684); font-size: 11px; }
.erd-pipeline-track {
  display: flex;
  gap: 10px;
  min-height: 76px;
  margin-top: 10px;
  padding: 8px;
  overflow-x: auto;
  border: 1px dashed rgba(255, 133, 3, .4);
  border-radius: 6px;
  background: rgba(255, 133, 3, .035);
}
.erd-pipeline-object {
  flex: 0 0 210px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-content: center;
  gap: 4px 8px;
  padding: 10px 12px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 5px;
  background: var(--paper-1, #fffdf9);
  text-align: left;
  cursor: grab;
}
.erd-pipeline-object:active { cursor: grabbing; }
.erd-pipeline-object.is-added { border-color: var(--gold, #ff8503); box-shadow: inset 0 0 0 1px rgba(255, 133, 3, .25); }
.erd-pipeline-object strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.erd-pipeline-object small { grid-column: 2; color: var(--ink-mute, #707684); font-size: 10px; }
.erd-object-type { align-self: start; padding: 2px 6px; border: 1px solid rgba(47, 111, 237, .35); border-radius: 3px; color: var(--brand, #2f6fed); font-size: 10px; white-space: nowrap; }
.erd-pipeline-empty { align-self: center; color: var(--ink-mute, #707684); font-size: 12px; }
.erd-composer {
  grid-column: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 8px;
  background: var(--paper-1, #fffdf9);
  overflow: hidden;
}
.erd-composer-head { padding: 16px 18px; border-bottom: 1px solid var(--line, #e4e1dc); }
.erd-composer-head > b { color: var(--gold, #b25e00); font: 12px var(--mono, monospace); }
.erd-drop-zone { order: 2; flex: 0 0 auto; min-height: 0; max-height: 150px; overflow-y: auto; overflow-x: hidden; padding: 14px; display: grid; align-content: start; gap: 8px; border: 2px dashed transparent; }
.erd-drop-zone:not(.is-filled) { place-content: center; border-color: rgba(42, 36, 28, .16); margin: 14px; min-height: 140px; border-radius: 6px; }
.erd-drop-zone.is-filled { background: rgba(255, 133, 3, .025); }
.erd-drop-empty { color: var(--ink-mute, #707684); font-size: 12px; text-align: center; }
.erd-section-object { display: flex; align-items: center; gap: 9px; padding: 10px; border: 1px solid var(--line, #e4e1dc); border-radius: 5px; background: #fff; cursor: grab; }
.erd-section-object strong { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.erd-section-object button { width: 24px; height: 24px; border: 0; background: transparent; color: var(--ink-mute, #707684); font-size: 18px; cursor: pointer; }
.erd-section-object button:hover { color: var(--risk, #b42318); }
.erd-section-object.is-active { border-color: var(--gold, #ff8503); box-shadow: inset 0 0 0 1px rgba(255, 133, 3, .22); }
.erd-inline-preview { order: 1; flex: 1 1 0; min-height: 0; margin: 14px 14px 0; border: 1px solid var(--line, #e4e1dc); border-radius: 6px; overflow: hidden; background: #fff; }
.erd-inline-preview-head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid var(--line, #e4e1dc); font-size: 11px; }
.erd-inline-preview-head span { color: var(--ink-mute, #707684); }
.erd-inline-preview-head strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.erd-composer-hint { order: 3; flex: 0 0 auto; margin: 0; padding: 8px 18px 16px; color: var(--ink-mute, #707684); font-size: 11px; line-height: 1.6; }

/* ---------- 统一元数据区（按文件分组，可向下展开） ---------- */
.erd-meta {
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: var(--paper, #faf6ef);
  flex: 0 0 auto;
  max-height: 132px;
  overflow: hidden;
  transition: max-height .3s var(--expo, ease);
}
.erd-meta.is-expanded {
  max-height: min(46vh, 420px);
  overflow: auto;
}
.erd-meta-toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 18px;
  border: 0;
  border-bottom: 1px dashed var(--line, rgba(42, 36, 28, .14));
  background: transparent;
  font-size: 11px;
  color: var(--ink-2, #434a57);
  cursor: pointer;
}
.erd-meta-toggle .emt-title {
  font-family: var(--mono, monospace);
  font-size: 10px;
  letter-spacing: .12em;
  color: var(--ink-mute, #707684);
}
.erd-meta-toggle .emt-title b { color: var(--gold, #ff8503); }
.erd-meta-toggle .emt-hint { margin-left: auto; font-size: 10px; color: var(--ink-placeholder, #b8b0a0); }
.erd-meta-toggle:hover .emt-hint { color: var(--gold, #ff8503); }
.erd-meta-toggle .emt-caret { color: var(--ink-mute, #707684); }
.erd-meta-list {
  display: flex;
  gap: 10px;
  padding: 10px 18px 12px;
  overflow-x: auto;
}
.erd-meta.is-expanded .erd-meta-list { flex-wrap: wrap; overflow-x: visible; }
.erd-meta-card {
  flex: 0 0 auto;
  min-width: 210px;
  max-width: 280px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 3px;
  background: var(--paper-1, #fffdf9);
  padding: 8px 10px;
}
.emc-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  min-width: 0;
}
.emc-type {
  flex: 0 0 auto;
  font-family: var(--mono, monospace);
  font-size: 10px;
  letter-spacing: .08em;
  padding: 1px 6px;
  border-radius: 2px;
}
.emc-type.is-field { color: var(--brand-deep, #b25e00); border: 1px solid var(--line-gold, rgba(200, 147, 42, .4)); background: var(--brand-faint, rgba(255, 133, 3, .08)); }
.emc-type.is-document { color: var(--brand, #2f6fed); border: 1px solid rgba(47, 111, 237, .35); background: rgba(47, 111, 237, .06); }
.emc-type.is-image { color: var(--up, #0e7a4f); border: 1px solid rgba(14, 122, 79, .35); background: rgba(14, 122, 79, .06); }
.emc-name {
  min-width: 0;
  font-size: 11px;
  color: var(--ink, #222735);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.emc-group {
  flex: 0 0 auto;
  margin-left: auto;
  font-size: 10px;
  color: var(--ink-placeholder, #b8b0a0);
}
.emc-fields { margin: 0; display: grid; gap: 3px; }
.emc-field {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 8px;
}
.emc-field dt {
  font-size: 10px;
  color: var(--ink-mute, #707684);
  white-space: nowrap;
}
.emc-field dd {
  margin: 0;
  font-size: 11px;
  color: var(--ink-2, #434a57);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.erd-meta.is-expanded .emc-field dd { white-space: normal; word-break: break-all; }
.emc-field.is-bad dd { color: var(--risk, #b42318); font-weight: 600; }

/* ---------- 主体 ---------- */
.erd-body {
  min-height: 0;
  flex: 1 1 0;
  overflow: hidden;
  padding: 14px 18px 22px;
  display: grid;
  grid-template-columns: minmax(360px, .68fr) minmax(0, 1.32fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 14px;
  align-items: stretch;
}
.erd-candidates { grid-column: 1; }
.erd-materials { grid-column: 1; }
.erd-conclusion {
  grid-column: 2;
  grid-row: 1 / span 2;
  position: sticky;
  top: 0;
  align-self: start;
  min-height: 0;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
}

/* ---------- 发票候选（可能材料包） ---------- */
.erd-sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}
.erd-sec-head h4 {
  margin: 0;
  font-family: var(--mono, monospace);
  font-size: 10px;
  letter-spacing: .14em;
  color: var(--ink-mute, #707684);
  font-weight: 500;
}
.erd-sec-head h4 b { color: var(--gold, #ff8503); }
.erd-sec-note { font-size: 10px; color: var(--ink-placeholder, #b8b0a0); }

.erd-candidate-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}
.erd-candidate {
  position: relative;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 4px;
  background: var(--paper-1, #fffdf9);
  cursor: pointer;
  overflow: hidden;
  transition: all .2s var(--expo, ease);
}
.erd-candidate:hover { border-color: var(--gold, #ff8503); transform: translateY(-1px); }
.erd-candidate.is-focused { border-color: var(--brand, #2f6fed); }
.erd-candidate.is-selected {
  border-color: var(--gold, #ff8503);
  box-shadow: inset 0 0 0 1px rgba(255, 133, 3, .45), 0 10px 22px -18px rgba(178, 94, 0, .5);
  background: var(--brand-faint, rgba(255, 133, 3, .05));
}

/* 候选缩略图 */
.erd-cand-thumb {
  position: relative;
  aspect-ratio: 4 / 3;
  background: rgba(42, 36, 28, .04);
  overflow: hidden;
}
.erd-cand-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.erd-cand-pdf {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  font-family: var(--mono, monospace);
  font-size: 12px;
  letter-spacing: .2em;
  color: var(--ink-mute, #707684);
}
/* 名次序章（#1 最相关） */
.erd-cand-rank {
  position: absolute;
  left: 6px;
  top: 6px;
  padding: 2px 7px;
  border-radius: 2px;
  background: rgba(42, 36, 28, .62);
  color: var(--paper, #faf6ef);
  font-family: var(--mono, monospace);
  font-size: 10px;
  letter-spacing: .06em;
}
/* 选择态对勾 */
.erd-cand-check {
  position: absolute;
  right: 6px;
  top: 6px;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid var(--line-strong, #d9d6d0);
  background: rgba(255, 253, 248, .92);
  color: transparent;
  font-size: 12px;
  transition: all .18s var(--expo, ease);
}
.erd-candidate.is-selected .erd-cand-check {
  background: var(--gold, #ff8503);
  border-color: var(--gold, #ff8503);
  color: #fff;
}

/* 候选信息：文件名 + 相关度 + 匹配理由 */
.erd-cand-info {
  display: grid;
  gap: 4px;
  padding: 8px 10px 10px;
  justify-items: start;
}
.erd-cand-name {
  max-width: 100%;
  font-size: 11px;
  color: var(--ink, #222735);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.erd-cand-score {
  font-family: var(--mono, monospace);
  font-size: 10px;
  letter-spacing: .06em;
  padding: 2px 7px;
  border-radius: 2px;
}
.erd-cand-score.is-high { color: var(--up, #0e7a4f); border: 1px solid rgba(14, 122, 79, .4); background: rgba(14, 122, 79, .07); }
.erd-cand-score.is-mid { color: var(--gold, #ff8503); border: 1px solid var(--line-gold, rgba(200, 147, 42, .4)); background: rgba(255, 214, 90, .08); }
.erd-cand-score.is-low { color: var(--ink-mute, #707684); border: 1px solid var(--line, #e4e1dc); }
.erd-cand-reason {
  font-size: 10px;
  color: var(--ink-mute, #707684);
  line-height: 1.5;
}

/* ---------- 材料包概览分组 ---------- */
.erd-materials {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--glass-bg-strong, rgba(255, 253, 248, .98));
  padding: 4px 0;
}
.erd-material-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 13px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 3px;
  background: var(--paper, #faf6ef);
  color: var(--ink-soft, #57503f);
  font-size: 12px;
  cursor: pointer;
  transition: all .25s var(--expo, ease);
}
.erd-material-tab b {
  font-weight: 600;
  font-family: var(--mono, monospace);
  font-size: 10px;
  color: var(--ink-mute, #707684);
}
.erd-material-tab .erd-tab-sel {
  font-style: normal;
  font-family: var(--mono, monospace);
  font-size: 10px;
  color: var(--brand-deep, #b25e00);
}
.erd-material-tab:hover { border-color: var(--gold, #ff8503); }
.erd-material-tab.is-active {
  border-color: var(--gold, #ff8503);
  background: var(--brand-faint, rgba(255, 133, 3, .08));
  color: var(--brand-deep, #b25e00);
  box-shadow: inset 0 0 0 1px rgba(255, 133, 3, .35);
}
.erd-material-tab.is-active b { color: var(--brand-deep, #b25e00); }

/* ---------- 审批结论 ---------- */
.erd-conclusion {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: var(--r-card, 8px);
  background: var(--paper-1, #fffdf9);
  overflow: hidden;
}
.erd-conclusion-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: linear-gradient(135deg, rgba(255, 133, 3, .08), transparent 60%);
}
.erd-conclusion-kicker {
  display: block;
  color: var(--gold, #ff8503);
  font: 10px var(--mono, monospace);
  letter-spacing: .16em;
}
.erd-conclusion-head h3 { margin: 6px 0 0; font-size: 18px; color: var(--ink, #222735); }
.erd-conclusion-status {
  flex: 0 0 auto;
  padding: 4px 9px;
  border-radius: 999px;
  font-size: 11px;
  border: 1px solid var(--line, #e4e1dc);
  color: var(--ink-mute, #707684);
}
.erd-conclusion-status.is-running { color: var(--gold, #b25e00); border-color: rgba(255, 133, 3, .45); }
.erd-conclusion-status.is-done { color: var(--up, #0e7a4f); border-color: rgba(14, 122, 79, .4); }
.erd-conclusion-status.is-error { color: var(--risk, #b42318); border-color: rgba(180, 35, 24, .4); }
.erd-conclusion-status.is-warning { color: var(--risk, #b42318); border-color: rgba(180, 35, 24, .4); background: rgba(180, 35, 24, .04); }
.erd-review-snapshot { display: flex; flex-wrap: wrap; gap: 6px 12px; padding: 9px 14px; border-bottom: 1px solid var(--line, #e4e1dc); font-size: 10px; color: var(--ink-mute, #707684); }
.erd-review-snapshot b { color: var(--ink, #222735); font-family: var(--mono, monospace); }
.erd-review-snapshot .is-warning, .erd-review-snapshot .is-warning b { color: var(--risk, #b42318); }
.erd-object-metadata {
  flex: 0 0 33%;
  max-height: 33%;
  overflow: auto;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: rgba(47, 111, 237, .025);
}
.erd-object-metadata-head {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: var(--paper-1, #fffdf9);
}
.erd-object-metadata-head strong { display: block; margin-top: 4px; max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.erd-object-metadata-head > span { color: var(--ink-mute, #707684); font-size: 10px; white-space: nowrap; }
.erd-metadata-groups { min-height: 0; }
.erd-metadata-group { border-bottom: 1px solid var(--line, #e4e1dc); }
.erd-metadata-group:last-child { border-bottom: 0; }
.erd-metadata-group h4 { margin: 0; padding: 8px 14px 4px; color: var(--ink, #222735); font-size: 11px; }
.erd-metadata-group h4 small { margin-left: 6px; color: var(--ink-mute, #707684); font-weight: 400; }
.erd-object-metadata-list { margin: 0; padding: 5px 14px 10px; }
.erd-object-metadata-list > div { display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 9px; padding: 6px 0; border-bottom: 1px dashed rgba(42, 36, 28, .12); }
.erd-object-metadata-list > div:last-child { border-bottom: 0; }
.erd-object-metadata-list dt { color: var(--ink-mute, #707684); font-size: 10px; }
.erd-object-metadata-list dd { margin: 0; color: var(--ink, #222735); font-size: 11px; word-break: break-word; }
.erd-object-metadata-list dd > span { display: block; }
.erd-object-metadata-list dd > small { display: block; margin-top: 3px; color: var(--ink-mute, #707684); font-size: 9px; line-height: 1.45; }
.erd-object-metadata-list .is-bad dd { color: var(--risk, #b42318); }
.erd-object-metadata-empty { margin: 0; padding: 18px 14px; color: var(--ink-mute, #707684); font-size: 11px; line-height: 1.6; }
.erd-ai-output { flex: 1 1 0; min-height: 0; display: flex; overflow: hidden; }
.erd-ai-output > * { flex: 1 1 0; min-height: 0; }
.erd-conclusion-empty,
.erd-conclusion-running,
.erd-conclusion-error,
.erd-conclusion-text {
  margin: 0;
  padding: 24px 20px;
  min-height: 0;
  box-sizing: border-box;
  color: var(--ink-mute, #707684);
  font-size: 13px;
  line-height: 1.8;
}
.erd-conclusion-text { overflow: auto; color: var(--ink, #222735); }
.erd-markdown { min-width: 0; }
.erd-markdown h2, .erd-markdown h3, .erd-markdown h4 { margin: 12px 0 6px; color: var(--ink, #222735); line-height: 1.35; }
.erd-markdown h2 { font-size: 16px; }
.erd-markdown h3 { font-size: 14px; }
.erd-markdown h4 { font-size: 13px; }
.erd-markdown p { margin: 0 0 8px; }
.erd-markdown ul, .erd-markdown ol { margin: 0 0 10px; padding-left: 20px; }
.erd-markdown li { margin: 3px 0; }
.erd-markdown code { padding: 1px 4px; border-radius: 3px; background: rgba(42, 36, 28, .07); font-family: var(--mono, monospace); }
.erd-markdown strong { color: var(--ink, #222735); }
.erd-conclusion-error { color: var(--risk, #b42318); }
.erd-conclusion-running { display: flex; align-items: center; gap: 9px; }
.erd-loading-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--gold, #ff8503); animation: erd-pulse 1s ease-in-out infinite; }
@keyframes erd-pulse { 50% { opacity: .3; transform: scale(.75); } }

/* ---------- 旧预览样式（保留兼容，不再作为审批区主内容） ----------
.erd-stage {
  position: relative;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: var(--r-card, 8px);
  background: rgba(42, 36, 28, .04);
  overflow: hidden;
}
.erd-stage-img {
  display: block;
  width: 100%;
  height: min(58vh, 620px);
  min-height: 420px;
  object-fit: contain;
  background: rgba(42, 36, 28, .04);
}
.erd-stage-pdf {
  display: block;
  width: 100%;
  height: min(58vh, 620px);
  min-height: 420px;
  border: 0;
  background: rgba(42, 36, 28, .04);
}
.erd-stage-empty {
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 10;
  color: var(--ink-placeholder, #b8b0a0);
  font-size: 12px;
  border: 1px dashed var(--line-strong, rgba(42, 36, 28, .3));
  border-radius: var(--r-card, 8px);
}
.erd-stage-name {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 6px 10px;
  font-size: 10px;
  color: var(--paper, #faf6ef);
  background: rgba(42, 36, 28, .55);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
*/
/* 虚拟翻页 */
.erd-page-btn {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 34px;
  height: 34px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 50%;
  background: rgba(255, 253, 248, .92);
  color: var(--ink-soft, #57503f);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: all .2s var(--expo, ease);
  box-shadow: 0 6px 18px -10px rgba(42, 36, 28, .5);
}
.erd-page-btn.is-prev { left: 10px; }
.erd-page-btn.is-next { right: 10px; }
.erd-page-btn:hover:not(:disabled) {
  border-color: var(--gold, #ff8503);
  color: var(--brand-deep, #b25e00);
}
.erd-page-btn:disabled { opacity: .35; cursor: default; box-shadow: none; }
.erd-page-indicator {
  position: absolute;
  right: 10px;
  top: 8px;
  padding: 2px 8px;
  border-radius: 2px;
  background: rgba(42, 36, 28, .55);
  color: var(--paper, #faf6ef);
  font-family: var(--mono, monospace);
  font-size: 10px;
  letter-spacing: .06em;
}

/* ---------- 审查动作条 ---------- */
.erd-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 18px;
  border-top: 1px solid var(--line, #e4e1dc);
  background: var(--paper-1, #fffdf9);
}
.erd-foot-summary {
  font-size: 11px;
  color: var(--ink-mute, #707684);
}
.erd-foot-summary b {
  font-family: var(--mono, monospace);
  color: var(--brand-deep, #b25e00);
}
.erd-review-btn {
  height: 40px;
  padding: 0 26px;
  border: 0;
  border-radius: 3px;
  background: var(--gold, #ff8503);
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: .04em;
  cursor: pointer;
  transition: all .2s var(--expo, ease);
  box-shadow: 0 12px 26px -14px rgba(255, 133, 3, .65);
}
.erd-review-btn:hover:not(:disabled) {
  background: var(--brand-deep, #b25e00);
  transform: translateY(-1px);
}
.erd-review-btn:disabled {
  background: var(--line-strong, #d9d6d0);
  color: var(--ink-placeholder, #b8b0a0);
  cursor: default;
  box-shadow: none;
}

@media (max-width: 860px) {
  .evidence-review-drawer { width: 100vw; }
  .erd-head { padding: 0 12px; }
  .erd-title strong { font-size: 15px; }
  .erd-body {
    padding: 12px 12px 16px;
    grid-template-columns: 1fr;
    grid-template-rows: auto auto;
    overflow-y: auto;
  }
  .erd-candidates,
  .erd-materials,
  .erd-composer,
  .erd-material-browser,
  .erd-conclusion,
  .erd-stage {
    grid-column: 1;
    grid-row: auto;
  }
  .erd-material-browser,
  .erd-conclusion { position: relative; min-height: 520px; height: min(68vh, 620px); }
  .erd-composer { height: auto; min-height: 520px; }
  .erd-candidate-list { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
  .erd-materials { overflow-x: auto; flex-wrap: nowrap; }
  .erd-material-tab { flex: 0 0 auto; }
  .erd-payment-strip .eps-amount { margin-left: 0; }
}
</style>
