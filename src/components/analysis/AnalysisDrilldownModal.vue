<template>
  <div class="modal-layer" @pointerdown.self="emit('close')">
    <section class="modal analysis-drill-modal" role="dialog" aria-modal="true" aria-label="异动穿透">
      <div class="modal-head">
        <div>
          <h2>{{ anomaly?.title || '异动穿透' }}</h2>
          <p>统一穿透路径：异动事实 → 差异与贡献 → 业务/科目 → 项目与交易对手 → 归因与建议</p>
        </div>
        <button class="close-btn" type="button" aria-label="关闭" @click="emit('close')">×</button>
      </div>

      <div class="modal-body" v-if="anomaly">
        <!-- 五层分层展示（PRD 6.2） -->
        <section class="drill-layer">
          <h3><i class="drill-no">1</i>异动事实</h3>
          <p>{{ anomaly.layers.fact }}</p>
        </section>
        <section class="drill-layer">
          <h3><i class="drill-no">2</i>可能原因</h3>
          <ul><li v-for="item in anomaly.layers.cause" :key="item">{{ item }}</li></ul>
        </section>
        <section class="drill-layer">
          <h3><i class="drill-no">3</i>已验证证据</h3>
          <ul><li v-for="item in anomaly.layers.evidence" :key="item">{{ item }}</li></ul>
        </section>
        <section class="drill-layer is-pending">
          <h3><i class="drill-no">4</i>待确认问题</h3>
          <ul><li v-for="item in anomaly.layers.pending" :key="item">{{ item }}<i class="drill-pending-tag">待确认</i></li></ul>
        </section>
        <section class="drill-layer is-action">
          <h3><i class="drill-no">5</i>建议动作</h3>
          <ul><li v-for="item in anomaly.layers.action" :key="item">{{ item }}</li></ul>
        </section>

        <!-- 贡献穿透：集团 → 子公司/业务明细 -->
        <section class="drill-layer">
          <h3><i class="drill-no">6</i>主体 / 业务贡献明细</h3>
          <table class="ledger-table drill-table">
            <thead><tr><th>主体 / 业务</th><th>贡献</th><th>说明</th></tr></thead>
            <tbody>
              <tr v-for="(row, index) in anomaly.contributions" :key="index">
                <td class="cell-center">{{ row[0] }}</td>
                <td class="cell-center">{{ row[1] }}</td>
                <td>{{ row[2] }}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <div class="modal-foot">
        <button class="soft-btn" type="button" @click="download">下载贡献明细</button>
        <button class="ghost-btn" type="button" @click="emit('close')">知道了</button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AnalysisStore } from '../../types/business-analysis';
import { exportTableExcel } from '../../utils/table-export';

const props = defineProps<{ store: AnalysisStore; anomalyKey: string }>();
const emit = defineEmits<{ close: [] }>();

const anomaly = computed(() => props.store.getAnomaly(props.anomalyKey));

function download(): void {
  const value = anomaly.value;
  if (!value) return;
  exportTableExcel(
    `异动穿透-${value.title.slice(0, 12)}.xls`,
    ['主体/业务', '贡献', '说明'],
    value.contributions
  );
}
</script>
