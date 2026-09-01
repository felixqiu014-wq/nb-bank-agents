// 上传审阅 DirectoryBar 接入桥（upload-review-directory-bridge）单元测试
// 覆盖：文件归一化 / 字段分组构建 / 完成度计数 / 滚动进度 / 章节关键帧 / 暂存恢复协议（R1-R4）
import { describe, expect, it } from 'vitest';
import {
  ABNORMAL_GROUP_KEY,
  NOSLOT_PACKAGE_ID,
  buildDirectoryCounts,
  buildDirectoryFiles,
  buildDirectoryGroups,
  buildDirectoryKeyframes,
  buildDirectoryPackages,
  buildReviewContext,
  buildReviewPackages,
  clampPackageFileIndex,
  clearStashKeys,
  computeReviewProgress,
  defaultReviewFeatures,
  emptyReviewPackage,
  findActiveKeyframeId,
  normalizeReviewMode,
  packageFileAt,
  packageIdOfFile,
  packageIndexForFile,
  packageStartIndex,
  scanStashKeys,
  selectPackageFiles,
  stepPackageFileIndex
} from './upload-review-directory-bridge';

describe('buildDirectoryPackages（reviewFiles → 卡片包，按 slotId 分组）', () => {
  it('同 slot 文件归一个包，label 取 slotLabel', () => {
    const packages = buildDirectoryPackages([
      { fileName: '01-应收票据台账.xlsx', slotId: 'bill-ledger', slotLabel: '历史票据台账' },
      { fileName: 'bill-001.jpg', slotId: 'bill-ledger', slotLabel: '历史票据台账' },
      { fileName: 'bill-002.jpg', slotId: 'bill-ledger', slotLabel: '历史票据台账' },
      { fileName: 'bill-003.jpg', slotId: 'bill-ledger', slotLabel: '历史票据台账' }
    ]);
    expect(packages).toEqual([{ key: 'bill-ledger', label: '历史票据台账', fileCount: 4 }]);
  });

  it('多 slot 分组保序；无 slot 文件统一归「其他文件」', () => {
    const packages = buildDirectoryPackages([
      { fileName: 'a.xlsx', slotId: 's1', slotLabel: '包一' },
      { fileName: 'b.jpg', slotId: 's2', slotLabel: '包二' },
      { fileName: 'c.pdf', slotId: 's2', slotLabel: '包二' },
      { fileName: 'd.pdf' }
    ]);
    expect(packages).toEqual([
      { key: 's1', label: '包一', fileCount: 1 },
      { key: 's2', label: '包二', fileCount: 2 },
      { key: '__noslot__', label: '其他文件', fileCount: 1 }
    ]);
  });

  it('缺 slotLabel 时回退「卡片包 n」；空/非数组返回空', () => {
    expect(buildDirectoryPackages([{ fileName: 'a.pdf', slotId: 'x' }]))
      .toEqual([{ key: 'x', label: '卡片包 1', fileCount: 1 }]);
    expect(buildDirectoryPackages([])).toEqual([]);
    expect(buildDirectoryPackages(undefined)).toEqual([]);
    expect(buildDirectoryPackages('nope' as never)).toEqual([]);
  });
});

describe('packageIndexForFile / packageStartIndex（包 ↔ 文件 index 映射）', () => {
  const packages = [
    { key: 's1', label: '包一', fileCount: 2 },
    { key: 's2', label: '包二', fileCount: 3 }
  ];

  it('按文件累计定位所属包，越界收敛首/末包', () => {
    expect(packageIndexForFile(packages, 0)).toBe(0);
    expect(packageIndexForFile(packages, 1)).toBe(0);
    expect(packageIndexForFile(packages, 2)).toBe(1);
    expect(packageIndexForFile(packages, 4)).toBe(1);
    expect(packageIndexForFile(packages, 99)).toBe(1);
    expect(packageIndexForFile(packages, -3)).toBe(0);
    expect(packageIndexForFile([], 0)).toBe(0);
  });

  it('第 n 包起始文件下标（包切换定位首个文件）', () => {
    expect(packageStartIndex(packages, 0)).toBe(0);
    expect(packageStartIndex(packages, 1)).toBe(2);
    expect(packageStartIndex(packages, 2)).toBe(5);
    expect(packageStartIndex(packages, -1)).toBe(0);
    expect(packageStartIndex(undefined, 1)).toBe(0);
  });
});

