<template>
  <span
    class="gloss-term"
    :class="[`is-${variant}`, { 'has-entry': hasEntry }]"
    :tabindex="hasEntry ? 0 : undefined"
    :aria-describedby="hasEntry ? bubbleId : undefined"
  >
    <span v-if="variant === 'icon'" class="gloss-ico" aria-hidden="true">ⓘ</span>
    <slot v-else>{{ term }}</slot>
    <span v-if="hasEntry" class="gloss-bubble" :id="bubbleId" role="tooltip">{{ entry?.brief }}</span>
  </span>
</template>

<script setup lang="ts">
// 全站唯一术语 tooltip 组件（scope-rails-spec §1.3 GlossTooltip + TermDict）。
// 用法 A：<GlossTooltip term="LPR">LPR</GlossTooltip> 包文本（虚线底）；
// 用法 B：<GlossTooltip term="敞口" variant="icon" />（升级 page-shell .info-tip 的 ⓘ 形态）；
// 用法 C（v-gloss 指令）生成的 DOM 复用下方 .gloss-term/.gloss-bubble 全局类。
// 气泡样式为公共件，业务页禁止新写气泡（原则一）。
import { computed } from 'vue';
import { useId } from 'vue';
import { lookupTerm } from '../../data/term-dict';

const props = withDefaults(
  defineProps<{ term: string; variant?: 'text' | 'icon' }>(),
  { variant: 'text' }
);

const entry = computed(() => lookupTerm(props.term));
const hasEntry = computed(() => Boolean(entry.value));
const bubbleId = `gloss-${useId()}`;
</script>

<style>
/* ================= GlossTooltip 术语提示（规格 §1.3） =================
   全局类：GlossTooltip 组件与 v-gloss 指令生成 DOM 共用同一套气泡样式（原则一）。
   仅使用 system.css token；动效 opacity .18s var(--expo)；窄屏气泡 max-width:min(260px,80vw)。 */
.gloss-term {
  position: relative;
  display: inline-flex;
  align-items: baseline;
  cursor: help;
}
.gloss-term.is-text { border-bottom: 1px dashed var(--line-gold); }
/* ⓘ 图标变体：继承 .info-tip 的 16px 圆 + hover 品牌色形态，气泡用统一 --ink 底 */
.gloss-term.is-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-left: 4px;
  border: 1px solid var(--ink-mute);
  border-radius: 50%;
  color: var(--ink-mute);
  font-size: 10px;
  font-weight: 700;
  vertical-align: middle;
  flex-shrink: 0;
}
.gloss-term.is-icon:hover,
.gloss-term.is-icon:focus-visible {
  border-color: var(--gold);
  color: var(--gold);
  background: var(--paper-1);
}
.gloss-term .gloss-ico { font-style: normal; line-height: 1; }

.gloss-bubble {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%);
  width: max-content;
  max-width: min(260px, 80vw);
  padding: 8px 12px;
  border-radius: 4px;
  background: var(--ink);
  color: var(--paper-1);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.6;
  text-align: left;
  white-space: normal;
  box-shadow: var(--elev-2);
  z-index: var(--z-popover);
  pointer-events: none;
  opacity: 0;
  transition: opacity .18s var(--expo);
}
/* 三角箭头指向触发元素 */
.gloss-bubble::before {
  content: "";
  position: absolute;
  top: 100%;
  left: 50%;
  margin-left: -5px;
  border: 5px solid transparent;
  border-top-color: var(--ink);
}
/* hover 与键盘 focus 均触发（评审 23：键盘可达） */
.gloss-term:hover .gloss-bubble,
.gloss-term:focus-visible .gloss-bubble { opacity: 1; }
</style>
