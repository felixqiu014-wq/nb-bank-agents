import { describe, expect, it } from 'vitest';
import type { DirectiveBinding } from 'vue';
import { gloss } from './gloss';
import { REIMBURSE_TERMS, registerTerms } from '../data/term-dict';

function bind(value: string | undefined): DirectiveBinding<string | undefined> {
  return { value } as unknown as DirectiveBinding<string | undefined>;
}

/** 测试只关心指令生命周期钩子签名，弱化 vnode 参数。 */
interface GlossLike {
  mounted?: (el: HTMLElement, binding: DirectiveBinding<string | undefined>) => void;
  unmounted?: (el: HTMLElement) => void;
}
const dir = gloss as unknown as GlossLike;

/** 标注 span 的术语文本 = 第一个文本节点（不含气泡 brief）。 */
function termText(el: Element): string {
  const first = el.childNodes[0];
  return first && first.nodeType === Node.TEXT_NODE ? (first as Text).nodeValue ?? '' : el.textContent ?? '';
}

const termList = (host: HTMLElement): string[] =>
  [...host.querySelectorAll('.gloss-term')].map(el => termText(el));

describe('v-gloss 指令（规格 §1.3 用法 C）', () => {
  it('单元素模式：v-gloss="\'贴现\'" 为元素加虚线底与气泡', () => {
    const el = document.createElement('span');
    el.textContent = '贴现';
    dir.mounted?.(el, bind('贴现'));

    expect(el.classList.contains('gloss-term')).toBe(true);
    const bubble = el.querySelector('[role="tooltip"]');
    expect(bubble).not.toBeNull();
    expect(el.getAttribute('aria-describedby')).toBe(bubble?.id);
    expect(bubble?.textContent).toContain('票据');
  });

  it('单元素模式：词典缺失词不标注', () => {
    const el = document.createElement('span');
    el.textContent = '完全不存在的词';
    dir.mounted?.(el, bind('完全不存在的词'));
    expect(el.classList.contains('gloss-term')).toBe(false);
  });

  it('容器模式：自动扫描文本节点并标注词典术语', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p>拆票与三单一致性属于复核重点</p><span>无术语内容</span>';
    dir.mounted?.(host, bind(undefined));

    const terms = termList(host);
    expect(terms).toEqual(expect.arrayContaining(['拆票', '三单一致性']));
  });

  it('容器模式：最长匹配优先（整词「银企直联」而非其子串）', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p>银企直联接口已就绪</p>';
    dir.mounted?.(host, bind(undefined));

    expect(termList(host)).toEqual(['银企直联']);
  });

  it('容器模式：气泡内部不再嵌套标注', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p>贴现 与 头寸</p>';
    dir.mounted?.(host, bind(undefined));

    expect(host.querySelectorAll('.gloss-term').length).toBe(2);
    expect(host.querySelector('.gloss-bubble .gloss-term')).toBeNull();
  });

  it('reimburse 补充词（registerTerms）注册后自动命中', () => {
    registerTerms(REIMBURSE_TERMS);
    const host = document.createElement('div');
    host.innerHTML = '<p>业务招待费人均 300 元以内</p>';
    dir.mounted?.(host, bind(undefined));

    expect(termList(host)).toContain('业务招待费');
  });

  it('unmounted 后断开观察：新增文本不再标注', async () => {
    const host = document.createElement('div');
    host.innerHTML = '<p>初始文本</p>';
    dir.mounted?.(host, bind(undefined));
    dir.unmounted?.(host);

    const p = host.querySelector('p') as HTMLParagraphElement;
    p.textContent = '新增 贴现 内容';
    await new Promise(resolve => window.setTimeout(resolve, 24));
    expect(p.querySelector('.gloss-term')).toBeNull();
  });
});

describe('验收场景：付款审核页 规则引擎 / 费用标准术语（RB-23）', () => {
  // 对齐付款审核规则引擎与 EXPENSE_STANDARDS 实际文案
  const SIDE_PANEL_HTML = `
    <div class="side-list">
      <div><span>发票真伪查验<br /><small>税务底账比对</small></span></div>
      <div><span>连号 / 拆票检测<br /><small>同销售方同日连号识别</small></span></div>
      <div><span>三单一致性<br /><small>发票 × 支付 × 报销单</small></span></div>
      <div><span>费用标准比对<br /><small>差旅 / 招待 / 会议限额</small></span></div>
      <div><span>重复报销检测<br /><small>历史发票号码库</small></span></div>
      <div><span>预算余额校验<br /><small>部门费用预算</small></span></div>
    </div>
    <div class="side-list">
      <div><span>业务招待费</span></div>
      <div><span>会议费（单笔审批限额）</span></div>
      <div><span>差旅住宿（一类城市）</span></div>
      <div><span>咨询服务费（合同备案）</span></div>
      <div><span>办公用品（集采目录限价）</span></div>
      <div><span>市内交通费（按次列支）</span></div>
    </div>
  `;

  it('规则引擎六条中的术语全部可弹出解释', () => {
    registerTerms(REIMBURSE_TERMS);
    const host = document.createElement('div');
    host.innerHTML = SIDE_PANEL_HTML;
    dir.mounted?.(host, bind(undefined));

    const terms = termList(host);
    expect(terms).toEqual(expect.arrayContaining(['连号', '拆票', '三单一致性', '费用标准', '重复报销']));
    // 每条标注都带气泡（hover 可弹出解释）
    const bubbles = host.querySelectorAll('.gloss-term [role="tooltip"]');
    expect(bubbles.length).toBe(terms.length);
  });

  it('费用标准六项中的术语全部可弹出解释', () => {
    const host = document.createElement('div');
    host.innerHTML = SIDE_PANEL_HTML;
    dir.mounted?.(host, bind(undefined));

    const terms = termList(host);
    expect(terms).toEqual(expect.arrayContaining(['业务招待费', '会议费', '差旅住宿', '咨询服务费', '办公用品', '市内交通费']));
  });

  it('规则 ref（如连号检测规则 R-02 / 三单一致性规则 R-03）命中词典词', () => {
    const host = document.createElement('div');
    host.innerHTML = '<div>连号检测规则 R-02</div><div>三单一致性规则 R-03</div><div>《业务招待费管理办法》第七条</div>';
    dir.mounted?.(host, bind(undefined));

    const terms = termList(host);
    expect(terms).toEqual(expect.arrayContaining(['连号', '三单一致性', '业务招待费']));
  });
});
