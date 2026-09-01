// 只读查看模式：从任务列表 / 任务队列进入 Agent 页时开启（路由 query 带 mode=readonly），
// 页面仅展示最终分析结果，隐藏上传入口与数据维护操作。
// 从「我的 Agent」等外层入口进入（无该 query）时保持完整功能，用于新建分析任务。
import { computed, inject } from 'vue';
import { routeLocationKey } from 'vue-router';

export function useReadonlyView() {
  // 组件测试可能不安装 router：inject 带默认值，注入缺失时静默退化为非只读。
  const route = inject(routeLocationKey, undefined);
  const isReadonly = computed(() => route?.query.mode === 'readonly');
  return { isReadonly };
}
