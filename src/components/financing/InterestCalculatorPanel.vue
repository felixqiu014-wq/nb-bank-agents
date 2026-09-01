<template>
  <!-- 利息测算引擎演示面板：默认载入计算逻辑.xlsx 基准算例，支持修改参数实时重算 -->
  <section class="panel" aria-label="利息测算">
    <div class="section-head">
      <div>
        <h2>利息测算</h2>
        <p class="section-sub">分段计息引擎 · 断点：起息日 / 还本日 / 利率调整日 / 结息日 · 同日既还本又付息则两类都算</p>
      </div>
    </div>
    <div class="panel-pad">
      <!-- 参数区 -->
      <div class="calc-params">
        <label>借款金额（万）<input type="number" min="0" step="100" v-model="params.amount" /></label>
        <UiDatePicker v-model="params.startDate" label="起息日" :width="190" />
        <label>初始年化利率（%）<input type="number" min="0" step="0.01" v-model="params.initialRate" /></label>
        <label>每月付息日<input type="number" min="1" max="31" v-model="params.interestDay" /></label>
        <label>每月利率调整日<input type="number" min="1" max="31" v-model="params.adjustDay" /></label>
        <label class="calc-params-wide">利率调整（日期=年利率%，分号分隔）
          <input type="text" v-model="params.adjustmentsText" placeholder="2020/11/8=3.8%;2020/12/8=3.75%" />
        </label>
        <label class="calc-params-wide">还本计划（日期=金额万，分号分隔）
          <input type="text" v-model="params.paymentsText" placeholder="2020/11/25=600;2020/12/18=300;2021/1/1=100" />
        </label>
      </div>

      <!-- k1 顶部栏状态：计息两维度由顶部轨道 calc-dims 控制，面板内保留只读四组合对比。 -->
      <div class="calc-mode-dims">
        <div class="cmd-head"><div class="cmd-current"><span class="cmd-label">当前计息口径</span><b>{{ modeLabels[activeMode].title }}</b><span class="cmd-total">合计利息 <b>{{ formatWan(totals[activeMode]) }}</b> 万元</span></div></div>
        <div class="calc-mode-compare" aria-label="四计息口径合计对比">
          <span v-for="mode in modeKeys" :key="mode" class="cmc-item" :class="{ 'is-active': mode === activeMode }">
            <span class="cmc-label">{{ modeLabels[mode].title }}</span><b class="cmc-value">{{ formatWan(totals[mode]) }}</b>
          </span>
        </div>
      </div>

      <!-- 明细表 -->
      <div class="ledger-wrap" style="margin-top:12px">
        <table class="ledger-table">
          <thead>
            <tr>
              <th style="text-align:center">事件日</th>
              <th style="text-align:center">类型</th>
              <th style="text-align:right">计息本金</th>
              <th style="text-align:center">段区间</th>
              <th style="text-align:right">天数</th>
              <th style="text-align:right">年利率</th>
              <th style="text-align:right">段利息</th>
            </tr>
          </thead>
          <tbody>
            <template v-if="result.events.length">
              <template v-for="(event, eventIndex) in result.events" :key="eventIndex">
                <tr v-for="(segment, segmentIndex) in event.segments" :key="`${eventIndex}-${segmentIndex}`">
                  <td class="cell-center">{{ event.date }}</td>
                  <td class="cell-center">{{ event.type === 'interest' ? '付息' : '还本' }}</td>
                  <td class="cell-num">{{ formatWan(segment.principal) }}</td>
                  <td class="cell-center">{{ segment.start }} → {{ segment.end }}</td>
                  <td class="cell-num">{{ segment.days }}</td>
                  <td class="cell-num">{{ (segment.rate * 100).toFixed(2) }}%</td>
                  <td class="cell-num">{{ segment.interest.toFixed(6) }}</td>
                </tr>
                <tr class="calc-event-total">
                  <td class="cell-center">{{ event.date }}</td>
                  <td class="cell-center">{{ event.type === 'interest' ? '付息' : '还本' }}</td>
                  <td class="cell-num">{{ formatWan(event.principal) }}</td>
                  <td class="cell-center" colspan="3">事件利息合计 · 还本后剩余 {{ formatWan(event.remainingAfter) }} 万</td>
                  <td class="cell-num"><b>{{ event.interest.toFixed(6) }}</b></td>
                </tr>
              </template>
            </template>
            <tr v-else>
              <td class="cell-center" colspan="7">参数有误或暂无事件，请检查日期格式（YYYY/M/D）</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue';
import { calculateInterest, type InterestCalculationResult } from '../../domain/interest-calculation';
import UiDatePicker from '../ui/UiDatePicker.vue';

/** 计息天数基准：360 / 365（顶部轨道 calc-dims 层驱动）。 */
export type CalcBasisDays = '360' | '365';
/** 算头规则：不算尾 / 又算尾（顶部轨道 calc-dims 层驱动）。 */
export type CalcHeadRule = 'exclude-end' | 'include-both-ends';

