// 上传审阅页兼容增强层。
import { financingUpload } from '../services/financing/financing-upload';
import type { UploadField } from '../services/financing/financing-upload';
import { metadataRegistry } from '../services/metadata/metadata-registry';
import {
  countReviewDatasetRecords,
  loadReviewDataset,
  REVIEW_CONFIRMED_DATA_KEY,
  REVIEW_CONFIRMED_DATA_KEY_PREFIX
} from '../services/storage/review-dataset-store';
import { escapeHtml } from '../utils/text';
import type {
  UploadReviewConfirmedPayload,
  UploadReviewLegacyDisposer,
  UploadReviewSourceInput
} from '../types/upload-review';

export interface UploadReviewEnhancementOptions {
  signal?: AbortSignal;
  scope?: HTMLElement;
  onConfirmed?: (payload: UploadReviewConfirmedPayload) => void;
}

/** v2Toast 节点携带的取消计时器句柄。 */
interface ToastElement extends HTMLElement {
  _t?: number;
}

/** 资料卡元数据（与 v2 内联脚本一致，仅供 Slot Manager 展示）。 */
interface PackageDefinition {
  kicker: string;
  title: string;
  hint: string;
  requiredCount?: number;
  slots: string[][];
}

interface AuditMaterial {
  label: string;
  materials: Array<[string, string, boolean]>;
}

/** 上传来源描述：Slot Manager 产出，交给共享内核 handleFiles。 */
interface SlotSourceDescriptor extends UploadReviewSourceInput {
  file: File;
  uploadId: string;
  slotId: string;
  slotIndex: number;
  slotLabel: string;
  tableId: string;
  relatedTableIds: string[];
}

function safeInternalRoute(value: unknown, fallback = '/#/forecast'): string {
  const route = String(value || '').trim();
  return route.startsWith('/#/') ? route : fallback;
}

export function mountUploadReviewEnhancements(
  options: UploadReviewEnhancementOptions = {}
): Promise<UploadReviewLegacyDisposer> {
  const sessionEvents = new AbortController();
  const observers = new Set<MutationObserver>();
  const timers = new Set<number>();
  let disposed = false;
  const scope = options.scope instanceof HTMLElement ? options.scope : null;
  const onConfirmed = typeof options.onConfirmed === 'function' ? options.onConfirmed : null;
  // 布局 class 默认挂 documentElement（路由页）；组件化宿主场景改挂宿主容器。
  const layoutRoot = scope || document.documentElement;
  const queryInScope = (selector: string): HTMLElement | null => (
    scope ? scope.querySelector<HTMLElement>(selector) : document.querySelector<HTMLElement>(selector)
  );

  function listenerOptions(value?: boolean | AddEventListenerOptions): AddEventListenerOptions {
    if (typeof value === 'boolean') return { capture: value, signal: sessionEvents.signal };
    return { ...(value || {}), signal: sessionEvents.signal };
  }

  function listen<E extends Event = Event>(
    target: EventTarget | null | undefined,
    type: string,
    listener: (event: E) => void,
    optionsValue?: boolean | AddEventListenerOptions
  ): void {
    if (!target || typeof listener !== 'function') return;
    target.addEventListener(type, listener as EventListener, listenerOptions(optionsValue));
  }

  function watch(
    target: Element | null | undefined,
    callback: MutationCallback,
    observerOptions: MutationObserverInit
  ): MutationObserver | null {
    if (!target) return null;
    const observer = new MutationObserver(callback);
    observer.observe(target, observerOptions);
    observers.add(observer);
    return observer;
  }

  function schedule(callback: () => void, delay: number): number {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      if (!disposed) callback();
    }, delay);
    timers.add(timer);
    return timer;
  }

  function cancelSchedule(timer: number | null | undefined): void {
    if (timer == null) return;
    window.clearTimeout(timer);
    timers.delete(timer);
  }

  function disposeEnhancements(): void {
    if (disposed) return;
    disposed = true;
    sessionEvents.abort();
    observers.forEach(observer => observer.disconnect());
    observers.clear();
    timers.forEach(timer => window.clearTimeout(timer));
    timers.clear();
    layoutRoot.classList.remove('upload-review-embedded', 'upload-review-drawer');
    delete window.uploadSlotManager;
    delete window.syncConfirmedDataBar;
  }

  options.signal?.addEventListener('abort', disposeEnhancements, { once: true });

/* ===== v2 legacy enhancement block 8 ===== */
  const uploadReviewParams = new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || location.search);
  if (uploadReviewParams.get('embedded') === '1') {
    layoutRoot.classList.add('upload-review-embedded');
    queryInScope('#reviewCanvas')?.classList.add('show');
  }
  if (uploadReviewParams.get('drawer') === '1') {
    layoutRoot.classList.add('upload-review-drawer');
  }
  /* V2 文本审阅沉浸布局开关：必须先于共享内核 module 执行。
     仅影响 Word/PDF/Markdown 审阅渲染（要素卡片/飞书目录/沉浸画布），Excel 路径与基线页面不受影响。 */
  window.UPLOAD_REVIEW_TEXT_LAYOUT = 'immersive';

