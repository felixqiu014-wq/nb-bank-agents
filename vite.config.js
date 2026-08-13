import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const fastgptBaseUrl = (env.FASTGPT_BASE_URL || 'https://cloud.fastgpt.cn').replace(/\/$/, '');
  const fastgptApiKey = env.FASTGPT_API_KEY || '';

  return {
    plugins: [vue()],
    server: {
      host: env.HOST || '127.0.0.1',
      port: Number(env.PORT || 5173),
      // 放行 Sealos devbox 公网域名（sealoshzh.site 子域），避免 Vite 的 host 校验拦截
      allowedHosts: ['.sealoshzh.site'],
      proxy: {
        '/api/fastgpt/chat/completions': {
          target: fastgptBaseUrl,
          changeOrigin: true,
          rewrite: () => '/api/v1/chat/completions',
          configure: proxy => {
            proxy.on('proxyReq', proxyReq => {
              if (fastgptApiKey) proxyReq.setHeader('Authorization', `Bearer ${fastgptApiKey}`);
            });
          }
        },
        '/api/core/chat/file': {
          target: fastgptBaseUrl,
          changeOrigin: true,
          configure: proxy => {
            proxy.on('proxyReq', proxyReq => {
              if (fastgptApiKey) proxyReq.setHeader('Authorization', `Bearer ${fastgptApiKey}`);
            });
          }
        }
      }
    },
    preview: {
      host: env.HOST || '127.0.0.1',
      port: Number(env.PREVIEW_PORT || 4173)
    }
  };
});
