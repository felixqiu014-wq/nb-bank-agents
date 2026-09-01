<template>
  <section class="panel reimb-list" aria-label="报销复核清单">
    <div class="panel-head">
      <div>
        <h2>报销复核清单</h2>
        <p>AI 逐单复核发票 × 支付 × 报销单，点击卡片查看发票与支付记录影像。</p>
      </div>
      <span class="stage-pill">{{ claims.length }} / {{ store.getState().claims.length }} 单 · 发票 {{ invoiceCount }} 张</span>
    </div>
    <div class="panel-pad">
      <div class="reimb-claim-list">
        <article
          v-for="claim in claims"
          :key="claim.__id"
          class="reimb-claim-card"
          :class="[`is-${statusOf(claim)}`, { 'is-active': claim.__id === selectedId }]"
          role="button"
          tabindex="0"
          @click="viewPayment(claim.__id)"
          @keydown.enter="viewPayment(claim.__id)"
        >
          <div class="cc-bar"></div>
          <div class="cc-body">
            <div class="cc-title"><b>{{ claim.item }}</b><span>{{ claim.claimId }}</span></div>
            <div class="cc-meta">{{ claim.person }} · {{ claim.dept }} · 发票 {{ claim.invoices.length }} 张 · 支付记录 1 条</div>
            <!-- 整张报销卡均可打开右侧证据窗口；这里仅展示支付记录摘要，不再设置独立按钮。 -->
            <div
              v-if="claim.payment?.no"
              class="cc-payment-link"
              :title="`查看 ${claim.claimId} 的发票与支付记录`"
            >
              <span class="cc-payment-dot" aria-hidden="true"></span>
              <span class="cc-payment-no">支付记录 {{ claim.payment.no }}</span>
              <span class="cc-payment-view">点击卡片查看 →</span>
            </div>
            <div class="cc-note">{{ noteText(claim) }}</div>
          </div>
          <div class="cc-side">
            <span class="cc-amount">¥{{ formatMoney(claim.amount) }}</span>
            <span class="st-tag" :class="`is-${statusOf(claim)}`">{{ statusLabel(statusOf(claim)) }}</span>
          </div>
        </article>
        <p v-if="!claims.length" class="reimb-list-empty">当前过滤条件下无报销单</p>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ReimburseClaim, ReimburseStatus, ReimburseStore } from '../../services/reimburse/reimburse-types';
import { formatMoney } from '../../services/reimburse/reimburse-types';
import { STATUS_LABELS } from '../../services/reimburse/reimburse-store';

const props = defineProps<{ store: ReimburseStore; selectedId: string }>();
const emit = defineEmits<{ select: [id: string]; 'view-payment': [id: string] }>();

const claims = computed<ReimburseClaim[]>(() => props.store.filteredClaims());

/** 当前过滤结果内的发票总张数（随过滤联动）。 */
const invoiceCount = computed(() =>
  claims.value.reduce((sum, claim) => sum + claim.invoices.length, 0)
);

function statusOf(claim: ReimburseClaim): ReimburseStatus {
  return props.store.effectiveStatus(claim);
}

function statusLabel(status: ReimburseStatus): string {
  return STATUS_LABELS[status];
}

/** 列表说明：人工判定优先展示覆盖说明，否则展示 AI 复核备注。 */
function noteText(claim: ReimburseClaim): string {
  const overridden = props.store.isOverridden(claim.__id);
  const status = statusOf(claim);
  if (overridden) {
    return status === 'reject' ? '（人工判定）该单已被人工打回。' : '（人工判定）该单已由人工确认通过。';
  }
  return `AI：${claim.note || '规则复核中…'}`;
}

/** 整张报销卡均可打开右侧证据抽屉，同时同步当前选中单据。 */
function viewPayment(id: string): void {
  emit('select', id);
  emit('view-payment', id);
}
</script>