describe('buildDirectoryFiles（reviewFiles → DirectoryFile[]）', () => {
  it('正常文件列表映射 key/name', () => {
    const files = buildDirectoryFiles([{ fileName: '融资合同.pdf' }, { fileName: '还款计划.xlsx' }]);
    expect(files).toEqual([
      { key: '融资合同.pdf', name: '融资合同.pdf' },
      { key: '还款计划.xlsx', name: '还款计划.xlsx' }
    ]);
  });

  it('空/缺失文件名回退序号，非数组返回空', () => {
    expect(buildDirectoryFiles([{ fileName: '' }, null, { name: 'x.pdf' }])).toEqual([
      { key: 'file-1', name: '文件 1' },
      { key: 'file-2', name: '文件 2' },
      { key: 'x.pdf', name: 'x.pdf' }
    ]);
    expect(buildDirectoryFiles(undefined)).toEqual([]);
    expect(buildDirectoryFiles('nope' as never)).toEqual([]);
  });
});

describe('buildDirectoryGroups（字段分组 + 异常聚合）', () => {
  const fields = [
    { fieldId: 'f1', key: 'k1', label: 'a', status: 'auto' },
    { fieldId: 'f2', key: 'k2', label: 'b', status: 'needs_review' },
    { fieldId: 'f3', key: 'k3', label: 'c', status: 'needs_review' }
  ];

  it('按 registry 表级分组编号，异常字段数追加「异常聚合(N)」组并标红点优先展开', () => {
    const groups = buildDirectoryGroups('bill', 'billLedger', fields as never);
    // bill 有 billLedger 表定义：tagGroupsForTable 返回「表 label + 通用字段」分组（规格 R2 的合同要素/金额条款为示例形态）
    expect(groups.length).toBe(3);
    expect(groups[0]).toMatchObject({ label: '应收票据台账', no: 1, tone: 'normal' });
    expect(groups[1]).toMatchObject({ label: '通用字段', no: 2 });
    expect(groups[2]).toMatchObject({
      key: ABNORMAL_GROUP_KEY,
      label: '异常聚合',
      no: 3,
      count: 2,
      tone: 'risk',
      priorityExpand: true
    });
  });

  it('无异常字段时不附加异常聚合组', () => {
    const groups = buildDirectoryGroups('bill', 'billLedger', [
      { fieldId: 'f1', key: 'k1', label: 'a', status: 'auto' }
    ] as never);
    expect(groups.some(group => group.key === ABNORMAL_GROUP_KEY)).toBe(false);
  });
});

describe('buildDirectoryCounts（完成度徽章 ✓ x/y + 待确认）', () => {
  it('优先取 filledFieldCount/invalidFieldCount，缺失时按字段回退', () => {
    expect(buildDirectoryCounts({ filledFieldCount: 3, invalidFieldCount: 2, fields: [] }))
      .toEqual({ doneCount: 3, totalCount: 0, pendingCount: 2 });

    const fields = [
      { fieldId: 'f1', key: 'k1', label: 'a', status: 'auto', normalizedValue: '100' },
      { fieldId: 'f2', key: 'k2', label: 'b', status: 'needs_review', normalizedValue: '' },
      { fieldId: 'f3', key: 'k3', label: 'c', status: 'auto', normalizedValue: '2026-01-01' }
    ];
    expect(buildDirectoryCounts({ fields: fields as never }))
      .toEqual({ doneCount: 2, totalCount: 3, pendingCount: 1 });
  });
});

