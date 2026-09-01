<template>
  <div class="product-ledger">
    <!-- F-03 本币明细（I12：由顶部轨道 ledger-params 币种组控制单区显示，本组件纯受控） -->
    <section v-if="local.visible" v-show="activeCcy === 'local'" class="product-zone" aria-label="本币明细">
      <div class="product-zone-head">
        <h4>本币明细</h4>
        <span class="stage-pill">{{ local.types.length }} 类产品 · {{ localRowCount }} 笔</span>
      </div>
      <div v-for="group in local.types" :key="group.type" class="product-group">
        <div class="product-group-head">
          <span class="pg-type">{{ group.type }}</span>
          <span class="pg-total">余额合计 <b>{{ fmt(group.total) }}</b> 万元</span>
        </div>
        <div class="ledger-wrap">
          <table class="ledger-table">
            <thead><tr>
              <th style="text-align:center">融资主体</th>
              <th style="text-align:center">银行/机构</th>
              <th style="text-align:right">余额(万)</th>
              <th style="text-align:right">利率(%)</th>
              <th style="text-align:center">下次付息日期</th>
              <th style="text-align:right">下次应还利息(万)</th>
              <th style="text-align:center">到期日</th>
            </tr></thead>
            <tbody>
              <tr v-for="row in group.rows" :key="row.__id">
                <td class="cell-center">{{ cell(row.unit || row.entity || row.issuer) }}</td>
                <td class="cell-center">{{ cell(row.bank || row.creditor) }}</td>
                <td class="cell-num">{{ fmt(row.balance != null ? row.balance : row.amount) }}</td>
                <td class="cell-num">{{ fmtRate(row.rate) }}</td>
                <td class="cell-center">{{ cell(row.nextInterestDate || row.nextDate) }}</td>
                <td class="cell-num">{{ fmt(row.nextInterest) }}</td>
                <td class="cell-center">{{ cell(row.dueDate) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- F-03 外币明细（无外币业务时不显示；有业务时由顶部轨道币种组控制单区显示） -->
    <section v-if="foreign.visible" v-show="activeCcy === 'foreign'" class="product-zone" aria-label="外币明细">
      <div class="product-zone-head">
        <h4>外币明细</h4>
        <span class="stage-pill">{{ foreign.types.length }} 类产品 · {{ foreignRowCount }} 笔 · 原币不折算</span>
      </div>
      <div v-for="group in foreign.types" :key="group.type" class="product-group">
        <div class="product-group-head">
          <span class="pg-type">{{ group.type }}</span>
          <span class="pg-total">余额合计 <b>{{ fmt(group.total) }}</b> 万元（原币）</span>
        </div>
        <div class="ledger-wrap">
          <table class="ledger-table">
            <thead><tr>
              <th style="text-align:center">融资主体</th>
              <th style="text-align:center">银行/机构</th>
              <th style="text-align:right">余额(原币)</th>
              <th style="text-align:right">利率(%)</th>
              <th style="text-align:center">下次付息日期</th>
              <th style="text-align:right">下次应还利息</th>
              <th style="text-align:center">到期日</th>
            </tr></thead>
            <tbody>
              <tr v-for="row in group.rows" :key="row.__id">
                <td class="cell-center">{{ cell(row.unit || row.entity || row.issuer) }}</td>
                <td class="cell-center">{{ cell(row.bank || row.creditor) }}</td>
                <td class="cell-num">{{ fmt(row.balance != null ? row.balance : row.amount) }}</td>
                <td class="cell-num">{{ fmtRate(row.rate) }}</td>
                <td class="cell-center">{{ cell(row.nextInterestDate || row.nextDate) }}</td>
                <td class="cell-num">{{ fmt(row.nextInterest) }}</td>
                <td class="cell-center">{{ cell(row.dueDate) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- 空态 -->
    <div v-if="!local.visible && !foreign.visible" class="product-empty">
      暂无融资业务数据，请先通过「智能上传台账」导入。
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { exportTableExcel } from '../../utils/table-export';
import type { FinancingProductsResult, FinancingRow, FinancingStore } from '../../types/financing';

const props = defineProps<{
  store: FinancingStore;
  toast: (message: string) => void;
  /** 当前币种形态（顶部轨道 ledger-params 币种组驱动；'local' 默认）。 */
  activeCcy?: 'local' | 'foreign';
}>();

/** store 事件触发计数：store 非响应式对象，computed 依赖此 ref 随事件重算。 */
const storeTick = ref(0);

/** 产品台账：核心字段列（去掉融资类别/融资状态，增加下次付息日期/下次应还利息）。 */
const result = computed<FinancingProductsResult>(() => {
  void storeTick.value;
  return props.store.getFinancingProducts();
});
const local = computed(() => result.value.local);
const foreign = computed(() => result.value.foreign);
const localRowCount = computed(() => local.value.types.reduce((sum, group) => sum + group.rows.length, 0));
const foreignRowCount = computed(() => foreign.value.types.reduce((sum, group) => sum + group.rows.length, 0));

function cell(value: unknown): string {
  return value == null || value === '' || value === '--' ? '--' : String(value);
}

function fmt(value: unknown): string {
  return Number(value || 0).toLocaleString('zh-CN');
}

function fmtRate(value: unknown): string {
  const num = Number(value || 0);
  return num ? num.toFixed(2) : '--';
}

/** 汇总行 → 明细行（供下载）。 */
function toRows(rows: FinancingRow[]): string[][] {
  return rows.map(row => [
    cell(row.unit || row.entity || row.issuer),
    cell(row.bank || row.creditor),
    fmt(row.balance != null ? row.balance : row.amount),
    fmtRate(row.rate),
    cell(row.nextInterestDate || row.nextDate),
    fmt(row.nextInterest),
    cell(row.dueDate)
  ]);
}

function downloadLocal(): void {
  const rows: string[][] = [];
  local.value.types.forEach(group => {
    rows.push([`【${group.type}】`, '', '', '', '', '', '']);
    rows.push(...toRows(group.rows));
  });
  exportTableExcel('本币融资明细.xls', ['融资主体', '银行/机构', '余额(万)', '利率(%)', '下次付息日期', '下次应还利息(万)', '到期日'], rows);
  props.toast('本币融资明细已导出 Excel');
}

function downloadForeign(): void {
  const rows: string[][] = [];
  foreign.value.types.forEach(group => {
    rows.push([`【${group.type}】`, '', '', '', '', '', '']);
    rows.push(...toRows(group.rows));
  });
  exportTableExcel('外币融资明细.xls', ['融资主体', '银行/机构', '余额(原币)', '利率(%)', '下次付息日期', '下次应还利息', '到期日'], rows);
  props.toast('外币融资明细已导出 Excel');
}

defineExpose({
  downloadLocal,
  downloadForeign,
  /** 可见性布尔（无业务时禁用下载/顶部轨道外币 chip 的依据），I12：显式布尔避免 Boolean(结果对象) 恒真。 */
  localVisible: computed(() => local.value.visible),
  foreignVisible: computed(() => foreign.value.visible)
});

let unsubscribe: (() => void) | null = null;

onMounted(() => {
  unsubscribe = props.store.subscribe((_state, event) => {
    if (event.type !== 'report-draft-update') storeTick.value += 1;
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>

<style scoped>
.product-ledger { display: grid; gap: 18px; }
.product-zone { display: grid; gap: 10px; }
.product-zone-head { display: flex; align-items: center; justify-content: space-between; }
.product-zone-head h4 { font-size: 12px; font-weight: 600; color: var(--ink-2); }
.product-group { border: 1px solid var(--line); border-radius: 3px; overflow: hidden; }
.product-group-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 8px 12px; background: var(--paper-2); border-bottom: 1px solid var(--line);
}
.pg-type { font-size: 11px; font-weight: 600; color: var(--brand-deep); }
.pg-total { font-size: 10px; color: var(--ink-mute); }
.pg-total b { color: var(--ink); font-family: var(--mono); }
.product-empty { padding: 28px; text-align: center; color: var(--ink-mute); font-size: 12px; }
</style>
