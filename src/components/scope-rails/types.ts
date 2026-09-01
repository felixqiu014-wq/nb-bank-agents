/**
 * ScopeRails 层级轨道 —— 配置类型定义（规格 §1.1）
 * 全系统唯一的「维度 / 层级 / 流程」导航协议配置契约。
 * token 唯一来源：system.css（本文件只定义数据契约，不承载样式）。
 */

/** 单个轨道项 */
export interface RailsItem {
  /** 唯一 key（activeMap 的取值） */
  key: string;
  /** 展示文案 */
  label: string;
  /** 数量文案「银承（12）」 */
  count?: number;
  /** 异常徽标数（右上角红点/数字） */
  badge?: number;
  /** 徽标色调，默认 'risk' */
  badgeTone?: 'risk' | 'gold' | 'up';
  /** 二级项（父层展开，@drill 下钻二级） */
  children?: RailsItem[];
  /** 禁用项（须配 tooltip 说明原因，首版透传 title） */
  disabled?: boolean;
  /** 术语/说明（对接 GlossTooltip，首版透传 title） */
  tooltip?: string;
  /** 仅 variant="steps" 子形态使用 */
  state?: 'done' | 'active' | 'todo';
}

/** 一层轨道 */
export interface RailsLevel {
  /** 层 key（activeMap 的键） */
  key: string;
  /** 层标签（如「口径」），可省略 */
  label?: string;
  /** 形态：segment=pill 滑动胶囊 / chips=多选参数胶囊 / tabs=面板内局部 tab（ledger-tabs 轻量形态）/ steps=流程步骤条 */
  mode: 'segment' | 'chips' | 'tabs' | 'steps';
  items: RailsItem[];
  /** 与 items 一一对应的锚点 id（scrollspy + aria-controls） */
  anchors?: string[];
  /** 父层切换后的默认子项 */
  defaultItem?: string;
  /** 孙层参数：多选 + 横向滚动 + 可清空 */
  param?: boolean;
  /**
   * 父层关联（条件显示契约）：声明本层归属的父层与父层选中项。
   * - 仅当 activeMap[parent.levelKey] === parent.itemKey 时本层才渲染（父层未选中时隐藏，避免两层平铺）；
   * - 父层切换时本层自动复位到 defaultItem（准则二「父层未选中的子层收缩置灰」）。
   * 未设置则常驻显示。
   */
  parent?: { levelKey: string; itemKey: string };
}

/** 激活态映射：segment/steps 层为字符串 key，param(chips) 层为字符串数组（多选） */
export type ActiveMap = Record<string, string | string[]>;

/** @change 事件负载 */
export interface RailsChangePayload {
  levelKey: string;
  /** 被点击项 key（param 层为本次 toggle 的单项） */
  itemKey: string;
  activeMap: ActiveMap;
}

/** 导出动作负载 */
export interface RailsExportPayload {
  format: string;
  range: string;
}

/** tools.export 导出菜单配置（格式 + 范围 + 异步态，评审 89/101） */
export interface RailsExportTool {
  formats: string[];
  ranges: string[];
  onExport: (payload: RailsExportPayload) => void | Promise<void>;
}

/** 小工具区配置（每屏最多 1 个主按钮进此处，评审 3/89） */
export interface RailsTools {
  /** 🔍 搜索（可选） */
  search?: boolean;
  /** 导出 ▾ 菜单（内置件） */
  export?: RailsExportTool;
  /** ❓ 帮助（触发术语模式/首次引导） */
  help?: boolean;
  /** ⬆ 回顶 */
  backTop?: boolean;
}
