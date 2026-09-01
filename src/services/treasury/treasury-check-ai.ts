// 司库核对 · 机器人本地规则应答：基于报送规范口径回答审核规则类问题，不调用 FastGPT。

import { BILLING_TYPE_MAP, CONTRACT_FIELDS, CONTRACT_TYPE_MAP, CURRENCY_LIST, FILE_NAMING_RULE, FRAMEWORK_MAP } from './treasury-audit';

function listMap(map: Record<string, string>): string {
  return Object.entries(map).map(([code, label]) => `${code}（${label}）`).join('、');
}

/**
 * 本地规则应答：按关键词命中报送规范口径，未命中时给出入口指引。
 */
export function answerTreasuryQuestion(input: string): string {
  const text = input.trim();
  if (!text) return '请描述您要确认的审核口径问题，例如「合同类型代码有哪些合法值？」';

  if (/命名|文件名|file\s*name/i.test(text)) {
    return `合同数据文件命名需遵循「${FILE_NAMING_RULE}」：央企序号为 3 位数字，文件序号为 2 位数字，日期为 YYYYMMDD 格式（如 20240731）。命名不规范的文件无法通过上传校验。`;
  }

  if (/合同类型|CONTRACT_TYPE/i.test(text)) {
    return `合同类型（CONTRACT_TYPE）合法值为 ${listMap(CONTRACT_TYPE_MAP)}，属弱校验项，代码无效时记为警告，请修正为标准代码后重新报送。`;
  }

  if (/结算类型|BILLING_TYPE/i.test(text)) {
    return `结算类型（BILLING_TYPE）合法值为 ${listMap(BILLING_TYPE_MAP)}，属强校验项，代码无效将判定该行不通过。`;
  }

  if (/框架|FRAMEWORK/i.test(text)) {
    return `是否框架合同（FRAMEWORK_CONTRACT）合法值为 ${listMap(FRAMEWORK_MAP)}，属强校验项，仅允许 T00/T01 两个代码。`;
  }

  if (/币种|货币|CURRENCTCODE|GB\/T\s*12406/i.test(text)) {
    return `币种（CURRENCTCODE）须使用 GB/T 12406 标准三位字母型代码且全部大写，当前支持 ${CURRENCY_LIST.join('、')}。小写（如 cny）或非标准代码将判定该行不通过。`;
  }

  if (/日期|签订|起始|终止|9999/i.test(text)) {
    return '日期字段（签订日期、起始日期、终止日期、数据日期）统一为 YYYY-MM-DD 格式；签订日期、起始日期、数据日期不允许使用 9999-12-31，仅终止日期可在无限期合同时填 9999-12-31。';
  }

  if (/金额|数值|逗号/i.test(text)) {
    return '金额字段（合同总金额、已结算金额）保留小数点后两位，仅允许数字与小数点，不得包含逗号等千分位分隔符或特殊字符。';
  }

  if (/必填|哪些字段|字段要求|标准字段/i.test(text)) {
    const required = CONTRACT_FIELDS.filter(f => f.required).map(f => f.name);
    return `合同数据共 ${CONTRACT_FIELDS.length} 个标准字段，其中必填 ${required.length} 个：${required.join('、')}。强校验字段出问题将判定该行不通过，弱校验字段记为警告。`;
  }

  if (/得分|通过率|怎么算/i.test(text)) {
    return '审核得分 = 通过行数 ÷ 总行数 × 100（保留 1 位小数）。行内存任一强校验问题即判定该行不通过；90 分及以上为通过，70-90 分为需整改，70 分以下为未通过。';
  }

  if (/流程|怎么审核|如何审核|步骤/i.test(text)) {
    return '数据审核分两步：① 资料上传——上传按规范命名的合同数据 CSV（单文件 ≤ 50MB），系统自动完成命名校验与数据解析；② 文档解析审阅——系统自动匹配导入表头与 19 个合同标准字段，全部必填字段匹配成功后可提交审核，审核完成后在历史记录中查看结果并导出明细。';
  }

  return '我是司库核对助手，可解答合同数据报送审核口径问题，例如：文件命名规范、必填字段、合同类型/结算类型/框架标识合法值、币种代码、日期与金额格式、得分口径与审核流程。';
}