describe('computeReviewProgress（滚动进度 0..1）', () => {
  it('常规滚动归一化', () => {
    expect(computeReviewProgress(500, 2000, 1000)).toBe(0.5);
  });
  it('无溢出/越界收敛', () => {
    expect(computeReviewProgress(0, 1000, 1000)).toBe(0);
    expect(computeReviewProgress(9999, 2000, 1000)).toBe(1);
    expect(computeReviewProgress(NaN, 1000, 500)).toBe(0);
  });
});

describe('buildDirectoryKeyframes / findActiveKeyframeId（章节关键帧）', () => {
  it('按 .document-section offsetTop 归一化 + 标题提取', () => {
    const content = document.createElement('div');
    Object.defineProperty(content, 'scrollHeight', { value: 1000 });
    const s1 = document.createElement('section');
    s1.className = 'document-section';
    s1.dataset.sectionId = 's1';
    const title = document.createElement('h2');
    title.className = 'document-section-title';
    title.textContent = '借款主体';
    s1.appendChild(title);
    Object.defineProperty(s1, 'offsetTop', { value: 100 });
    const s2 = document.createElement('section');
    s2.className = 'document-section';
    s2.dataset.sectionId = 's2';
    Object.defineProperty(s2, 'offsetTop', { value: 450 });
    content.append(s1, s2);

    const keyframes = buildDirectoryKeyframes([s1, s2], content);
    expect(keyframes).toHaveLength(2);
    expect(keyframes[0]).toMatchObject({ id: 's1', label: '借款主体' });
    expect(keyframes[0].at).toBeCloseTo(0.1);
    expect(keyframes[1].at).toBeCloseTo(0.45);
    // 无 sectionId 的 section 被过滤
    const bare = document.createElement('section');
    bare.className = 'document-section';
    expect(buildDirectoryKeyframes([bare], content)).toEqual([]);
    expect(buildDirectoryKeyframes([], null)).toEqual([]);
  });

  it('命中视口内第一个 section 作为 active', () => {
    const s1 = document.createElement('section');
    s1.dataset.sectionId = 's1';
    const s2 = document.createElement('section');
    s2.dataset.sectionId = 's2';
    viStubRect(s1, 120);
    viStubRect(s2, 600);
    expect(findActiveKeyframeId([s1, s2], 100)).toBe('s1');
    expect(findActiveKeyframeId([s1, s2], 200)).toBe('s2');
    expect(findActiveKeyframeId([], 0)).toBe('');
  });
});

function viStubRect(el: HTMLElement, top: number): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ top, bottom: top + 40, left: 0, right: 100, height: 40, width: 100 })
  });
}

function createStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key(index: number) { return [...map.keys()][index] ?? null; },
    getItem(key: string) { return map.get(key) ?? null; },
    setItem(key: string, value: string) { map.set(key, value); },
    removeItem(key: string) { map.delete(key); },
    clear() { map.clear(); }
  } as Storage;
}

describe('scanStashKeys / clearStashKeys（暂存恢复协议 R4）', () => {
  it('扫描到任一既有前缀族 key 即返回 true（key 沿用既有前缀，不新增散落 key）', () => {
    const storage = createStorage();
    expect(scanStashKeys('financing', storage)).toBe(false);
    storage.setItem('bon_mapping_draft_v2_financing::unscoped::a.csv::', '{"mappings":[]}');
    expect(scanStashKeys('financing', storage)).toBe(true);
    // 折叠态/侧栏展开态键（非审阅进度）不计入
    storage.clear();
    storage.setItem('bon_document_remarks_collapsed_v1_financing', 'true');
    expect(scanStashKeys('financing', storage)).toBe(false);
  });

  it('clearStashKeys 仅清除本 target 前缀族，返回清除数量', () => {
    const storage = createStorage();
    storage.setItem('bon_mapping_draft_v2_financing::unscoped::a.csv::', '{}');
    storage.setItem('bon_document_metadata_extractions_v1_financing', '{}');
    storage.setItem('bon_document_selection_remarks_v1_financing', '[]');
    storage.setItem('bon_mapping_draft_v2_forecast::unscoped::b.csv::', '{}'); // 其他 target 保留
    expect(clearStashKeys('financing', storage)).toBe(3);
    expect(storage.getItem('bon_mapping_draft_v2_forecast::unscoped::b.csv::')).not.toBeNull();
    expect(scanStashKeys('financing', storage)).toBe(false);
  });
});

