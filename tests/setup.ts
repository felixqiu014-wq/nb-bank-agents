import { afterEach } from 'vitest';

// 每个测试后清理 DOM，避免 legacy / sanitizer 测试之间共享节点。
afterEach(() => {
  document.body.innerHTML = '';
  document.head.querySelectorAll('script[data-test-script="true"]').forEach(node => node.remove());
});
