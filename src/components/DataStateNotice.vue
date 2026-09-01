<template>
  <!--
    R4 状态收敛（审阅架构重构计划 §R4）：本组件职责收敛为「空态专用」。
    - empty：保留空态卡 + 上传入口（业务数据缺失时的唯一引导）；
    - uploaded：不再渲染 banner——业务态的数据来源提示已由各页 SnapshotCapsule
      快照胶囊统一表达（如「台账看板 · 业务数据」），此处再渲染即重复。
  -->
  <section v-if="source === 'empty'" class="data-state data-state-empty" role="status">
    <span class="data-state-kicker">DATA REQUIRED</span>
    <h2>暂无可用业务数据</h2>
    <p>{{ readonly ? '当前结果没有已确认的业务数据。' : '当前没有已确认的业务数据，请先完成资料上传与审阅。' }}</p>
    <div v-if="!readonly" class="data-state-actions">
      <RouterLink class="data-state-action" :to="uploadRoute">上传资料</RouterLink>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

const props = defineProps<{
  source: 'uploaded' | 'empty';
  target: string;
  /** 只读查看模式（任务链路进入）：隐藏上传引导，仅保留空态说明。 */
  readonly?: boolean;
}>();

const uploadRoute = computed(() => ({
  name: 'upload-review',
  query: { target: props.target }
}));
</script>

<style scoped>
.data-state {
  border: 1px solid var(--line, rgba(42, 36, 28, 0.14));
  background: var(--paper-1, rgba(255, 255, 255, 0.9));
  color: var(--ink, #2a241c);
}

.data-state-empty {
  margin-top: 20px;
  padding: 48px;
  text-align: center;
}

.data-state-empty h2 {
  margin: 8px 0;
  font-size: 24px;
}

.data-state-empty p {
  margin: 0 auto 24px;
  color: var(--ink-mute, #8f8674);
}

.data-state-kicker {
  color: var(--brand, #ff8503);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
}

.data-state-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
}

/* 主行动：暖橙体系（与全站 .primary-btn 同语义），不再使用旧墨金冷色块 */
.data-state-action {
  display: inline-flex;
  align-items: center;
  height: 40px;
  padding: 0 20px;
  border: 1px solid var(--brand, #ff8503);
  border-radius: var(--r-ctrl, 3px);
  background: linear-gradient(135deg, var(--brand-soft, #ffb60a), var(--brand, #ff8503));
  color: #fff;
  font-size: 12px;
  letter-spacing: .1em;
  text-decoration: none;
  transition: filter .25s var(--expo, ease), transform .25s var(--expo, ease), box-shadow .25s var(--expo, ease);
}

.data-state-action:hover {
  filter: brightness(1.06);
  transform: translateY(-1px);
  box-shadow: var(--shadow-brand, 0 12px 28px -10px rgba(255, 133, 3, .35));
}

.data-state-action:active {
  transform: translateY(0) scale(.98);
  box-shadow: none;
}
</style>