// ============ R0/R2：ReviewPackage 数据边界契约（包键独立于 slotId / 包内导航 / 空包 / 自由上传） ============

describe('packageIdOfFile（文件包归属键）', () => {
  it('显式 packageId 优先；无 packageId 时 target+scene 组合；slotId 不构成包边界', () => {
    expect(packageIdOfFile({ fileName: 'a.pdf', packageId: 'pkg-1' })).toBe('pkg-1');
    expect(packageIdOfFile({ fileName: 'b.pdf', target: 'audit', scene: 'open' })).toBe('audit:open');
    // slotId 只是包内分组：仅 slotId 无包归属 → NOSLOT（不拆包）。
    expect(packageIdOfFile({ fileName: 'c.pdf', slotId: 'form' })).toBe(NOSLOT_PACKAGE_ID);
    expect(packageIdOfFile({ fileName: 'd.pdf', packageId: '  ' })).toBe(NOSLOT_PACKAGE_ID);
    expect(packageIdOfFile(null)).toBe(NOSLOT_PACKAGE_ID);
    expect(packageIdOfFile('nope')).toBe(NOSLOT_PACKAGE_ID);
  });
});

describe('selectPackageFiles（按当前资料包筛选文件，包键=packageId/target+scene）', () => {
  const files = [
    { fileName: 'a.pdf', packageId: 'pkg-1', slotId: 's1', slotLabel: '申请表' },
    { fileName: 'b.jpg', packageId: 'pkg-1', slotId: 's2', slotLabel: '批复' },
    { fileName: 'c.xlsx', packageId: 'pkg-2', slotId: 's1', slotLabel: '另一包申请表' },
    { fileName: 'd.pdf' }
  ];

  it('按包键筛选出目标包内全部文件（跨 slot），包外文件不可见', () => {
    const selected = selectPackageFiles(files, 'pkg-1');
    expect(selected.map(file => file.fileName)).toEqual(['a.pdf', 'b.jpg']);
    // 包内文件保留 slotId（slot 是包内分组，不是包边界）。
    expect(selected.map(file => file.slotId)).toEqual(['s1', 's2']);
  });

  it('未指定包 id / NOSLOT：自由上传全部无包归属文件（已归包的文件排除）', () => {
    const free = selectPackageFiles(files);
    expect(free.map(file => file.fileName)).toEqual(['d.pdf']);
    const explicit = selectPackageFiles(files, NOSLOT_PACKAGE_ID);
    expect(explicit.map(file => file.fileName)).toEqual(['d.pdf']);
  });

  it('归一化 fileId/fileName，缺失 fileName 的文件不入包；空/非数组返回空', () => {
    const selected = selectPackageFiles([
      { fileName: 'a.pdf' },
      { name: 'b.pdf' },
      { fileName: '  ' },
      null,
      'nope'
    ]);
    expect(selected.map(file => file.fileName)).toEqual(['a.pdf', 'b.pdf']);
    expect(selected[0].fileId).toBe('a.pdf');
    expect(selectPackageFiles([])).toEqual([]);
    expect(selectPackageFiles(undefined)).toEqual([]);
    expect(selectPackageFiles('nope' as never)).toEqual([]);
  });
});

