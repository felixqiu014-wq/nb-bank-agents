<template>
  <section class="rule-knowledge-preview" aria-label="规则知识确认预览">
    <header class="rule-preview-head">
      <div class="rule-preview-title">
        <span class="rule-preview-mark">规</span>
        <div>
          <span class="rule-preview-eyebrow">规则知识库</span>
          <h2>{{ document.name }}</h2>
          <p>{{ document.sizeLabel }} · {{ document.updatedAt }} · 已生成 {{ rules.length }} 条规则</p>
        </div>
      </div>
      <div class="rule-preview-actions">
        <span class="rule-preview-progress">已确认 {{ confirmedCount }}/{{ rules.length }}</span>
        <UiButton size="sm" variant="secondary" @click="showSlices = !showSlices">{{ showSlices ? '规则确认' : '切片预览' }}</UiButton>
        <UiButton size="sm" variant="secondary" :disabled="!rules.length || allConfirmed" @click="confirmAll">全部确认</UiButton>
        <RouterLink class="rule-preview-close" :to="returnLocation" aria-label="返回知识库配置" title="返回知识库配置">×</RouterLink>
      </div>
    </header>

    <p class="rule-preview-intro">请逐条确认审核要点，审核页将严格按已确认且启用的规则执行。</p>

    <div v-if="showSlices" class="rule-slice-preview">
      <div class="rule-slice-preview-head"><strong>切片预览</strong><span>每条切片对应一个条款编号</span></div>
      <article v-for="rule in rules" :key="rule.id" class="rule-slice-row">
        <span class="rule-slice-article">{{ rule.article }}</span>
        <p>{{ rule.text }}</p>
        <button class="rule-confirm-state" :class="{ confirmed: rule.confirmed }" type="button" :aria-pressed="rule.confirmed" :title="rule.confirmed ? '取消确认' : '确认规则'" @click="toggleConfirmed(rule.id)">{{ rule.confirmed ? '已确认' : '待确认' }}</button>
      </article>
    </div>

    <div v-else-if="rules.length" class="rule-preview-groups">
      <section v-for="group in groupedRules" :key="group.group" class="rule-preview-group">
        <header><h3>{{ group.group }}</h3><span>{{ group.rules.length }}</span></header>
        <div class="rule-preview-list">
          <article v-for="rule in group.rules" :key="rule.id" class="rule-preview-row" :class="{ confirmed: rule.confirmed, disabled: !rule.enabled }">
            <span class="rule-slice-article">{{ rule.article }}</span>
            <p>{{ rule.text }}</p>
            <div class="rule-row-actions">
              <button class="rule-confirm-state" :class="{ confirmed: rule.confirmed }" type="button" :aria-pressed="rule.confirmed" :title="rule.confirmed ? '取消确认' : '确认规则'" @click="toggleConfirmed(rule.id)">{{ rule.confirmed ? '已确认' : '待确认' }}</button>
              <button class="rule-enabled-toggle" type="button" role="switch" :aria-checked="rule.enabled" :title="rule.enabled ? '停用规则' : '启用规则'" @click="toggleEnabled(rule.id)"><i aria-hidden="true"></i></button>
              <button class="rule-remove-button" type="button" aria-label="删除规则" title="删除规则" @click="removeRule(rule.id)">×</button>
            </div>
          </article>
        </div>
      </section>
    </div>
    <div v-else class="rule-preview-empty">当前文档暂无可确认规则</div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import UiButton from '../ui/UiButton.vue';
import { ruleGroupRank } from '../../bot/rule-knowledge';
import type { AgentKnowledgeDocument, AgentKnowledgeRule } from '../../domain/agent-knowledge-base';

const props = defineProps<{ document: AgentKnowledgeDocument; returnLocation: RouteLocationRaw }>();
const emit = defineEmits<{ update: [rules: AgentKnowledgeRule[]] }>();
const showSlices = ref(false);
const rules = computed(() => props.document.rules || []);
const confirmedCount = computed(() => rules.value.filter(rule => rule.confirmed).length);
const allConfirmed = computed(() => rules.value.length > 0 && confirmedCount.value === rules.value.length);
const groupedRules = computed(() => {
  const groups = new Map<string, AgentKnowledgeRule[]>();
  rules.value.forEach(rule => groups.set(rule.group, [...(groups.get(rule.group) || []), rule]));
  return [...groups.entries()]
    .sort((a, b) => ruleGroupRank(a[0]) - ruleGroupRank(b[0]))
    .map(([group, grouped]) => ({ group, rules: grouped }));
});

function updateRules(nextRules: AgentKnowledgeRule[]): void { emit('update', nextRules); }
function confirmAll(): void { updateRules(rules.value.map(rule => ({ ...rule, confirmed: true }))); }
function toggleConfirmed(id: string): void { updateRules(rules.value.map(rule => rule.id === id ? { ...rule, confirmed: !rule.confirmed } : rule)); }
function toggleEnabled(id: string): void { updateRules(rules.value.map(rule => rule.id === id ? { ...rule, enabled: !rule.enabled } : rule)); }
function removeRule(id: string): void { updateRules(rules.value.filter(rule => rule.id !== id)); }
</script>

