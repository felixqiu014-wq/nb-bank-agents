import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import { initSnapshotStore } from './services/storage/snapshot-store';
import './styles/system.css';
import './styles/page-shell.css';
import './styles/platform.css';
import './styles/fastgpt-theme.css';
import { applyPlatformAppearance, loadPlatformAppearance } from './domain/platform-appearance';

applyPlatformAppearance(loadPlatformAppearance());

async function bootstrap(): Promise<void> {
  // 预加载已确认数据，让 Agent 页面在 setup 阶段即可命中快照缓存。
  try {
    await initSnapshotStore();
  } catch (error) {
    // 存储初始化失败时保留本地存储读取路径，平台壳层仍可启动。
    console.warn('[main] 快照存储预加载失败：', error);
  }
  createApp(App).use(router).mount('#app');
}

void bootstrap();
