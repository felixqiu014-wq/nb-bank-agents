<template>
  <Teleport to="body">
    <Transition name="urd">
      <section v-if="open" ref="drawerEl" class="upload-review-drawer" role="dialog" aria-modal="false" :aria-label="title">
        <header class="upload-review-drawer-head">
          <div class="upload-review-drawer-title">
            <strong>{{ title }}</strong>
            <span>{{ subtitle }}</span>
          </div>
          <div class="upload-review-drawer-actions">
            <button class="ghost-btn" type="button" @click="close">返回看板</button>
            <button class="upload-review-drawer-close" type="button" aria-label="关闭上传抽屉" @click="close">×</button>
          </div>
        </header>
        <div class="upload-review-drawer-body">
          <UploadReviewPanel
            :target="target"
            :source="source"
            :scene="scene"
            mode="drawer"
            @ready="handlePanelReady"
            @confirmed="handleConfirmed"
            @error="$emit('error', $event)"
          />
        </div>
      </section>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import UploadReviewPanel, {
  type UploadReviewConfirmedPayload,
  type UploadReviewTarget
} from './UploadReviewPanel.vue';

interface Props {
  open: boolean;
  target: UploadReviewTarget;
  source?: string;
  scene?: string;
  title?: string;
  subtitle?: string;
  /** 「查看模式」文件清单：传入时抽屉打开后直接把这些文件送入审阅链路（跳过上传卡），
   * 复用 UploadReviewPanel 既有「文件 → 审阅」链路；为空则保持原上传流程。 */
  viewFiles?: UploadReviewViewFile[];
}

/** 查看模式文件：fileName 为页签/图片 alt 展示名，url 为图片地址（如 /data/reimburse-samples/invoice-kfc.png）。 */
export interface UploadReviewViewFile {
  fileName: string;
  url: string;
  /** 槽位归属（发票/支付记录等），用于卡片包分组与页签切换。 */
  slotId?: string;
  slotLabel?: string;
}

const props = withDefaults(defineProps<Props>(), {
  source: '',
  scene: '',
  title: '上传资料',
  subtitle: '解析、字段映射与确认均在此完成，完成后返回当前看板',
  viewFiles: () => []
});

const emit = defineEmits<{
  'update:open': [value: boolean];
  ready: [];
  confirmed: [payload: UploadReviewConfirmedPayload];
  error: [error: Error];
}>();

const drawerEl = ref<HTMLElement | null>(null);

function close(): void {
  emit('update:open', false);
}

function handleConfirmed(payload: UploadReviewConfirmedPayload): void {
  emit('confirmed', payload);
}

/** 查看模式：把外部传入的图片文件直接送入 legacy 审阅链路（fetch → File → handleFiles），
 * 复用 UploadReviewPanel 既有的「文件 → 解析 → 审阅画布」链路，不新建任何上传流程。 */
async function assignViewFiles(): Promise<void> {
  const api = window.uploadReviewPageApi as { handleFiles?: (sources: unknown[]) => unknown } | undefined;
  if (!api?.handleFiles) return;
  const sources: unknown[] = [];
  for (const viewFile of props.viewFiles) {
    try {
      const response = await fetch(viewFile.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const file = new File([blob], viewFile.fileName, { type: blob.type || 'image/jpeg' });
      sources.push({
        file,
        uploadId: `view-${viewFile.fileName}`,
        slotId: viewFile.slotId || '',
        slotLabel: viewFile.slotLabel || ''
      });
    } catch {
      emit('error', new Error(`发票/支付记录图片加载失败：${viewFile.fileName}`));
    }
  }
  if (sources.length) api.handleFiles(sources);
}

/** 面板 legacy 链路就绪：正常转发 ready；「查看模式」下随即把文件送入审阅。 */
function handlePanelReady(): void {
  emit('ready');
  if (props.viewFiles.length) void assignViewFiles();
}

/* ---------- 点击抽屉外部自动收起 ---------- */
function onGlobalPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null;
  const root = drawerEl.value;
  if (!root || !target) return;
  // 支付项链接（清单内「支付记录」按钮）：点击由宿主 openPaymentReview 切换到对应单据，
  // 不视为「点击抽屉外部收起」——否则 pointerdown 先关闭、click 再重开，造成闪烁/竞态。
  if (target instanceof Element && typeof target.closest === 'function' && target.closest('.cc-payment-link')) return;
  // 点击目标不在抽屉内部（含 Teleport 到 body 的抽屉本体），则收起。
  if (!root.contains(target)) {
    close();
  }
}

