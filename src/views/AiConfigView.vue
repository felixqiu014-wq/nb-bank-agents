<template>
  <div class="ai-config-page">
    <aside class="rail">
      <RouterLink class="rail-logo" to="/" aria-label="宁波银行首页"><img src="/assets/bon-logo.png" alt="宁波银行标志" /></RouterLink>
      <nav class="rail-nav" aria-label="主导航">
        <RouterLink to="/"><i>首</i><span>首页</span></RouterLink>
        <button class="rail-nav-queue" type="button" @click="toggleTaskQueue"><i>队</i><span>任务队列</span></button>
        <RouterLink class="active" to="/ai-config"><i>置</i><span>AI配置</span></RouterLink>
      </nav>
      <span class="rail-foot">BANK OF NINGBO</span>
    </aside>

    <main class="stage">
      <header class="stage-top" data-reveal :class="{ in: revealed }" style="--i:0">
        <p class="eyebrow">Agent Configuration · 智能体配置</p>
        <RouterLink class="back" to="/">← 返回首页</RouterLink>
      </header>

      <div class="title-band">
        <div data-reveal :class="{ in: revealed }" style="--i:1">
          <h1 class="display">智能体设定<span style="color:var(--gold)">。</span></h1>
        </div>
        <div class="actions" data-reveal :class="{ in: revealed }" style="--i:2">
          <span class="save-status" :class="saveState" :style="{ background: saveBackground }">{{ saveStatus }}</span>
          <button class="btn line" type="button" @click="resetCurrent"><span>恢复默认</span></button>
          <button class="btn line" type="button" @click="exportConfig"><span>导出配置</span></button>
          <button class="btn" type="button" @click="saveConfig"><span>保存</span></button>
        </div>
      </div>

      <div class="grid">
        <aside class="bot-index" data-reveal :class="{ in: revealed }" style="--i:2">
          <p class="col-label">Agents / 04</p>
          <div>
            <button
              v-for="([key, bot]) in botEntries"
              :key="key"
              class="bot-tab"
              :class="{ active: key === state.activeKey }"
              type="button"
              :data-bot-key="key"
              @click="selectBot(key)"
            >
              <span class="avatar"><img :src="bot.avatar" alt="" /></span>
              <span><strong>{{ botLabels[key] || bot.name }}</strong><span>{{ bot.name }}</span></span>
            </button>
          </div>
        </aside>

        <section class="editor" data-reveal :class="{ in: revealed }" style="--i:3">
          <div class="sect">
            <div class="sect-head"><span class="no">01</span><h2>基本资料</h2></div>
            <div class="fields-3">
              <div class="field"><label for="avatarInput">头像地址</label><input id="avatarInput" v-model="currentBot.avatar" type="text" placeholder="assets/bon-logo.png" @input="markDirty()" /></div>
              <div class="field"><label for="nameInput">名称</label><input id="nameInput" v-model="currentBot.name" type="text" placeholder="智能助手" @input="markDirty()" /></div>
              <div class="field"><label for="subtitleInput">副标题</label><input id="subtitleInput" v-model="currentBot.subtitle" type="text" placeholder="一句话说明" @input="markDirty()" /></div>
            </div>
          </div>

          <div class="sect">
            <div class="sect-head"><span class="no">02</span><h2>悬浮招呼语</h2><span class="hint">第一条将作为默认招呼</span></div>
            <form class="greet-form" @submit.prevent="addGreeting">
              <div class="field"><label for="greetingInput">新增招呼语</label><input id="greetingInput" v-model="greetingInput" type="text" placeholder="输入一句招呼语，回车添加" /></div>
              <button class="btn line" type="submit"><span>添加</span></button>
            </form>
            <div>
              <div v-if="!currentBot.greetings.length" class="empty">暂无招呼语，添加一条试试。</div>
              <div v-for="(greeting, index) in currentBot.greetings" :key="`${index}-${greeting}`" class="greeting-item">
                <p>{{ greeting }}</p>
                <div class="item-actions">
                  <button class="icon-btn" type="button" title="编辑" @click="editGreeting(index)">✎</button>
                  <button class="icon-btn danger" type="button" title="删除" @click="deleteGreeting(index)">×</button>
                </div>
              </div>
            </div>
          </div>

          <div class="sect">
            <div class="sect-head"><span class="no">03</span><h2>能力开关</h2></div>
            <div class="ability-grid">
              <label v-for="([key, meta]) in abilityEntries" :key="key" class="ability-card" :class="{ active: currentBot.abilities[key] }">
                <input v-model="currentBot.abilities[key]" type="checkbox" :data-ability="key" @change="markDirty()" />
                <span class="ability-title">{{ meta.label }}<i class="switch-dot"></i></span>
                <span class="ability-desc">{{ meta.desc }}</span>
              </label>
            </div>
          </div>
        </section>

        <aside class="preview-col" data-reveal :class="{ in: revealed }" style="--i:4">
          <p class="col-label">Live Preview</p>
          <div class="preview-profile">
            <span class="p-avatar"><img :src="currentBot.avatar" alt="机器人头像" /></span>
            <div><h3>{{ currentBot.name }}</h3><p>{{ currentBot.subtitle || '—' }}</p></div>
          </div>
          <div class="panel-ink mini-panel">
            <div class="mini-head">
              <span class="m-avatar"><img :src="currentBot.avatar" alt="预览头像" /></span>
              <div><strong>{{ currentBot.name }}</strong><span>{{ currentBot.subtitle || '—' }}</span></div>
            </div>
            <span class="mini-greet">{{ currentBot.greetings[0] || '打开助手' }}</span>
            <div class="mini-bubble">{{ currentBot.welcome || `您好，我是${currentBot.name}。` }}</div>
          </div>
        </aside>
      </div>
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { useTaskQueue } from '../composables/useTaskQueue';
import {
  STORAGE_KEY,
  abilityMeta,
  botLabels,
  loadConfig,
  normalizeBotConfig,
  allBotConfigs
} from '../bot/ai-config-data';
import '../styles/ai-config.css';

