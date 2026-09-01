// 票据状态流转路径 → ScopeRails steps 子形态配置（B04）
// 由 types/bill.ts 的 BILL_STATUS_TRANSITIONS 语义驱动（状态机零改动），
// 把「持有 →（背书/贴现/托收）→ 兑付」的流程线性化为 done/active/todo 步骤项。
// 纯函数，便于单测与组件复用。

import type { RailsItem } from '../scope-rails/types';
import type { BillStatus } from '../../types/bill';

/**
 * 构建当前状态的步骤条路径（ScopeRails level.mode='steps' 的 items）。
 * - holding：当前态 + 三分支下一步（背书/贴现/托收，todo 可点选择）
 * - collected → paid：已达成路径 done + 当前 active + 下一步 todo
 * - endorsed / discounted / paid：终态，展示已达成路径
 * - overdue：异常态（risk 徽标）+ 恢复路径（持有/托收/兑付，todo）
 */
export function buildBillFlowSteps(current: BillStatus): RailsItem[] {
  switch (current) {
    case 'holding':
      return [
        { key: 'holding', label: '持有', state: 'active' },
        { key: 'endorsed', label: '已背书', state: 'todo' },
        { key: 'discounted', label: '已贴现', state: 'todo' },
        { key: 'collected', label: '已托收', state: 'todo' }
      ];
    case 'collected':
      return [
        { key: 'holding', label: '持有', state: 'done' },
        { key: 'collected', label: '已托收', state: 'active' },
        { key: 'paid', label: '已兑付', state: 'todo' }
      ];
    case 'paid':
      return [
        { key: 'holding', label: '持有', state: 'done' },
        { key: 'collected', label: '已托收', state: 'done' },
        { key: 'paid', label: '已兑付', state: 'active' }
      ];
    case 'endorsed':
      return [
        { key: 'holding', label: '持有', state: 'done' },
        { key: 'endorsed', label: '已背书', state: 'active' }
      ];
    case 'discounted':
      return [
        { key: 'holding', label: '持有', state: 'done' },
        { key: 'discounted', label: '已贴现', state: 'active' }
      ];
    case 'overdue':
      return [
        { key: 'overdue', label: '逾期', state: 'active', badge: 1, badgeTone: 'risk' },
        { key: 'holding', label: '恢复持有', state: 'todo' },
        { key: 'collected', label: '恢复托收', state: 'todo' },
        { key: 'paid', label: '兑付结清', state: 'todo' }
      ];
    default:
      return [];
  }
}
