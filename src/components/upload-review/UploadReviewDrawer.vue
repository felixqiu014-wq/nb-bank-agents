<template>
  <Teleport to="body">
    <Transition name="urd">
      <div v-if="open" class="upload-review-drawer-layer" @pointerdown.self="close">
        <section class="upload-review-drawer-panel" role="dialog" aria-modal="false" :aria-label="title">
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
              @ready="$emit('ready')"
              @confirmed="handleConfirmed"
              @error="$emit('error', $event)"
            />
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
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
}

withDefaults(defineProps<Props>(), {
  source: '',
  scene: '',
  title: '上传资料',
  subtitle: '解析、字段映射与确认均在此完成，完成后返回当前看板'
});

const emit = defineEmits<{
  'update:open': [value: boolean];
  ready: [];
  confirmed: [payload: UploadReviewConfirmedPayload];
  error: [error: Error];
}>();

function close(): void {
  emit('update:open', false);
}

function handleConfirmed(payload: UploadReviewConfirmedPayload): void {
  emit('confirmed', payload);
}
</script>

<style>
/* 透明全屏点击层负责接收面板外的关闭操作，面板本身保持右侧布局。 */
.urd-enter-active, .urd-leave-active { transition: transform .38s var(--expo, ease), opacity .3s var(--expo, ease); }
.urd-enter-from, .urd-leave-to { transform: translateX(56px); opacity: 0; }
.upload-review-drawer-layer {
  position: fixed;
  inset: 0;
  z-index: var(--z-drawer);
  display: flex;
  justify-content: flex-end;
  pointer-events: auto;
}
.upload-review-drawer-panel {
  position: relative;
  /* 阶段式宽度：上传阶段只有上传卡（窄幅）；进入审阅后扩为全幅（见下方 :has 规则） */
  width: min(780px, calc(100vw - 38px));
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  /* 透明点击层不改变背景视觉，面板本身保持独立背景。 */
  background: var(--glass-bg-strong, rgba(255, 253, 248, .98));
  border-left: 1px solid var(--line-strong, #d9d6d0);
  box-shadow: -22px 0 60px -34px rgba(42, 36, 28, .55);
  transition: width .45s var(--expo, ease);
}
.upload-review-drawer-panel:has(.review-canvas.show) {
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
  .upload-review-drawer-panel { width: 100vw; }
  .upload-review-drawer-head { padding: 0 12px; }
  .upload-review-drawer-title strong { font-size: 15px; }
}
</style>
