<template>
  <div class="platform-page"><PlatformRail active="agents" /><main id="main-content" class="platform-main"><PlatformHeader title="我的 Agent" subtitle="从这里开始使用已开通的业务 Agent" />
    <section v-if="recentAgents.length" class="platform-section recent-agents-section">
      <div class="platform-section-head"><div><h2>最近使用</h2></div></div>
      <div class="agent-workspace-grid" aria-label="最近使用">
        <article v-for="agent in recentAgents" :key="agent.key" class="agent-workspace-card">
          <button class="agent-workspace-card-main" type="button" @click="openAgentIntro(agent.key)">
            <h3>{{ agent.name }}</h3><p>{{ agent.shortDescription }}</p>
          </button>
          <div class="agent-workspace-foot"><span class="agent-workspace-owner">{{ agent.owner }}</span><UiButton class="agent-workspace-action" variant="quiet" @click="openAgentIntro(agent.key)">进入 Agent</UiButton></div>
        </article>
      </div>
    </section>
    <section class="platform-toolbar"><div><h2>全部可用 Agent</h2><p>{{ user.departmentName }}</p></div><div class="platform-toolbar-actions"><input v-model="query" class="platform-search" type="search" placeholder="搜索 Agent" aria-label="搜索 Agent" /></div></section>
    <div v-if="agentGroups.length" class="agent-category-list" aria-label="全部可用 Agent 分类">
      <section v-for="group in agentGroups" :key="group.category" class="agent-category-section" :aria-label="`${group.category} Agent`">
        <div class="platform-section-head agent-category-head"><div><h2>{{ group.category }}</h2></div><span>{{ group.agents.length }} 个 Agent</span></div>
        <div class="agent-workspace-grid">
          <article v-for="agent in group.agents" :key="agent.key" class="agent-workspace-card" :class="{ 'is-planned': agent.status === 'planned' }">
            <button v-if="agent.status !== 'planned'" class="agent-workspace-card-main" type="button" @click="openAgentIntro(agent.key)">
              <h3>{{ agent.name }}</h3><p>{{ agent.shortDescription }}</p>
            </button>
            <div v-else class="agent-workspace-card-main is-static">
              <h3>{{ agent.name }}</h3><p>{{ agent.shortDescription }}</p>
            </div>
            <div class="agent-workspace-foot"><span class="agent-workspace-owner">{{ agent.owner }}</span><UiButton v-if="agent.status !== 'planned'" class="agent-workspace-action" variant="quiet" @click="openAgentIntro(agent.key)">进入 Agent</UiButton><UiButton v-else class="agent-workspace-action" variant="quiet" disabled>待建设</UiButton></div>
          </article>
        </div>
      </section>
    </div>
    <section v-if="!directoryAgents.length" class="empty-state">没有找到可用的 Agent</section>
  </main></div>

  <div v-if="selectedAgent" class="agent-intro-layer" role="presentation" @click.self="closeAgentIntro">
    <aside class="agent-intro-panel" role="dialog" aria-modal="true" aria-labelledby="agent-intro-title">
      <header class="agent-intro-head">
        <div>
          <span class="agent-intro-kicker">{{ selectedAgent.category }}</span>
          <h2 id="agent-intro-title">{{ selectedAgent.name }}</h2>
          <p>{{ selectedAgent.description }}</p>
        </div>
        <button class="agent-intro-close" type="button" aria-label="关闭 Agent 介绍" @click="closeAgentIntro">×</button>
      </header>

      <div class="agent-intro-body">
        <section class="agent-intro-facts" aria-label="Agent 信息">
          <div><strong>{{ selectedAgent.owner }}</strong><span>负责团队</span></div>
          <div><strong>{{ selectedAgent.capabilities.length }} 项</strong><span>业务能力</span></div>
        </section>

        <section class="agent-intro-section agent-intro-model-section" aria-label="模型能力">
          <div v-if="selectedAgentRuntime" class="agent-intro-model">
            <div class="agent-intro-model-primary"><div><span>当前模型</span><strong>{{ selectedAgentRuntime.model }}</strong></div><span class="agent-intro-model-provider">{{ selectedAgentRuntime.provider }}</span></div>
            <div class="agent-intro-model-grid">
              <div><strong>{{ selectedAgentRuntime.temperature }}</strong><span>温度</span></div>
              <div><strong>{{ formatTokenCount(selectedAgentRuntime.contextWindow) }}</strong><span>上下文窗口</span></div>
              <div><strong>{{ formatTokenCount(selectedAgentRuntime.maxTokens) }}</strong><span>最大输出</span></div>
              <div><strong>{{ selectedAgentRuntime.historyTurns }} 轮</strong><span>历史轮数</span></div>
            </div>
            <div class="agent-intro-model-flags"><span>{{ selectedAgentRuntime.stream ? '流式输出' : '非流式输出' }}</span><span>{{ selectedAgentRuntime.detail ? '详细回答' : '标准回答' }}</span></div>
          </div>
          <p v-else class="agent-intro-model-empty">当前 Agent 尚未配置模型。</p>
        </section>

        <section class="agent-intro-section">
          <div class="agent-intro-section-head"><span>能力范围</span><span>{{ selectedAgent.template === 'review' ? '审核型 Agent' : selectedAgent.template === 'dashboard' ? '看板型 Agent' : '业务 Agent' }}</span></div>
          <div class="agent-intro-capabilities">
            <div v-for="capability in selectedAgent.capabilities" :key="capability.key" class="agent-intro-capability">
              <span aria-hidden="true">◇</span>
              <div><strong>{{ capability.name }}</strong><p>{{ capability.description }}</p></div>
            </div>
          </div>
        </section>

        <section class="agent-intro-section">
          <div class="agent-intro-section-head"><span>适用标签</span></div>
          <div class="agent-intro-tags"><span v-for="tag in selectedAgent.tags" :key="tag">{{ tag }}</span></div>
        </section>
      </div>

      <footer class="agent-intro-foot">
        <UiButton @click="closeAgentIntro">返回</UiButton>
        <UiButton variant="primary" @click="enterSelectedAgent">进入 Agent</UiButton>
      </footer>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter, type RouteLocationRaw } from 'vue-router';