describe('buildReviewPackages（全局文件 → ReviewPackage 列表，包键独立于 slotId）', () => {
  it('同一包键的多 slot 文件归一个包（不拆包）；label 取 packageLabel；fileCount/index 派生', () => {
    const packages = buildReviewPackages([
      { fileName: '申请表.docx', packageId: 'audit:open', packageLabel: '开户申请', slotId: 'form', slotLabel: '申请表' },
      { fileName: '批复.pdf', packageId: 'audit:open', packageLabel: '开户申请', slotId: 'approval', slotLabel: '批复' },
      { fileName: '补充材料.pdf', packageId: 'audit:open', packageLabel: '开户申请', slotId: 'supplement', slotLabel: '补充材料' },
      { fileName: 'd.pdf' }
    ]);
    expect(packages).toEqual([
      {
        packageId: 'audit:open',
        label: '开户申请',
        files: [
          expect.objectContaining({ fileName: '申请表.docx', slotId: 'form' }),
          expect.objectContaining({ fileName: '批复.pdf', slotId: 'approval' }),
          expect.objectContaining({ fileName: '补充材料.pdf', slotId: 'supplement' })
        ],
        fileCount: 3,
        index: 0
      },
      {
        packageId: NOSLOT_PACKAGE_ID,
        label: '其他文件',
        files: [expect.objectContaining({ fileName: 'd.pdf' })],
        fileCount: 1,
        index: 1
      }
    ]);
  });

  it('target+scene 组合键也归包；缺 packageLabel 回退「资料包 n」；空/非数组返回空', () => {
    const packages = buildReviewPackages([
      { fileName: 'a.pdf', target: 'audit', scene: 'open' },
      { fileName: 'b.pdf', target: 'audit', scene: 'open' },
      { fileName: 'x.pdf' }
    ]);
    expect(packages.map(pkg => pkg.packageId)).toEqual(['audit:open', NOSLOT_PACKAGE_ID]);
    expect(packages[0].label).toBe('资料包 1');
    expect(packages[0].fileCount).toBe(2);
    expect(buildReviewPackages([])).toEqual([]);
    expect(buildReviewPackages(undefined)).toEqual([]);
    expect(buildReviewPackages('nope' as never)).toEqual([]);
  });
});

describe('emptyReviewPackage（空包兜底）', () => {
  it('默认 NOSLOT 包，files 为空；自定义 label 生效', () => {
    expect(emptyReviewPackage()).toEqual({
      packageId: NOSLOT_PACKAGE_ID,
      label: '其他文件',
      files: [],
      fileCount: 0,
      index: 0
    });
    expect(emptyReviewPackage('合同包').label).toBe('合同包');
  });
});

describe('clampPackageFileIndex / stepPackageFileIndex / packageFileAt（包内文件导航）', () => {
  const pkg = buildReviewPackages([
    { fileName: 'a.pdf', slotId: 's1' },
    { fileName: 'b.pdf', slotId: 's1' },
    { fileName: 'c.pdf', slotId: 's1' }
  ])[0];

  it('clamp 收敛到首/末文件；空包返回 -1', () => {
    expect(clampPackageFileIndex(pkg, 0)).toBe(0);
    expect(clampPackageFileIndex(pkg, 2)).toBe(2);
    expect(clampPackageFileIndex(pkg, 99)).toBe(2);
    expect(clampPackageFileIndex(pkg, -3)).toBe(0);
    expect(clampPackageFileIndex(pkg, NaN)).toBe(0);
    expect(clampPackageFileIndex(emptyReviewPackage(), 0)).toBe(-1);
    expect(clampPackageFileIndex(undefined, 0)).toBe(-1);
  });

  it('step 包内导航，到达包边界不越界；空包返回 -1', () => {
    expect(stepPackageFileIndex(pkg, 1, 1)).toBe(2);
    expect(stepPackageFileIndex(pkg, 2, 1)).toBe(2);
    expect(stepPackageFileIndex(pkg, 0, -1)).toBe(0);
    expect(stepPackageFileIndex(pkg, 1, -2)).toBe(0);
    expect(stepPackageFileIndex(emptyReviewPackage(), 0, 1)).toBe(-1);
  });

  it('packageFileAt 取当前文件；空包/越界返回 undefined', () => {
    expect(packageFileAt(pkg, 1)?.fileName).toBe('b.pdf');
    expect(packageFileAt(pkg, 99)?.fileName).toBe('c.pdf');
    expect(packageFileAt(emptyReviewPackage(), 0)).toBeUndefined();
    expect(packageFileAt(pkg, -5)?.fileName).toBe('a.pdf'); // 负数收敛到首文件（与 clamp 语义一致）
  });
});