/** 四模式定义：计息天数基准 × 算头又算尾 / 算头不算尾。 */
const modeKeys = ['m1', 'm2', 'm3', 'm4'] as const;
type ModeKey = (typeof modeKeys)[number];
const modeLabels: Record<ModeKey, { title: string; basis: string }> = {
  m1: { title: '360 天 · 算头不算尾', basis: 'ACT/360 · 不含结束日' },
  m2: { title: '360 天 · 算头又算尾', basis: 'ACT/360 · 含起止两端' },
  m3: { title: '365 天 · 算头不算尾', basis: 'ACT/365 · 不含结束日' },
  m4: { title: '365 天 · 算头又算尾', basis: 'ACT/365 · 含起止两端' }
};

const props = withDefaults(defineProps<{
  basisDays?: CalcBasisDays;
  headRule?: CalcHeadRule;
}>(), {
  basisDays: '360',
  headRule: 'exclude-end'
});

const activeMode = computed<ModeKey>(() => {
  const base = props.basisDays === '360' ? 1 : 3;
  const index = base + (props.headRule === 'exclude-end' ? 0 : 1);
  return modeKeys[index - 1];
});

/** 基准算例：计算逻辑.xlsx Sheet2（1000 万、2020/11/1 起息、每月 5 日付息、每月 8 日调利率） */
const params = reactive({
  amount: 1000,
  startDate: '2020-11-01',
  initialRate: 3.85,
  interestDay: 5,
  adjustDay: 8,
  adjustmentsText: '2020/11/8=3.8%;2020/12/8=3.75%',
  paymentsText: '2020/11/25=600;2020/12/18=300;2021/1/1=100'
});

/** 生成从起息日开始的 N 个结息日 / 利率调整日（每月的第 X 日）。 */
function monthlyDates(start: string, dayOfMonth: number, count: number): string[] {
  const parts = start.split('-').map(Number);
  const dates: string[] = [];
  const year = parts[0];
  const month = parts[1];
  for (let offset = 0; offset < count; offset += 1) {
    const target = new Date(year, month - 1 + offset, dayOfMonth);
    // 计算逻辑以起息日所在月为起点：首个结息日/调整日 >= 起息日
    if (offset === 0 && target < new Date(year, month - 1, parts[2])) continue;
    dates.push(`${target.getFullYear()}/${target.getMonth() + 1}/${target.getDate()}`);
  }
  return dates;
}

function parsePairs(text: string): Array<{ date: string; value: number }> {
  return String(text || '')
    .split(/[;,；]/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const matched = part.match(/^([\d/.-]+)\s*=\s*([\d.]+)%?$/);
      if (!matched) return null;
      return { date: matched[1].replace(/-/g, '/'), value: Number(matched[2]) };
    })
    .filter((item): item is { date: string; value: number } => Boolean(item));
}

function buildResult(mode: ModeKey): InterestCalculationResult | null {
  const amount = Number(params.amount);
  const initialRate = Number(params.initialRate);
  const interestDay = Number(params.interestDay);
  const adjustDay = Number(params.adjustDay);
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(initialRate) || initialRate <= 0) return null;
  if (!params.startDate || !Number.isFinite(interestDay) || !Number.isFinite(adjustDay)) return null;

  const basis = mode === 'm1' || mode === 'm2' ? 360 : 365;
  const method = mode === 'm1' || mode === 'm3' ? 'exclude-end' : 'include-both-ends';
  const adjustments = parsePairs(params.adjustmentsText).map(item => ({ date: item.date, rate: item.value / 100 }));
  const payments = parsePairs(params.paymentsText).map(item => ({ date: item.date, amount: item.value }));
  const interestDates = monthlyDates(params.startDate, interestDay, Math.max(adjustments.length, payments.length) + 2);

  try {
    return calculateInterest({
      startDate: params.startDate.replace(/-/g, '/'),
      amount,
      initialRate: initialRate / 100,
      rateAdjustments: adjustments,
      interestDates,
      principalPayments: payments,
      basis,
      method
    });
  } catch {
    return null;
  }
}

const results = computed<Record<ModeKey, InterestCalculationResult | null>>(() => ({
  m1: buildResult('m1'),
  m2: buildResult('m2'),
  m3: buildResult('m3'),
  m4: buildResult('m4')
}));

const result = computed<InterestCalculationResult>(() => (
  results.value[activeMode.value] || { events: [], totalInterest: 0 }
));

const totals = computed<Record<ModeKey, number>>(() => ({
  m1: results.value.m1?.totalInterest ?? 0,
  m2: results.value.m2?.totalInterest ?? 0,
  m3: results.value.m3?.totalInterest ?? 0,
  m4: results.value.m4?.totalInterest ?? 0
}));

function formatWan(value: unknown): string {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '--';
}
</script>
