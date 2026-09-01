<template>
  <div v-if="open" class="modal-layer">
    <section class="modal" role="dialog" aria-modal="false" style="width:min(780px,calc(100vw - 48px))">
      <div class="modal-head">
        <div>
          <h2>融资分析报告</h2>
          <p ref="reportSub">系统默认模版 · 流式生成中…</p>
        </div>
        <button class="close-btn" type="button" aria-label="关闭" @click="close">×</button>
      </div>
      <div class="modal-body">
        <article class="report-doc" ref="reportDoc"></article>
        <div v-if="!readonly" class="report-ai-editor">
          <label for="reportEditInstruction">AI 修改报告</label>
          <div class="report-ai-editor-row">
            <input
              id="reportEditInstruction"
              v-model="reportInstruction"
              type="text"
              placeholder="例如：把利率风险写得更保守，并保留所有数字"
              :disabled="reportRunning"
              @keydown.enter.prevent="runReportEditFromInput"
            />
            <button class="soft-btn" type="button" :disabled="reportRunning || !reportInstruction.trim()" @click="runReportEditFromInput">
              {{ reportRunning ? 'AI 改写中…' : '生成修改草案' }}
            </button>
          </div>
          <p class="report-ai-editor-hint">AI 只生成候选草案，必须点击「采纳 AI 修改」才会写入当前快照。</p>
        </div>
      </div>
      <div class="modal-foot">
        <button v-if="!readonly" class="ghost-btn" type="button" :disabled="!reportPreview || reportRunning" @click="adoptReportEdit">采纳 AI 修改</button>
        <button class="ghost-btn" type="button" :disabled="reportRunning" @click="close">关闭</button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { FinancingReportController } from '../../composables/financing/useFinancingReport';

const props = defineProps<{
  open: boolean;
  controller: FinancingReportController;
  /** 只读查看模式：隐藏 AI 修改与采纳操作，仅展示报告内容。 */
  readonly?: boolean;
}>();

const reportSub = ref<HTMLElement | null>(null);
const reportDoc = ref<HTMLElement | null>(null);
const reportInstruction = props.controller.reportInstruction;
const reportPreview = props.controller.reportPreview;
const reportRunning = props.controller.reportRunning;
const reportReady = props.controller.reportReady;

function syncRefs(): void {
  props.controller.attachReportElements(reportSub.value, reportDoc.value);
}

function close(): void {
  props.controller.cancelReportEdit();
  emit('close');
}

function runReportEditFromInput(): void {
  void props.controller.runReportEditFromInput();
}

function adoptReportEdit(): void {
  props.controller.adoptReportEdit();
}

const emit = defineEmits<{ close: [] }>();

onMounted(syncRefs);
watch([reportSub, reportDoc], syncRefs);
onBeforeUnmount(() => {
  props.controller.detachReportElements(reportSub.value, reportDoc.value);
});

defineExpose({
  reportReady,
  refreshAfterDataChange: () => props.controller.refreshAfterDataChange()
});
</script>