watch(
  () => props.open,
  open => {
    if (open) {
      // 打开后下一个 tick 再挂监听，避免触发本次打开点击。
      requestAnimationFrame(() => document.addEventListener('pointerdown', onGlobalPointerDown, true));
    } else {
      document.removeEventListener('pointerdown', onGlobalPointerDown, true);
    }
  }
);

/** 抽屉已打开时切换报销单（宿主重新传入 viewFiles）：重新把图片送入审阅链路，刷新为新的单据内容。 */
watch(
  () => props.viewFiles,
  (files, prev) => {
    if (files === prev) return;
    if (props.open && files.length) void assignViewFiles();
  }
);

onMounted(() => {
  if (props.open) document.addEventListener('pointerdown', onGlobalPointerDown, true);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onGlobalPointerDown, true);
});
</script>

<style>
/* 无蒙版抽屉：只保留右侧内容面板，不阻挡背景交互。 */
.urd-enter-active, .urd-leave-active { transition: transform .38s var(--expo, ease), opacity .3s var(--expo, ease); }
.urd-enter-from, .urd-leave-to { transform: translateX(56px); opacity: 0; }
.upload-review-drawer {
  position: fixed;
  top: 0;
  right: 0;
  z-index: var(--z-drawer);
  /* 阶段式宽度：上传阶段只有上传卡（窄幅）；进入审阅后扩为全幅（见下方 :has 规则） */
  width: min(780px, calc(100vw - 38px));
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  /* 仅保留抽屉面板本身，不创建背景蒙版或模糊层。 */
  background: var(--glass-bg-strong, rgba(255, 253, 248, .98));
  border-left: 1px solid var(--line-strong, #d9d6d0);
  box-shadow: -22px 0 60px -34px rgba(42, 36, 28, .55);
  transition: width .45s var(--expo, ease);
}
.upload-review-drawer:has(.review-canvas.show) {
  width: min(1180px, calc(100vw - 38px));
}
.upload-review-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 58px;
  padding: 0 18px;
  border-bottom: 1px solid var(--line, #e4e1dc);
  background: transparent;
}
.upload-review-drawer-title { min-width: 0; }
.upload-review-drawer-title strong {
  display: block;
  color: var(--ink, #222735);
  font-family: var(--serif, serif);
  font-size: 17px;
}
.upload-review-drawer-title span {
  display: block;
  margin-top: 3px;
  color: var(--ink-mute, #707684);
  font-size: 10px;
}
.upload-review-drawer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.upload-review-drawer-close {
  width: 32px;
  height: 32px;
  border: 1px solid var(--line, #e4e1dc);
  border-radius: 2px;
  background: transparent;
  color: var(--ink-mute, #707684);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}
.upload-review-drawer-close:hover {
  color: var(--risk, #f24b44);
  border-color: rgba(242, 75, 68, .4);
}
.upload-review-drawer-body {
  min-height: 0;
  flex: 1;
  overflow: auto;
}
.upload-review-drawer-body :deep(.upload-review-panel) {
  min-height: 100%;
}
@media (max-width: 720px) {
  .upload-review-drawer { width: 100vw; }
  .upload-review-drawer-head { padding: 0 12px; }
  .upload-review-drawer-title strong { font-size: 15px; }
}
</style>