import PlatformHeader from '../components/PlatformHeader.vue';
import PlatformRail from '../components/PlatformRail.vue';
import UiButton from '../components/ui/UiButton.vue';
import { loadConfig } from '../bot/ai-config-data';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import type { AgentManifest } from '../domain/agent-platform';
import { AGENT_CATEGORY_ORDER } from '../domain/agent-identity';
import '../styles/platform.css';

const router = useRouter();
const { user, availableAgents, agents, tasks, runAgent } = useAgentPlatform();
const aiConfig = loadConfig();
const query = ref('');
const selectedAgentKey = ref<string | null>(null);
const matchesQuery = (agent: AgentManifest): boolean => agent.name.includes(query.value.trim());
const visibleAgents = computed(() => availableAgents.value.filter(matchesQuery));
// 待建设 Agent 仅作目录展示：不受部门开通策略限制，也不开放「进入 Agent」入口。
const plannedAgents = computed(() => agents.value.filter(agent => agent.status === 'planned').filter(matchesQuery));
const directoryAgents = computed(() => [...visibleAgents.value, ...plannedAgents.value]);
const agentGroups = computed(() => AGENT_CATEGORY_ORDER
  .map(category => ({ category, agents: directoryAgents.value.filter(agent => agent.category === category) }))
  .filter(group => group.agents.length));
const recentAgents = computed(() => {
  const availableByKey = new Map(availableAgents.value.map(agent => [agent.key, agent]));
  const recentKeys = [...tasks.value]
    .sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime())
    .map(task => task.agentKey)
    .filter((key, index, keys) => keys.indexOf(key) === index);
  return recentKeys
    .map(key => availableByKey.get(key))
    .filter((agent): agent is AgentManifest => Boolean(agent))
    .filter(matchesQuery);
});
const selectedAgent = computed(() => availableAgents.value.find(agent => agent.key === selectedAgentKey.value) || null);
const selectedAgentRuntime = computed(() => selectedAgent.value ? aiConfig.bots[selectedAgent.value.key]?.runtime || null : null);

function openAgentIntro(agentKey: string): void { selectedAgentKey.value = agentKey; }
function closeAgentIntro(): void { selectedAgentKey.value = null; }
function formatTokenCount(value: number): string { return `${value.toLocaleString('zh-CN')} tokens`; }
const demoEntryRoutes: Record<string, RouteLocationRaw> = {
  financing: { name: 'financing', query: { demo: '1' } },
  forecast: { name: 'forecast', query: { demo: '1' } },
  analysis: { name: 'analysis', query: { demo: '1' } },
  bill: { name: 'bill', query: { demo: '1' } },
  audit: { name: 'audit', query: { demo: '1' } }
};
function enterSelectedAgent(): void {
  const agent = selectedAgent.value;
  if (!agent) return;
  const target = demoEntryRoutes[agent.key] || agent.route;
  if (!target) return; // 待建设 Agent 无详情页，不产生跳转
  runAgent(agent);
  router.push(target);
}
</script>