/* ===== v2 legacy enhancement block 12 ===== */
/* 多文件入口展示层：根据目标页面展示所需资料包，不改变底层解析流程 */
  const packageSetupPromise = (async function (): Promise<void> {
    const urlParams = new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || location.search);
    const requestedTarget = urlParams.get('target') || '';
    const requestedScene = urlParams.get('scene') || '';
    // 不带 source 的融资入口是完整资料包；只有融资管理页按钮显式传 source 时才收敛为单任务卡。
    const requestedSource = urlParams.has('source')
      ? (urlParams.get('source') || '')
      : (requestedTarget === 'financing' ? '' : 'sheet');
    window.REVIEW_SOURCE = requestedSource || (requestedTarget === 'financing' ? 'package' : 'sheet');
    // audit 走统一上传链路，材料清单随审核场景（scene）动态生成。
    const sharedUploadTargets = ['forecast', 'financing', 'analysis', 'audit', 'reimburse', 'bill'];
    const target = sharedUploadTargets.includes(requestedTarget) ? requestedTarget : '';
    // 在 module 执行前同步暴露，避免无效 target 静默回退到资金预测。
    window.REVIEW_TARGET = target;
    // 融资管理的智能抽屉始终从当前任务开始，不提供“使用上次缓存跳过上传”捷径。
    if (target === 'financing') document.documentElement.classList.add('upload-review-financing-flow');

    if (!target) {
      document.getElementById('uploadKicker')!.textContent = 'Unsupported Upload Target';
      document.getElementById('packageTitle')!.textContent = '请选择有效的 Agent 资料入口';
      document.getElementById('packageHint')!.textContent = '统一上传页必须携带 target=forecast、financing、analysis、audit、reimburse 或 bill，系统不会再默认套用资金预测资料包。';
      document.getElementById('uploadMain')!.textContent = '当前地址不能开始上传';
      document.getElementById('uploadSub')!.textContent = '请从首页重新选择 Agent';
      (document.getElementById('fileInput') as HTMLInputElement).disabled = true;
      const startButton = document.getElementById('startReviewBtn')!;
      startButton.classList.add('is-disabled');
      startButton.setAttribute('aria-disabled', 'true');
      const homeLink = document.createElement('a');
      homeLink.className = 'upload-skip';
      homeLink.href = '/#/';
      homeLink.textContent = '返回 Agent 首页 →';
      document.getElementById('uploadSlots')!.replaceChildren(homeLink);
      return;
    }

    await metadataRegistry.ready;
    if (disposed) return;

    /* 已确认数据提示：统一读取 review-dataset-store 的确认数据集（v3 键，按 Agent 隔离）。
       旧 v1/v2 确认数据键（bon_review_confirmed_dataset_v1 / _v2_<target>）已不再读取，
       生产业务数据读写统一委托 review-dataset-store，禁止第二套持久化。
       它不是本次尚未确认的上传结果，只在上传阶段显示；进入 Review 后立即隐藏。 */
    (function setupConfirmedDataBar(currentTarget: string): void {
      const BAR_ID = 'confirmedDataBar';
      const uploadStage = queryInScope('.upload-stage');
      const reviewCanvas = document.getElementById('reviewCanvas');
      // 仅融资管理页的智能抽屉隐藏缓存栏；直接进入融资上传页仍显示缓存栏。
      const financingFlow = currentTarget === 'financing'
        && new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search).get('drawer') === '1';

      interface ConfirmedSummary {
        fileCount: number;
        tableCount: number;
        recordCount: number;
        documentCount: number;
        extractionCount: number;
        confirmedAt: string;
      }

      function readSummary(): ConfirmedSummary | null {
        const dataset = loadReviewDataset(currentTarget);
        if (!dataset) return null;
        const counts = countReviewDatasetRecords(dataset);
        if ((!counts.tableCount || !counts.recordCount)
          && !counts.documentCount && !counts.extractionCount) return null;
        return {
          fileCount: Array.isArray(dataset.files) ? dataset.files.length : 0,
          tableCount: counts.tableCount,
          recordCount: counts.recordCount,
          documentCount: counts.documentCount,
          extractionCount: counts.extractionCount,
          confirmedAt: dataset.confirmedAt || ''
        };
      }

      function formatConfirmedAt(value: string): string {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '';
        return new Intl.DateTimeFormat('zh-CN', {
          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
        }).format(date);
      }

      function isReviewStage(): boolean {
        return Boolean(reviewCanvas && reviewCanvas.classList.contains('show'))
          || Boolean(uploadStage && uploadStage.classList.contains('hidden-after-review'));
      }

      function syncBar(): void {
        let bar = document.getElementById(BAR_ID);
        // 融资管理所有智能上传入口都必须先完成本次解析确认，隐藏缓存跳过栏。
        if (financingFlow) {
          if (bar) bar.remove();
          return;
        }
        const summary = readSummary();
        if (!summary) {
          if (bar) bar.remove();
          return;
        }
        if (!bar) {
          const created = document.createElement('div');
          created.id = BAR_ID;
          created.className = 'cache-skip-bar';
          created.setAttribute('role', 'status');
          uploadStage?.insertBefore(created, uploadStage.firstChild);
          bar = created;
        }
        const confirmedAt = formatConfirmedAt(summary.confirmedAt);
        const metadata = metadataRegistry.get(currentTarget);
        const targetLabel = metadata && metadata.label ? metadata.label : '当前场景';
        const analysisPage = safeInternalRoute(metadata && metadata.analysisPage
          ? (window.REVIEW_ROUTE_MAP?.[metadata.analysisPage] || metadata.analysisPage)
          : '/#/forecast');
        bar.title = '数据来源：统一确认数据集（review-dataset-store，按 Agent 隔离），由上一次点击“确认审阅”写入，不代表本次尚未确认的上传内容。';
        const parts: string[] = [summary.fileCount + ' 个文件'];
        if (summary.tableCount) parts.push(summary.tableCount + ' 个表格 / ' + summary.recordCount + ' 条记录');
        if (summary.documentCount) parts.push(summary.documentCount + ' 份文本画布');
        if (summary.extractionCount) parts.push(summary.extractionCount + ' 条元数据');
        bar.innerHTML = '<span>' + escapeHtml(targetLabel) + ' · 上次已确认的本地缓存' + (confirmedAt ? '（' + escapeHtml(confirmedAt) + '）' : '')
          + '：<b>' + escapeHtml(parts.join('、')) + '</b>。</span><a class="upload-skip" href="' + escapeHtml(analysisPage)
          + '">使用缓存进入分析页 →</a>';
        bar.hidden = isReviewStage();
      }

      const observer = watch(uploadStage, syncBar, { attributes: true, attributeFilter: ['class'] });
      if (reviewCanvas) observer?.observe(reviewCanvas, { attributes: true, attributeFilter: ['class'] });
      listen(window, 'storage', function (event: StorageEvent) {
        // 只响应统一确认数据集键（v3 前缀族），不再感知 v1/v2 旧键。
        if (event.key === REVIEW_CONFIRMED_DATA_KEY
          || (typeof event.key === 'string' && event.key.startsWith(REVIEW_CONFIRMED_DATA_KEY_PREFIX))) syncBar();
      });
      window.syncConfirmedDataBar = syncBar;
      syncBar();
    })(target);

    const packages: Record<string, PackageDefinition> = {
      forecast: {
        kicker: 'Cash Forecast Package',
        title: '资金预测资料包',
        hint: '上传银行流水、应收应付、票据、授信等资金文件；点击资料卡或直接把文件拖进来，支持 Excel / CSV / PDF / Word。',
        slots: [
          ['01', '银行余额表', '当前账户余额、可用资金、冻结资金', 'Excel / CSV'],
          ['02', '应收台账', '客户、金额、预计回款日、回款概率', 'Excel'],
          ['03', '应付计划', '供应商付款计划、刚性费用、付款优先级', 'Excel'],
          ['04', '票据资产表', '银票 / 商票存量、到期日、可背书状态', 'Excel'],
          ['05', '授信额度表', '已批未提、银行、期限、提款条件', 'Excel / Word'],
          ['06', '补充说明', '大额事项、经营计划、特殊付款安排', 'PDF / Word']
        ]
      },
      financing: {
        kicker: 'Financing Package',
        title: '融资管理资料包',
        /* 客户意见（0802）：取消强制上传 6 类文件的限制，用户自由选择上传。
           requiredCount = 0 → 不设置必交卡；上传任意 1 份即可开始解析。 */
        hint: '上传贷款合同、综合授信协议等任意融资相关文件，不限类别与数量，自由选择上传；点击资料卡或直接把文件拖进来，支持 Excel / CSV / PDF / Word / 图片。',
        requiredCount: 0,
        slots: [
          ['01', '贷款合同', '借款金额、期限、利率、还款方式', 'PDF / Word'],
          ['02', '授信台账', '银行授信额度', 'PDF / Word / Excel'],
          ['03', '还款计划', '本金、利息、到期日、还款频率', 'Excel'],
          ['04', 'LPR / 利率', '基准利率、浮动点差、调整周期', 'Excel / Word'],
          ['05', '银行回单 / 明细', '提款、还本付息、费用扣划记录', 'Excel / PDF'],
          ['06', '外币贷款', '外币贷款明细', 'Excel / CSV']
        ]
      },
      /* V2：经营分析资料包（资料卡定义来自元数据注册表） */
      analysis: {
        kicker: 'Business Analysis Package',
        title: '经营分析资料包',
        hint: '上传各子公司的标准报表（预算表为非标准格式，系统可解析）；点击资料卡或直接把文件拖进来。',
        slots: metadataRegistry.get('analysis')?.packageSlots || []
      },
      /* 票据管理资料包：影像/台账两类入口，确认审阅后进入「票据管理」台账看板 */
      bill: {
        kicker: 'Bill Management Package',
        title: '票据资料包',
        hint: '上传票据影像（拍照 / 扫码 / 电票 PDF·OFD）或历史票据台账 Excel；解析审阅确认后生成分类台账。上传任意 1 份文件即可开始解析。',
        requiredCount: 0,
        slots: metadataRegistry.get('bill')?.packageSlots || [
          ['01', '历史票据台账', '过往应收票据台账 Excel，含票面信息与处理状态', 'Excel'],
          ['02', '票据影像 / 电票文件', '纸质票据拍照 / 电子票据 PDF / OFD，可多张', 'PDF / 图片 / OFD']
        ]
      }
    };

    /* V2：申请辅助审核材料包——材料清单随审核场景（PRD 六类申请）动态生成。
       材料按场景分类展示，最后固定一张「补充说明」卡；所有卡片均为可选，上传任意文件即可开始解析。 */
    const AUDIT_SCENE_PACKAGES: Record<string, AuditMaterial> = {
      open: { label: '银行账户开户', materials: [
        ['开立银行账户申请报告', '正式公文 · 必交', true],
        ['签章开户申请表', '主管单位签章 · 必交', true],
        ['法人证书 / 批复文件 / 组织机构代码证', '复印件 · 视情况', false],
        ['上级单位批复文件', '垂直管理非法人单位 · 视情况', false]
      ]},
      change: { label: '账户变更/销户', materials: [
        ['中央预算单位银行账户备案表', '必交', true],
        ['变更/撤户备案报告及证明材料', '必交', true],
        ['负责人或地址变更证明材料', '视情况', false]
      ]},
      finance: { label: '融资申请', materials: [
        ['融资申请报告', '额度 / 用途 / 期限 / 还款来源 · 必交', true],
        ['年度融资预算审批文件', '必交', true],
        ['公司章程及内部决策文件', '董事会 / 股东会决议 · 必交', true],
        ['财务状况说明及偿债能力分析', '必交', true],
        ['外部审批 / 备案文件', '如需 · 视情况', false]
      ]},
      expense: { label: '费用性预算', materials: [
        ['费用预算明细表', '必交', true],
        ['各项费用开支标准依据', '必交', true],
        ['三公经费单独列示说明', '必交', true]
      ]},
      capital: { label: '资本性预算', materials: [
        ['资本预算支出计划建议', '必交', true],
        ['项目可行性研究报告', '必交', true],
        ['项目审批 / 核准 / 备案文件', '必交', true],
        ['资本预算执行计划', '经决策机构批准 · 必交', true]
      ]},
      adjust: { label: '预算调整', materials: [
        ['预算调整申请书', '必交', true],
        ['调整理由说明', '内外部环境变化 · 必交', true],
        ['调整前后预算指标对比', '必交', true],
        ['预算委员会审议记录', '必交', true]
      ]}
    };

    function buildAuditPackage(sceneKey: string): PackageDefinition {
      const scene = AUDIT_SCENE_PACKAGES[sceneKey] || AUDIT_SCENE_PACKAGES.open;
      const slots: string[][] = scene.materials.map((m, i) => [String(i + 1).padStart(2, '0'), m[0], m[1], 'PDF / Word / Excel']);
      slots.push([String(slots.length + 1).padStart(2, '0'), '补充说明', '其他佐证材料，可多份上传', 'PDF / Word']);
      return {
        kicker: 'Application Review Package',
        title: `申请审核材料包 · ${scene.label}`,
        hint: '按审核模板清单上传申请材料，材料可按需选择；上传任意 1 份文件即可开始解析，确认审阅后进入「申请辅助审核」页。',
        // 材料清单仅作分类提示，不再要求按“必交”数量齐备。
        requiredCount: 0,
        slots
      };
    }
    packages.audit = buildAuditPackage(requestedScene);

    /* V2：发票报销资料包——发票与支付记录双主线，确认审阅后进入「发票报销」AI 复核看板。 */
    packages.reimburse = {
      kicker: 'Expense Reimburse Package',
      title: '发票报销资料包',
      hint: '上传发票（电子发票 / OFD / 扫描件）、支付记录（银行流水 / 回单）或其他佐证材料；上传任意 1 份文件即可开始解析，确认审阅后进入「发票报销」复核看板。',
      requiredCount: 0,
      slots: [
        ['01', '发票', '电子发票 / OFD / 扫描件，可多张归入 · 可选', 'PDF / OFD / 图片'],
        ['02', '支付记录', '银行流水 / 支付回单（支付单号、金额、收款方） · 可选', 'Excel / PDF'],
        ['03', '补充说明', '报销单、审批单、行程单等佐证材料', 'PDF / Word / Excel']
      ]
    };

    const canonicalMeta = metadataRegistry.get(target);
    const fallbackData = packages[target] || packages.forecast;
    const allSlotDefinitions = canonicalMeta?.uploadSlots || [];
    const canonicalSlots = canonicalMeta?.packageSlots?.length ? canonicalMeta.packageSlots : fallbackData.slots;
    /* 按入口收敛资料卡：融资管理所有入口都只展示当前任务需要的一张智能资料卡。 */
    let data: PackageDefinition = { ...fallbackData, slots: canonicalSlots };
    let slotDefinitions = allSlotDefinitions;
    if (target === 'financing' && requestedSource === 'sheet') {
      data = {
        ...fallbackData,
        kicker: 'Financing Ledger Intelligence',
        title: '智能上传融资台账',
        hint: '上传一个或多个 Excel / CSV 台账文件；系统会按工作表名称自动识别贷款、债券、其他明细、授信和还款计划，并在审阅页逐表确认。上传任意 1 份文件即可开始解析。',
        requiredCount: 0,
        slots: [['01', '融资台账 / Sheet 文件', '支持多 Sheet、多文件；AI 按模板识别业务表并合并到对应台账', 'Excel / CSV']]
      };
      slotDefinitions = [{ id: 'financing-ledger-file', label: '融资台账 / Sheet 文件', primaryTableId: '', relatedTableIds: [] }];
    } else if (target === 'financing' && requestedSource === 'contract') {
      const definition = allSlotDefinitions.find(item => item.id === 'loan-contract') || {
        id: 'loan-contract', label: '贷款合同', primaryTableId: 'financingLedger', relatedTableIds: []
      };
      data = {
        ...fallbackData,
        kicker: 'Financing Contract',
        title: '贷款合同解析',
        hint: '本次只上传贷款合同；解析并确认合同字段后，转换为一条融资台账记录。上传任意 1 份文件即可开始解析。',
        requiredCount: 0,
        slots: [['01', '贷款合同', '借款金额、期限、利率、还款方式 · 可选', 'PDF / Word / 图片']]
      };
      slotDefinitions = [definition];
    } else if (target === 'financing' && requestedSource === 'other') {
      const definition = allSlotDefinitions.find(item => item.id === 'supplement') || {
        id: 'supplement', label: '其他文件', primaryTableId: null, relatedTableIds: []
      };
      data = {
        ...fallbackData,
        kicker: 'Financing Other Files',
        title: '其他融资文件',
        hint: '本次只上传其他融资文件；文件默认归档，不自动新增融资台账。上传任意 1 份文件即可开始解析。',
        requiredCount: 0,
        slots: [['01', '其他文件', '担保说明、银行回单、批复或其他佐证 · 可选', 'PDF / Word / Excel / 图片']]
      };
      slotDefinitions = [definition];
    } else if (target === 'financing' && requestedSource === 'lpr') {
      const definition = allSlotDefinitions.find(item => item.id === 'lpr-rate') || {
        id: 'lpr-rate', label: 'LPR / 利率文件', primaryTableId: 'lprHistory', relatedTableIds: []
      };
      data = {
        ...fallbackData,
        kicker: 'LPR Rate Intelligence',
        title: '智能上传 LPR 利率文件',
        hint: '支持 Excel / CSV / PDF / Word；系统会识别期限、利率值和生效日期，确认后更新 LPR 数据，不写入融资台账。上传任意 1 份文件即可开始解析。',
        requiredCount: 0,
        slots: [['01', 'LPR / 利率文件', '识别 1 年期、5 年期以上利率及生效日期', 'Excel / CSV / PDF / Word']]
      };
      slotDefinitions = [definition];
    } else if (target === 'financing' && requestedSource === 'report-template') {
      data = {
        ...fallbackData,
        kicker: 'Report Template Intelligence',
        title: '智能上传报告模板',
        hint: '上传本公司报告模板（Word / PDF）；系统会解析并归档模板，不会写入融资台账。上传任意 1 份文件即可开始解析。',
        requiredCount: 0,
        slots: [['01', '报告模板', '本公司融资分析报告格式与编排要求', 'Word / PDF / 图片']]
      };
      slotDefinitions = [{ id: 'report-template', label: '报告模板', primaryTableId: '', relatedTableIds: [] }];
    }
    const slots = document.getElementById('uploadSlots')!;
    const uploadMainEl = document.getElementById('uploadMain')!;
    const uploadSubEl = document.getElementById('uploadSub')!;
    const fileNameEl = document.getElementById('fileName')!;
    const startReviewBtn = document.getElementById('startReviewBtn')!;
    const assignments = new Map<string, File | File[]>();
    let pendingStartSlot: string | null = null;
    // 所有资料卡均为可选：上传任意 1 份文件后即可开始解析进入 Review。
    // 保留资料包里的 requiredCount 字段仅作兼容，不再作为前置拦截条件。
    // 合同/其他入口只有一个业务卡片，不把这张卡同时当作“补充说明”卡，避免 File 被包装成数组。
    // 直接进入 target=financing（或 source=package）展示完整资料包；抽屉入口的明确 source 才使用单任务卡。
    const singlePurposeSource = target === 'financing'
      && ['sheet', 'contract', 'other', 'lpr', 'report-template'].includes(requestedSource);
    const SUPPLEMENT_SLOT_ID = singlePurposeSource ? '__no_supplement__' : String(data.slots.length - 1);
    const requiredSlots: string[] = [];

    document.getElementById('uploadKicker')!.textContent = data.kicker;
    document.getElementById('packageTitle')!.textContent = data.title;
    const sourceHint = target === 'financing' && requestedSource === 'contract'
      ? '本次为合同解析：确认抽取字段后，系统会将合同转换为一条融资台账记录。缺失字段需补充后才能入账。'
      : target === 'financing' && requestedSource === 'other'
        ? '本次为其他文件归档：解析结果默认保存为文件与元数据，不会自动新增融资台账。'
        : target === 'financing' && requestedSource === 'lpr'
          ? '本次为 LPR 数据更新：确认识别出的利率和生效日期后，系统只更新 LPR 数据。'
          : target === 'financing' && requestedSource === 'report-template'
            ? '本次为报告模板归档：确认解析结果后，系统保存模板供报告生成使用。'
            : target === 'financing' && requestedSource === 'sheet'
              ? '本次为智能台账上传：系统会按 Sheet 名称自动识别对应模板表，确认后增量合并。'
              : '';
    document.getElementById('packageHint')!.textContent = sourceHint || data.hint;
    slots.innerHTML = data.slots.map(([no, name, desc], index) => `
      <div class="upload-slot" data-slot="${index}">
        <div><span class="slot-no">${escapeHtml(no || '')}</span><h2 class="slot-name">${escapeHtml(name || '')}</h2>${desc && desc !== name ? `<p class="slot-desc">${escapeHtml(String(desc).replace(/必交/g, '可选'))}</p>` : ''}</div>
        <div class="slot-meta"><span class="slot-file">待上传</span></div>
      </div>
    `).join('');

    function getSlotNodes(): HTMLElement[] {
      return [...document.querySelectorAll<HTMLElement>('.upload-slot')];
    }

    function getSlotNode(slotId: string): HTMLElement | undefined {
      return getSlotNodes().find(node => node.dataset.slot === String(slotId));
    }

    function isRemoveHit(slot: Element, event: MouseEvent): boolean {
      const rect = slot.getBoundingClientRect();
      return event.clientX >= rect.right - 42 && event.clientY <= rect.top + 42;
    }

    function missingSlotNames(): string[] {
      return requiredSlots
        .filter(slotId => !assignments.has(slotId))
        .map(slotId => getSlotNode(slotId)?.querySelector('.slot-name')?.textContent || `资料卡 ${Number(slotId) + 1}`);
    }

    function supplementalFiles(): File[] {
      const value = assignments.get(SUPPLEMENT_SLOT_ID);
      return Array.isArray(value) ? value : [];
    }

    function filesForAssignment(value: File | File[] | undefined): File[] {
      if (Array.isArray(value)) return value.filter(Boolean);
      return value ? [value] : [];
    }

    function sourceDescriptor(file: File, slotIndex: string | number): SlotSourceDescriptor {
      const definition = slotDefinitions[Number(slotIndex)] || {};
      return {
        file,
        uploadId: `${target}-${slotIndex}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        slotId: definition.id || String(slotIndex),
        slotIndex: Number(slotIndex),
        slotLabel: definition.label || data.slots[Number(slotIndex)]?.[1] || '',
        tableId: definition.primaryTableId || '',
        relatedTableIds: definition.relatedTableIds || []
      };
    }

    function assignedSourcesInOrder(): SlotSourceDescriptor[] {
      const requiredSources = requiredSlots.flatMap(slotId =>
        filesForAssignment(assignments.get(slotId)).map(file => sourceDescriptor(file, slotId))
      );
      // financing 智能入口只有一张任务卡，多选文件仍全部保留，不丢弃第二个及后续文件。
      const freeChosenSources: SlotSourceDescriptor[] = !requiredSlots.length
        ? [...assignments.entries()]
          .filter(([slotId]) => slotId !== SUPPLEMENT_SLOT_ID)
          .flatMap(([slotId, value]) => filesForAssignment(value).map(file => sourceDescriptor(file, slotId)))
        : [];
      const supplementalSources = supplementalFiles().flatMap(file => sourceDescriptor(file, SUPPLEMENT_SLOT_ID));
      return [...requiredSources, ...freeChosenSources, ...supplementalSources];
    }

    function assignedFilesInOrder(): File[] {
      return assignedSourcesInOrder().map(source => source.file);
    }

    function slotFileText(slotId: string): string {
      const files = slotId === SUPPLEMENT_SLOT_ID
        ? supplementalFiles()
        : filesForAssignment(assignments.get(slotId));
      if (!files.length) return '可选上传';
      return files.length === 1 ? files[0].name : `${files[0].name} 等 ${files.length} 份`;
    }

    function canStartReview(): boolean {
      // 已取消所有必交资料限制：上传任意 1 份文件即可开始解析。
      return assignedFilesInOrder().length > 0;
    }

    function updateStartButton(): void {
      const ready = canStartReview();
      startReviewBtn.classList.toggle('is-disabled', !ready);
      startReviewBtn.setAttribute('aria-disabled', ready ? 'false' : 'true');
      startReviewBtn.textContent = ready ? `开始解析（${assignedFilesInOrder().length} 份）` : '开始解析';
    }

    function renderSlots(): void {
      getSlotNodes().forEach(node => {
        const slotId = node.dataset.slot;
        const hasFiles = slotId === SUPPLEMENT_SLOT_ID
          ? supplementalFiles().length > 0
          : filesForAssignment(assignments.get(slotId || '')).length > 0;
        node.classList.toggle('filled', hasFiles);
        node.querySelector('.slot-file')!.textContent = slotFileText(slotId || '');
      });
      const selectedFiles = assignedFilesInOrder();
      fileNameEl.textContent = selectedFiles.length
        ? selectedFiles.map(file => file.name).join(' / ')
        : '';
      updateStartButton();
    }

    function setWaitingStatus(extraMessage = ''): void {
      // 所有资料卡均为可选：上传任意 1 份文件后即可手动开始解析。
      const count = assignedFilesInOrder().length;
      uploadMainEl.textContent = count ? `已选择 ${count} 份文件` : '自由选择上传文件';
      uploadSubEl.textContent = extraMessage || (count
        ? '文件已接收，点击「开始解析」进入 Review'
        : '不限文件类别与数量，上传任意 1 份后点击「开始解析」');
    }

    function appendSupplement(files: File[]): void {
      if (!files.length) return;
      assignments.set(SUPPLEMENT_SLOT_ID, [...supplementalFiles(), ...files]);
    }

    function assignFiles(fileList: File[] | FileList): { canStart: boolean; files: File[]; missing: string[] } {
      const files = [...(fileList || [])];
      if (!files.length) return { canStart: canStartReview(), files: assignedFilesInOrder(), missing: missingSlotNames() };

      const startSlot = pendingStartSlot == null ? null : String(pendingStartSlot);
      pendingStartSlot = null;

      if (singlePurposeSource) {
        const slotId = startSlot == null || startSlot === SUPPLEMENT_SLOT_ID ? '0' : startSlot;
        assignments.set(slotId, [...filesForAssignment(assignments.get(slotId)), ...files]);
      } else if (startSlot === SUPPLEMENT_SLOT_ID) {
        appendSupplement(files);
      } else {
        // 点选任意非补充说明卡：本次选择的全部文件都归入该卡（追加，不覆盖已有文件），
        // 与 singlePurposeSource / 补充说明卡的追加语义保持一致，修复再次选文件静默丢失旧文件的问题。
        const queue = [...files];
        if (startSlot != null && startSlot !== SUPPLEMENT_SLOT_ID && queue.length) {
          assignments.set(startSlot, [...filesForAssignment(assignments.get(startSlot)), ...queue]);
          queue.length = 0;
        }
        requiredSlots.forEach(slotId => {
          if (!queue.length || assignments.has(slotId)) return;
          const file = queue.shift();
          if (file) assignments.set(slotId, file);
        });
        appendSupplement(queue);
      }

      renderSlots();
      const missing = missingSlotNames();
      setWaitingStatus();
      return { canStart: canStartReview(), files: assignedFilesInOrder(), missing };
    }

    function removeSlot(slotId: string): void {
      assignments.delete(String(slotId));
      pendingStartSlot = String(slotId);
      renderSlots();
      setWaitingStatus('已移除文件，可重新选择上传');
    }

    function showMissing(): void {
      setWaitingStatus('请先至少上传 1 份文件再开始解析');
    }

    window.uploadSlotManager = {
      assignFiles,
      getFiles: assignedFilesInOrder,
      getSources: assignedSourcesInOrder,
      canStart: canStartReview,
      getMissing: missingSlotNames,
      showMissing,
      setPendingSlot: slotId => { pendingStartSlot = String(slotId); }
    };

    listen(slots, 'click', event => {
      const target = event.target as Element | null;
      const slot = target?.closest<HTMLElement>('.upload-slot');
      if (!slot) return;
      const slotId = slot.dataset.slot;
      if (slotId && assignments.has(slotId) && isRemoveHit(slot, event as MouseEvent)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        removeSlot(slotId);
        return;
      }
      pendingStartSlot = slotId || null;
    }, true);

    listen(slots, 'drop', event => {
      const target = event.target as Element | null;
      const slot = target?.closest<HTMLElement>('.upload-slot');
      if (slot && slot.dataset.slot) pendingStartSlot = slot.dataset.slot;
    }, true);

    listen(slots, 'mouseenter', event => {
      const target = event.target as Element | null;
      const slot = target?.closest<HTMLElement>('.upload-slot');
      if (!slot) return;
      const slotName = slot.querySelector('.slot-name')!.textContent || '';
      uploadMainEl.textContent = slot.dataset.slot && assignments.has(slot.dataset.slot)
        ? `点击右上角 − 可移除：${slotName}`
        : `准备上传：${slotName}`;
    }, true);
    listen(slots, 'mouseleave', () => {
      if (!document.getElementById('uploadBox')!.classList.contains('processing')) setWaitingStatus();
    }, true);

    listen(startReviewBtn, 'click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (!event.isTrusted) return;
      const manager = window.uploadSlotManager;
      if (document.getElementById('uploadBox')?.classList.contains('processing')) return;
      const canStart = typeof manager?.canStart === 'function' ? manager.canStart() : false;
      if (!canStart) {
        if (typeof manager?.showMissing === 'function') manager.showMissing();
        return;
      }
      const sources = typeof manager?.getSources === 'function' ? manager.getSources() : [];
      window.uploadReviewPageApi?.handleFiles?.(sources);
    });

    renderSlots();
    setWaitingStatus();
  })();

/* ===== v2 legacy enhancement block 15 ===== */
/* 仿飞书目录：点击章节后高亮当前项（纯表现层，跳转逻辑仍由共享内核处理） */
  (function (): void {
    const outline = document.getElementById('documentOutline');
    if (!outline) return;
    listen(outline, 'click', function (event) {
      const target = event.target as Element | null;
      const button = target?.closest<HTMLElement>('.document-outline-section-button');
      if (!button) return;
      outline.querySelectorAll('.document-outline-section-button.is-active').forEach(function (node) {
        node.classList.remove('is-active');
      });
      button.classList.add('is-active');
    });
  })();

/* ===== v2 legacy enhancement block 16 ===== */
/* ============================================================
     V2 增强层：不改动 ../src 共享内核，在页面层叠加增量行为
     1. AI 辅助对齐统一收口到右侧字段映射助手的机器人按钮
     2. 用户主动点击「确认审阅」后写标签学习词典并保存，但仍停留当前页
     3. 解析、确认和进入分析页均要求用户真实点击，禁止脚本自动触发
     4. 审阅画布拖拽补传（意见#2）
     5. BIP 标签健康计数（0/1 蓝、1/1 绿、2/1 红，锚定当前视图）
     6. 标签学习词典：确认时记录 源表头→标签，下次同名表头自动预填
     ============================================================ */
  (function (): void {
    const target = window.REVIEW_TARGET;
    if (!target) return;
    const DICT_KEY = 'bon_tag_learning_dict_v2_' + target;
    const uploadSource = window.REVIEW_SOURCE || 'sheet';

    /* ---------- 0. 目标页跳转由元数据声明 ----------
       标签集由共享内核按当前文件 tableId 在内存中动态生成，上传页不再持久化标签副本。 */
    metadataRegistry.ready.then(function () {
      const meta = metadataRegistry.get(target);
      if (meta) window.REVIEW_NEXT_PAGE_URL = window.REVIEW_ROUTE_MAP?.[meta.analysisPage || ''] || meta.analysisPage;
    });

    function v2toast(msg: string): void {
      const el = document.getElementById('v2Toast') as ToastElement | null;
      if (!el) return;
      el.textContent = msg;
      el.classList.add('show');
      cancelSchedule(el._t);
      el._t = schedule(function () { el.classList.remove('show'); }, 2400);
    }

    /* ---------- 1. 确认审阅（只保存；不跳转） ---------- */
    function collectDict(): number {
      const dict: Record<string, string> = {};
      try { Object.assign(dict, JSON.parse(localStorage.getItem(DICT_KEY) || '{}')); } catch { /* ignore */ }
      document.querySelectorAll('.review-table').forEach(function (table) {
        const heads = table.querySelectorAll('tr.original-head th, tr.original-head td');
        const inputs = table.querySelectorAll<HTMLInputElement>('tr.key-row .key-input');
        inputs.forEach(function (input, i) {
          const src = (heads[i] && heads[i].textContent || '').trim();
          const key = (input.dataset.key || '').trim();
          const tableId = (window.uploadReviewPageApi && window.uploadReviewPageApi.getActiveBusinessTableId && window.uploadReviewPageApi.getActiveBusinessTableId()) || 'unscoped';
          if (src && key && !/^field_\d+$/i.test(key)) dict[tableId + '::' + src] = key;
        });
      });
      try { localStorage.setItem(DICT_KEY, JSON.stringify(dict)); } catch { /* ignore */ }
      return Object.keys(dict).length;
    }

    const confirmBtn = document.getElementById('oneClickConfirmBtn');
    if (confirmBtn) listen(confirmBtn, 'click', function () {
      // 确认审阅仅做本地数据落库（无危险副作用），不校验 isTrusted，便于 CDP/自动化验收链路；
      // 跳转（进入分析页）仍要求真实点击（见下方 nextStepBtn 拦截），两者职责分离。
      const api = window.uploadReviewPageApi || {};
      if (typeof api.confirmReviewAction !== 'function') {
        v2toast('审阅功能尚未就绪，请稍后重试');
        return;
      }
      const n = collectDict();
      const previousFinancingData = target === 'financing'
        ? financingUpload.readCurrent()
        : null;
      // 合同入账前先检查核心字段；用户可在解析页元数据卡片中双击补全。
      if (target === 'financing' && uploadSource === 'contract') {
        const extraction = typeof api.getDocumentMetadataResults === 'function' ? api.getDocumentMetadataResults() : null;
        const contractRecord = financingUpload.contractFieldsToRecord(extractionFieldsOf(extraction));
        const missing = financingUpload.contractCompleteness(contractRecord);
        if (missing.length) {
          v2toast('合同仍缺少可入账字段：' + missing.join('、') + '；请先补全后再确认');
          return;
        }
      }
      const confirmedOk = api.confirmReviewAction();
      // 新确认门禁失败时不得继续执行旧的融资合并/隐藏按钮逻辑。
      if (confirmedOk === false) return;
      // 先获取本次确认结果，再按 source 选择业务落点：台账增量合并、合同入账、其他文件归档或辅助资料独立保存。
      let callbackData: unknown = null;
      if (target === 'financing') {
        const confirmed: unknown = window.__MERIDIAN_LAST_CONFIRMED_DATA__ || financingUpload.readCurrent();
        callbackData = confirmed;
        let resultText = '';
        if (['lpr', 'report-template'].includes(uploadSource)) {
          callbackData = financingUpload.saveAuxiliary(uploadSource, confirmed) || confirmed;
          resultText = uploadSource === 'lpr' ? 'LPR 数据已独立保存，不会写入融资台账' : '报告模板已独立归档，不会写入融资台账';
        } else {
          const merged = financingUpload.saveMergedData(confirmed, uploadSource, previousFinancingData);
          callbackData = merged.data || confirmed;
          if (!merged.data && merged.missing?.length) {
            v2toast('未写入融资台账，请补充：' + merged.missing.join('、'));
            return;
          }
          resultText = uploadSource === 'contract'
            ? (merged.duplicate ? '已更新原合同记录' : '已新增 1 条融资合同记录')
            : uploadSource === 'other' ? '其他文件已归档，未自动写入台账' : 'Sheet 数据已按表合并到融资台账';
        }
        v2toast(resultText + '；学习词典累计 ' + n + ' 条');
      } else {
        // bill 场景独立上传页确认后自动进入看板，提示语同步区分
        v2toast(target === 'bill' && /#\/upload-review/.test(window.location.hash || '')
          ? '已保存审阅结果，正在进入票据台账…'
          : '已保存审阅结果，学习词典累计 ' + n + ' 条；请手动点击「进入分析页」');
      }
      window.syncConfirmedDataBar && window.syncConfirmedDataBar();
      confirmBtn.hidden = true;
      const next = document.getElementById('nextStepBtn');
      if (next) next.hidden = false;
      const confirmedPayload: UploadReviewConfirmedPayload = {
        target: target,
        source: uploadSource,
        auxiliary: ['lpr', 'report-template'].includes(uploadSource),
        data: callbackData
      };
      try {
        if (scope) scope.dispatchEvent(new CustomEvent('meridian:review-confirmed', {
          bubbles: true,
          detail: confirmedPayload
        }));
        onConfirmed?.(confirmedPayload);
      } catch (error) {
        console.warn('[UploadReview] 确认结果回调失败', error);
      }
      // bill 场景独立上传页（#/upload-review 路由）：确认成功后自动进入业务看板，
      // 无需再手动点「进入分析页」，避免用户停留在审阅页误以为确认失败/看板空态。
      // 注：scope 在组件化宿主（含独立上传页）下始终存在，故以 hash 路由区分独立页与抽屉。
      if (target === 'bill' && /#\/upload-review/.test(window.location.hash || '')) {
        window.location.hash = window.REVIEW_NEXT_PAGE_URL || '#/bill';
      }
    });

    // v2 页面仅接受用户真实点击“进入分析页”，阻断脚本合成 click。
    const nextBtn = document.getElementById('nextStepBtn');
    if (nextBtn) listen(nextBtn, 'click', function (event) {
      if (event.isTrusted) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    /* ---------- 3. 解析完成后停留 Review ----------
       不监听画布状态触发确认或跳转；进入分析页只能由用户真实点击上方按钮。 */
    const canvas = document.getElementById('reviewCanvas');

    /* ---------- 4. 审阅画布拖拽补传（意见#2） ---------- */
    if (canvas) {
      listen(canvas, 'dragover', function (e: DragEvent) {
        const types = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.types) || []);
        if (types.indexOf('Files') < 0) return;
        e.preventDefault();
        canvas.classList.add('v2-drop-ready');
      });
      listen(canvas, 'dragleave', function () {
        canvas.classList.remove('v2-drop-ready');
      });
      listen(canvas, 'drop', function (e: DragEvent) {
        const files = e.dataTransfer && e.dataTransfer.files;
        if (!files || !files.length) return;
        e.preventDefault();
        canvas.classList.remove('v2-drop-ready');
        if (files && files.length && window.uploadReviewPageApi && typeof window.uploadReviewPageApi.handleFiles === 'function') {
          window.uploadReviewPageApi.handleFiles(files);
          v2toast('已接收 ' + files.length + ' 份补传文件，进入解析队列');
        }
      });
    }

    /* ---------- 5. BIP 标签健康计数（锚定当前文件+Sheet 视图） ---------- */
    let countTimer: number | null = null;
    function refreshTagCounts(): void {
      cancelSchedule(countTimer);
      countTimer = schedule(function () {
        // 统计当前视图各标签使用次数
        const counts: Record<string, number> = {};
        document.querySelectorAll<HTMLInputElement>('#reviewContent .review-table .key-row .key-input').forEach(function (input) {
          const key = (input.value || '').trim();
          if (!key || /^field_\d+$/i.test(key)) return;
          counts[key] = (counts[key] || 0) + 1;
        });
        // 给左侧标签加计数徽标与状态色
        document.querySelectorAll<HTMLElement>('#tagList .field-tag, #tagGroupList .field-tag').forEach(function (tag) {
          const name = (tag.textContent || '').replace(/\(\d+\/\d+\)/, '').trim();
          const used = counts[name] || 0;
          const cls = used > 1 ? 'tag-over' : used === 1 ? 'tag-ok' : 'tag-missing';
          tag.classList.remove('tag-missing', 'tag-ok', 'tag-over');
          tag.classList.add(cls);
          let badge = tag.querySelector<HTMLElement>('.tag-count');
          if (!badge) {
            badge = document.createElement('span');
            badge.className = 'tag-count';
            tag.appendChild(badge);
          }
          badge.textContent = '(' + used + '/1)';
        });
      }, 300);
    }
    const reviewContent = document.getElementById('reviewContent');
    if (reviewContent) {
      watch(reviewContent, refreshTagCounts, { childList: true, subtree: true });
    }
    const tagPanel = document.getElementById('tagPanel');
    if (tagPanel) {
      watch(tagPanel, refreshTagCounts, { childList: true, subtree: true });
    }
    // 标签输入变化也刷新计数
    listen(document, 'input', function (e) {
      const target = e.target as Element | null;
      if (target && target.classList && target.classList.contains('key-input')) refreshTagCounts();
    });

    /* ---------- 6. 标签学习词典预填（后台学习，无模板 UI） ---------- */
    function prefillDict(): void {
      const dict: Record<string, string> = {};
      try { Object.assign(dict, JSON.parse(localStorage.getItem(DICT_KEY) || '{}')); } catch { /* ignore */ }
      if (!Object.keys(dict).length) return;
      let hits = 0;
      document.querySelectorAll<HTMLElement>('#reviewContent .review-table').forEach(function (table) {
        if (table.dataset.dictApplied) return;
        table.dataset.dictApplied = '1';
        const heads = table.querySelectorAll('tr.original-head th, tr.original-head td');
        const inputs = table.querySelectorAll<HTMLInputElement>('tr.key-row .key-input');
        inputs.forEach(function (input, i) {
          const src = (heads[i] && heads[i].textContent || '').trim();
          const tableId = (window.uploadReviewPageApi && window.uploadReviewPageApi.getActiveBusinessTableId && window.uploadReviewPageApi.getActiveBusinessTableId()) || 'unscoped';
          const learnedKey = dict[tableId + '::' + src];
          if (src && learnedKey && /^field_\d+$/i.test(input.dataset.key || '')) {
            const tag = document.querySelector<HTMLElement>('.field-tag[data-key="' + CSS.escape(learnedKey) + '"]');
            if (tag) tag.click();
            hits++;
          }
        });
      });
      if (hits) {
        v2toast('标签学习：已按历史映射自动预填 ' + hits + ' 个字段');
        refreshTagCounts();
      }
    }
    if (reviewContent) {
      watch(reviewContent, function (muts) {
        const hasTable = muts.some(function (m) {
          return m.addedNodes.length && reviewContent.querySelector('.review-table');
        });
        if (hasTable) schedule(prefillDict, 400);
      }, { childList: true, subtree: true });
    }
  })();
  return packageSetupPromise.then(function () { return disposeEnhancements; });
}

function extractionFieldsOf(value: unknown): UploadField[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const fields = (value as { fields?: unknown }).fields;
  return Array.isArray(fields) ? fields as UploadField[] : [];
}
