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
      // sealos devbox 动态域名访问，允许任意 Host（开发环境）
      allowedHosts: true,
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
        },
        // FastGPT 文件读取代理（/api/system/file/d/{fileId}）：S3 预签名约 5 分钟过期，
        // 过期后匿名直连必 500(unAuthFile)；走本代理由 dev server 注入 Bearer key 续命。
        // 密钥只在 vite 进程内，不进前端产物。
        '/api/system/file': {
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