const state = reactive({ activeKey: 'home', config: loadConfig() });
const { toggle: toggleTaskQueue } = useTaskQueue();
const greetingInput = ref('');
const saveStatus = ref('未修改');
const saveState = ref('');
const saveBackground = ref('transparent');
const revealed = ref(false);
let saveTimer;

const currentBot = computed(() => state.config.bots[state.activeKey]);
const botEntries = computed(() => Object.entries(state.config.bots));
const abilityEntries = Object.entries(abilityMeta);

watch(currentBot, () => {
  // 切换机器人时只刷新编辑区和预览，不改变已保存状态。
}, { deep: true });

function selectBot(key) {
  if (key === state.activeKey) return;
  state.activeKey = key;
  greetingInput.value = '';
}

function addGreeting() {
  const text = greetingInput.value.trim();
  if (!text) return;
  currentBot.value.greetings.push(text);
  greetingInput.value = '';
  markDirty();
}

function editGreeting(index) {
  const oldText = currentBot.value.greetings[index];
  const nextText = window.prompt('修改招呼语', oldText);
  if (nextText === null) return;
  const trimmed = nextText.trim();
  if (!trimmed) return;
  currentBot.value.greetings[index] = trimmed;
  markDirty();
}

function deleteGreeting(index) {
  currentBot.value.greetings.splice(index, 1);
  markDirty();
}

function resetCurrent() {
  state.config.bots[state.activeKey] = normalizeBotConfig(allBotConfigs[state.activeKey]);
  markDirty('已恢复当前机器人默认值，记得保存');
}

function saveConfig() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config, null, 2));
  saveStatus.value = '已保存';
  saveState.value = 'saved';
  saveBackground.value = '#eaf8e8';
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveStatus.value = '本地配置';
    saveBackground.value = '#fff4df';
  }, 1600);
}

function exportConfig() {
  const blob = new Blob([JSON.stringify(state.config, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ai-config.json';
  link.click();
  URL.revokeObjectURL(url);
}

function markDirty(text = '未保存') {
  saveStatus.value = text;
  saveState.value = 'dirty';
  saveBackground.value = '#fff4df';
}

onMounted(() => {
  document.title = 'AI 配置 · 财资智能体';
  requestAnimationFrame(() => { revealed.value = true; });
});
</script>