<style scoped>
.rule-knowledge-preview { min-width: 0; overflow: hidden; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper-1); box-shadow: var(--elev-1); }
.rule-preview-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; padding: 20px 24px 16px; border-bottom: 1px solid var(--line); }
.rule-preview-title { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
.rule-preview-mark { display: inline-grid; place-items: center; width: 38px; height: 38px; flex: 0 0 38px; border: 1px solid var(--line-gold); border-radius: var(--r-ctrl); background: var(--brand-faint); color: var(--brand-deep); font-size: 16px; }
.rule-preview-title > div { display: grid; min-width: 0; gap: 5px; }
.rule-preview-eyebrow { color: var(--brand); font-family: var(--mono); font-size: 9px; letter-spacing: .12em; }
.rule-preview-title h2 { margin: 0; overflow-wrap: anywhere; font-family: var(--serif); font-size: 20px; }
.rule-preview-title p { margin: 0; color: var(--ink-mute); font-size: 11px; }
.rule-preview-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; flex: 0 0 auto; }
.rule-preview-progress { padding: 7px 10px; border: 1px dashed var(--line-gold); border-radius: 99px; color: var(--brand-deep); font-family: var(--mono); font-size: 10px; white-space: nowrap; }
.rule-preview-close { display: inline-grid; place-items: center; width: var(--ctrl-h-sm); height: var(--ctrl-h-sm); border: 1px solid var(--line); border-radius: var(--r-ctrl); color: var(--ink-mute); font-size: 20px; line-height: 1; text-decoration: none; }
.rule-preview-close:hover { border-color: var(--risk); color: var(--risk); }
.rule-preview-intro { margin: 0; padding: 14px 24px 4px; color: var(--ink-mute); font-size: 11px; }
.rule-preview-groups, .rule-slice-preview { padding: 0 24px 24px; }
.rule-preview-group { margin-top: 16px; }
.rule-preview-group > header, .rule-slice-preview-head { display: flex; align-items: baseline; gap: 9px; padding: 0 0 9px; border-bottom: 1px dashed var(--line-strong); }
.rule-preview-group > header h3, .rule-slice-preview-head strong { margin: 0; color: var(--brand-deep); font-family: var(--serif); font-size: 16px; }
.rule-preview-group > header span { color: var(--ink-mute); font-family: var(--mono); font-size: 10px; }
.rule-preview-list { display: grid; }
.rule-preview-row, .rule-slice-row { display: grid; grid-template-columns: 112px minmax(0, 1fr) auto; align-items: center; gap: 18px; min-width: 0; padding: 13px 0; border-bottom: 1px dashed var(--line); }
.rule-preview-row.confirmed { background: linear-gradient(90deg, transparent, rgba(95, 143, 86, .035)); }
.rule-preview-row.disabled { opacity: .58; }
.rule-slice-article { display: inline-flex; align-items: center; justify-content: center; min-height: 24px; padding: 0 9px; border: 1px solid var(--line-gold); border-radius: var(--r-ctrl); background: var(--brand-faint); color: var(--brand-deep); font-family: var(--mono); font-size: 10px; white-space: nowrap; }
.rule-preview-row p, .rule-slice-row p { min-width: 0; margin: 0; color: var(--ink-soft); font-size: 12px; line-height: 1.7; }
.rule-row-actions { display: inline-flex; align-items: center; justify-content: flex-end; gap: 10px; min-width: 168px; }
.rule-confirm-state { padding: 5px 9px; border: 1px dashed var(--line-gold); border-radius: 99px; background: transparent; color: var(--brand-deep); cursor: pointer; font: inherit; font-size: 10px; white-space: nowrap; }
.rule-confirm-state:hover { border-color: var(--brand); background: var(--brand-faint); }
.rule-confirm-state.confirmed { border-style: solid; border-color: rgba(96, 172, 91, .45); color: var(--up); }
.rule-confirm-state.confirmed:hover { border-color: var(--up); background: rgba(96, 172, 91, .08); }
.rule-enabled-toggle { position: relative; width: 42px; height: 22px; padding: 0; border: 1px solid var(--brand); border-radius: 99px; background: var(--brand-faint); cursor: pointer; }
.rule-enabled-toggle i { position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: var(--brand); transition: transform .18s var(--expo); }
.rule-enabled-toggle[aria-checked="true"] i { transform: translateX(19px); }
.rule-enabled-toggle[aria-checked="true"] { background: var(--brand); }
.rule-enabled-toggle[aria-checked="true"] i { background: var(--paper-1); }
.rule-remove-button { display: inline-grid; place-items: center; width: 30px; height: 30px; border: 1px solid var(--line); border-radius: var(--r-ctrl); background: var(--paper-1); color: var(--ink-mute); cursor: pointer; font-size: 18px; line-height: 1; }
.rule-remove-button:hover { border-color: var(--risk); color: var(--risk); }
.rule-slice-preview-head { justify-content: space-between; margin-top: 16px; }
.rule-slice-preview-head span { color: var(--ink-mute); font-size: 10px; }
.rule-preview-empty { margin: 16px 24px 24px; padding: 36px 20px; border: 1px dashed var(--line-strong); color: var(--ink-mute); font-size: 11px; text-align: center; }
@media (max-width: 720px) { .rule-preview-head { flex-direction: column; } .rule-preview-actions { justify-content: flex-start; } .rule-preview-row, .rule-slice-row { grid-template-columns: 82px minmax(0, 1fr); gap: 10px; } .rule-row-actions { grid-column: 2; justify-content: flex-start; min-width: 0; } }
@media (prefers-reduced-motion: reduce) { .rule-enabled-toggle i { transition: none; } }
</style>
