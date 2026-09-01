// 付款审核机器人：本地规则回答（不消耗 FastGPT 额度）。
// 回答基于 store 实时状态推导，语义对齐 v2「发票报销.html」的 mockAnswer。

import type { ReimburseStore } from './reimburse-types';
import { STATUS_LABELS } from './reimburse-store';
import type { ReimburseClaim } from './reimburse-types';

const STANDARD_TEXT = [
  '费用标准速查：',
  '· 业务招待费：人均 ≤ 300 元；',
  '· 会议费：单笔审批限额 10,000 元；',
  '· 差旅住宿（一类城市）：≤ 500 元/晚；',
  '· 咨询服务费：超 20,000 元需合同备案。'
].join('\n');

function claimLine(claim: ReimburseClaim, store: ReimburseStore): string {
  const status = store.effectiveStatus(claim);
  return `· ${claim.claimId} ${claim.item}｜${claim.person}·${claim.dept}｜¥${claim.amount.toLocaleString('zh-CN')}｜${STATUS_LABELS[status]}`;
}

export function answerReimburseQuestion(question: string, store: ReimburseStore): string {
  const text = String(question || '').trim();
  const all = store.getState().claims;
  const review = (claim: ReimburseClaim) => store.reviewOf(claim);

  // 具体报销单号追问 → 输出该单的复核详情。
  const idMatch = text.match(/BX-?\d{4,}/i) || text.match(/报销单\s*([A-Za-z0-9-]+)/);
  if (idMatch) {
    const target = all.find(claim => claim.claimId.toLowerCase() === idMatch[0].replace(/^报销单\s*/, '').toLowerCase());
    if (target) {
      const result = review(target);
      const lines = [
        `${target.claimId} ${target.item}（${target.person}·${target.dept}）：`,
        result.matchText,
        `结论：${STATUS_LABELS[store.effectiveStatus(target)]}`,
        `AI 建议：${result.action.text}`,
        ...result.checks.filter(item => item.level !== 'pass').map(item => `· ${item.text}（${item.ref}）`)
      ];
      return lines.join('\n');
    }
    return `未找到 ${idMatch[0]} 对应的报销单，请核对单号。`;
  }

  if (/打回|退回|不通过|驳回/.test(text)) {
    const rejects = all.filter(claim => store.effectiveStatus(claim) === 'reject');
    if (!rejects.length) return '当前没有被打回的报销单。';
    return `当前共 ${rejects.length} 单被打回：\n${rejects.map(claim => claimLine(claim, store)).join('\n')}\n\n点击对应报销单可查看完整规则命中明细；人工判定会覆盖 AI 结论。`;
  }

  if (/存疑|不合理|异常|关注|超标|超限/.test(text)) {
    const warns = all.filter(claim => store.effectiveStatus(claim) === 'warn');
    if (!warns.length) return '当前没有存疑单。';
    return `当前共 ${warns.length} 单存疑：\n${warns.map(claim => claimLine(claim, store)).join('\n')}\n\n存疑项通常为费用标准超标或时间线异常，补充说明材料后可放行。`;
  }

  if (/招待|标准|限额|费用标准/.test(text)) return STANDARD_TEXT;

  if (/连号|拆票|拆分/.test(text)) {
    return '连号检测（规则 R-02）识别同一销售方、同一开票日开具的连续号码发票。拆分开票常用来规避单笔审批限额（如会议费 10,000 元），命中后该单会被标记存疑或直接打回。';
  }

  if (/重复/.test(text)) {
    return '重复报销检测（规则 R-05）会比对历史已报销发票号码库：同一发票号码再次出现时直接打回。例如 BX-2026-0625 与 5 月已报销的 BX-2026-0518 撞号，被直接打回并移交复核岗。';
  }

  if (/上传|材料|发票|支付|链路/.test(text)) {
    return '发票与支付记录统一在「文件上传与审阅」页提交（target=reimburse）：发票（PDF/OFD/图片）与支付记录（Excel/PDF）为必交，实体抽取确认后回流本页进入 AI 复核。';
  }

  const stats = store.getStats();
  if (/多少|统计|汇总|总体|有几/.test(text)) {
    return `当前报销事项 ${stats.totalCount} 项、合计 ${(stats.totalAmount / 10000).toFixed(2)} 万元；复核通过 ${stats.passCount} 项、存疑 ${stats.warnCount} 项、已打回 ${stats.rejectCount} 项。`;
  }

  return '我可以回答：哪些单被打回/存疑、费用标准、连号与重复报销规则、指定报销单号的复核详情，或上传链路说明。';
}