describe('normalizeReviewMode / defaultReviewFeatures（mode + features 能力参数化）', () => {
  it('normalizeReviewMode：合法模式原样；inline 视为 embedded；未知回退 page', () => {
    expect(normalizeReviewMode('page')).toBe('page');
    expect(normalizeReviewMode('drawer')).toBe('drawer');
    expect(normalizeReviewMode('embedded')).toBe('embedded');
    expect(normalizeReviewMode('readonly')).toBe('readonly');
    expect(normalizeReviewMode('inline')).toBe('embedded');
    expect(normalizeReviewMode(undefined)).toBe('page');
    expect(normalizeReviewMode('')).toBe('page');
    expect(normalizeReviewMode('bogus')).toBe('page');
  });

  it('page：自渲染顶栏 + 场景包导航 + 全能力开启', () => {
    const features = defaultReviewFeatures('page');
    expect(features.showPackageNav).toBe(true);
    expect(features.showFileNav).toBe(true);
    expect(features.showAddFile).toBe(true);
    expect(features.showUndo).toBe(true);
    expect(features.showConfirm).toBe(true);
    expect(features.contentEditable).toBe(true);
  });

  it('drawer：顶栏归抽屉外壳，文件导航/添加/确认保留', () => {
    const features = defaultReviewFeatures('drawer');
    expect(features.showPackageNav).toBe(false);
    expect(features.showFileNav).toBe(true);
    expect(features.showAddFile).toBe(true);
    expect(features.showConfirm).toBe(true);
    expect(features.editableMetadata).toBe(true);
  });

  it('embedded：添加/撤回/确认由场景负责，内容可编辑', () => {
    const features = defaultReviewFeatures('embedded');
    expect(features.showAddFile).toBe(false);
    expect(features.showUndo).toBe(false);
    expect(features.showConfirm).toBe(false);
    expect(features.showPackageNav).toBe(false);
    expect(features.contentEditable).toBe(true);
  });

  it('readonly：只读证据查看，不触发上传 API / confirmed 回流', () => {
    const features = defaultReviewFeatures('readonly');
    expect(features.showFileNav).toBe(true);
    expect(features.showAddFile).toBe(false);
    expect(features.showUndo).toBe(false);
    expect(features.showConfirm).toBe(false);
    expect(features.editableMetadata).toBe(false);
    expect(features.contentEditable).toBe(false);
  });
});

describe('buildReviewContext（场景 + 当前包 + 能力配置）', () => {
  const pkg = emptyReviewPackage();

  it('缺省 mode=page、target 回退 unknown，features 取 mode 预设', () => {
    const context = buildReviewContext({ package: pkg });
    expect(context.mode).toBe('page');
    expect(context.target).toBe('unknown');
    expect(context.scene).toBe('');
    expect(context.package).toBe(pkg);
    expect(context.features.showPackageNav).toBe(true);
    expect(context.features.showConfirm).toBe(true);
  });

  it('features 局部覆盖合并（embedded + 手动开启文件导航）', () => {
    const context = buildReviewContext({
      target: 'bill',
      scene: 'audit',
      mode: 'embedded',
      package: pkg,
      features: { showFileNav: true }
    });
    expect(context.target).toBe('bill');
    expect(context.scene).toBe('audit');
    expect(context.mode).toBe('embedded');
    expect(context.features.showFileNav).toBe(true);
    expect(context.features.showAddFile).toBe(false); // 预设仍生效
  });
});
