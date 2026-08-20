import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import './styles/system.css';
import './styles/page-shell.css';
import './styles/platform.css';
import { applyPlatformAppearance, loadPlatformAppearance } from './domain/platform-appearance';

applyPlatformAppearance(loadPlatformAppearance());

createApp(App).use(router).mount('#app');
