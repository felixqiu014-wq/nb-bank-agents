<template>
  <section class="panel reimb-detail" aria-label="复核详情">
    <div class="panel-head">
      <div>
        <h2>复核详情</h2>
        <p>规则命中与 AI 复核意见；人工可确认通过或打回。</p>
      </div>
      <span v-if="claim" class="st-tag" :class="`is-${status}`">{{ statusLabel }}{{ overridden ? '（人工）' : '' }}</span>
      <span v-else class="st-tag">—</span>
    </div>
    <div class="panel-pad">
      <template v-if="claim && review">
        <div class="reimb-detail-head">
          <div class="dh-title"><b>{{ claim.item }}</b><span>{{ claim.claimId }} · {{ claim.person }} · {{ claim.dept }} · ¥{{ formatMoney(claim.amount) }}</span></div>
        </div>

        <!-- k1 皮肤：三单匹配对照卡（锚点 #rb-match），复用 v3 规则结果与真实业务数据。 -->
        <div id="rb-match" class="reimb-match-block">
          <h4 class="block-title">三单匹配</h4>
          <div class="match-compare" :class="review.matchOk ? 'is-ok' : 'is-bad'">
            <table>
              <thead>
                <tr><th>字段</th><th>发票实体</th><th>支付实体</th><th>报销单实体</th><th>结论</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td class="mc-field">单号</td>
                  <td>{{ invoicesText('no') }}</td>
                  <td>{{ claim.payment.no }}</td>
                  <td>{{ claim.claimId }}</td>
                  <td rowspan="4" class="mc-conclusion">{{ review.matchText }}</td>
                </tr>
                <tr>
                  <td class="mc-field">日期</td>
                  <td>{{ invoicesText('date') }}</td>
                  <td>{{ claim.payment.date }}</td>
                  <td>—</td>
                </tr>
                <tr>
                  <td class="mc-field">销售方 / 收款方</td>
                  <td>{{ invoicesText('seller') }}</td>
                  <td>{{ claim.payment.payee }}</td>
                  <td>{{ claim.person }} · {{ claim.dept }}</td>
                </tr>
                <tr>
                  <td class="mc-field">金额（元）</td>
                  <td :class="amountCls(invoiceTotal, claim.amount)">¥{{ formatMoney(invoiceTotal) }}</td>
                  <td :class="amountCls(claim.payment.amount, claim.amount)">¥{{ formatMoney(claim.payment.amount) }}</td>
                  <td :class="amountCls(claim.amount, claim.amount)">¥{{ formatMoney(claim.amount) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- 专项校验块：各校验独立展示一个框框（对齐 docx 修改意见第 2 条） -->
        <div id="rb-checks" class="reimb-check-block">
          <h4 class="block-title">专项校验</h4>
          <div class="reimb-validation-grid">
            <div
              v-for="v in review.validations"
              :key="v.key"
              class="reimb-validation-card"
              :class="`is-${v.level}`"
            >
              <div class="rv-head">
                <span class="rv-icon">{{ CHECK_ICON[v.level] }}</span>
                <span class="rv-label">{{ v.label }}</span>
              </div>
              <div class="rv-body">{{ v.text }}</div>
              <div class="rv-ref">{{ v.ref }}</div>
            </div>
          </div>
          <!-- 费用标准内联（RB-14）：仅展示当前单类别对应标准，作为规则命中对照依据 -->
          <div class="reimb-standard">
            <span class="rs-label"><GlossTooltip term="费用标准">费用标准</GlossTooltip> · {{ standardOf.label }}</span>
            <b>{{ standardOf.limitText }}</b>
          </div>
        </div>

        <!-- AI 建议动作 -->
        <div class="reimb-action-strip">
          <span class="action-chip" :class="`is-${review.action.type}`">AI 建议：{{ review.action.text }}</span>
          <span class="action-note">基于规则引擎 {{ warnFailCount }} 项异常命中生成</span>
        </div>

        <!-- AI 意见（锚点 #rb-opinion；流式打字机为渐进增强，RB-10） -->
        <div id="rb-opinion" class="reimb-opinion-block">
          <h4 class="block-title">AI 复核意见</h4>
          <article ref="opinionRef" class="reimb-opinion-doc">{{ opinionText }}</article>
        </div>

        <!-- 人工判定（覆盖 AI 结论） -->
        <div class="reimb-detail-actions">
          <button class="primary-btn" type="button" :disabled="status === 'pass'" @click="emit('approve', claim.__id)">确认通过</button>
          <button class="soft-btn" type="button" :disabled="status === 'reject'" @click="emit('reject', claim.__id)">打回报销单</button>
          <span class="flow-hint">人工判定将覆盖 AI 复核结论，并计入复核记录。</span>
        </div>
      </template>
      <p v-else class="reimb-list-empty">请选择左侧报销单查看复核详情。</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ReimburseClaim, ReimburseReview, ReimburseStatus, ReimburseStore } from '../../services/reimburse/reimburse-types';
import { formatMoney } from '../../services/reimburse/reimburse-types';
import { STATUS_LABELS } from '../../services/reimburse/reimburse-store';
import { EXPENSE_STANDARDS } from '../../services/reimburse/reimburse-rules';
import GlossTooltip from '../scope-rails/GlossTooltip.vue';

const props = defineProps<{ store: ReimburseStore; claimId: string }>();
const emit = defineEmits<{
  approve: [id: string];
  reject: [id: string];
}>();

const CHECK_ICON: Record<string, string> = { pass: '✅', warn: '⚠️', fail: '❌' };

const claim = computed<ReimburseClaim | undefined>(() => props.store.getClaim(props.claimId));
const review = computed<ReimburseReview | undefined>(() => (claim.value ? props.store.reviewOf(claim.value) : undefined));
const status = computed<ReimburseStatus>(() => (claim.value ? props.store.effectiveStatus(claim.value) : 'pass'));
const overridden = computed(() => Boolean(claim.value && props.store.isOverridden(claim.value.__id)));
const statusLabel = computed(() => STATUS_LABELS[status.value]);
const warnFailCount = computed(() => (review.value ? review.value.checks.filter(item => item.level !== 'pass').length : 0));

const invoiceTotal = computed(() => (claim.value?.invoices || []).reduce((sum, invoice) => sum + invoice.total, 0));

function invoicesText(field: 'no' | 'date' | 'seller'): string {
  const value = (claim.value?.invoices || []).map(invoice => invoice[field]).join('；');
  return value || '—';
}

function amountCls(value: number, baseline: number): Record<string, boolean> {
  return { 'is-bad': Math.abs(value - baseline) > 0.01 };
}

/** 费用标准内联：仅展示当前单类别对应标准（RB-14）。 */
const standardOf = computed(() => {
  if (!claim.value) return { label: '—', limitText: '' };
  return EXPENSE_STANDARDS[claim.value.category] || { label: '—', limitText: '' };
});

/* ---------- AI 意见流式打字机（渐进增强，RB-10） ---------- */
const opinionRef = ref<HTMLElement | null>(null);
const opinionText = ref('');
let typingTimer: number | undefined;

function typeOpinion(): void {
  const text = review.value?.opinion || '';
  window.clearInterval(typingTimer);
  opinionText.value = '';
  let cursor = 0;
  typingTimer = window.setInterval(() => {
    cursor += 3;
    opinionText.value = text.slice(0, cursor);
    if (cursor >= text.length) window.clearInterval(typingTimer);
  }, 22);
}

watch(() => props.claimId, () => typeOpinion(), { immediate: true });
</script>
