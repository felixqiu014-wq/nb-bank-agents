// v-gloss 指令：术语标注（scope-rails-spec §1.3 用法 C）。
// 两种模式：
//   1) v-gloss="'贴现'" 单元素模式：元素自身文本即术语，加虚线底 + 气泡；
//   2) v-gloss 容器模式：自动扫描后代文本节点，命中词典术语即标注（规则 ref / 费用标准等任意位置）。
// 生成的 DOM 复用 GlossTooltip.vue 的 .gloss-term/.gloss-bubble 全局类（原则一：气泡只实现一次）。
// 仅使用 system.css token；a11y：aria-describedby 指向 role=tooltip，focus-visible 可触发。

import type { ObjectDirective } from 'vue';
import { TERM_DICT, lookupTerm, type TermEntry } from '../data/term-dict';

/* ---------- 词典匹配词表（term + alias，长度降序 → 最长优先） ---------- */
function getTermList(): string[] {
  const set = new Set<string>();
  Object.values(TERM_DICT).forEach(entry => {
    set.add(entry.term);
    entry.alias?.forEach(alias => set.add(alias));
  });
  return [...set].sort((a, b) => b.length - a.length);
}

interface TextMatch {
  term: string;
  index: number;
}

/** 在文本中找第一个命中（同位置取更长词，避免「银承」抢在「银企直联」前等子串冲突）。 */
function findFirstMatch(text: string, list: string[]): TextMatch | undefined {
  let best: TextMatch | undefined;
  for (const term of list) {
    const index = text.indexOf(term);
    if (index === -1) continue;
    if (!best || index < best.index || (index === best.index && term.length > best.term.length)) {
      best = { term, index };
    }
  }
  return best;
}

/* ---------- DOM 标注 ---------- */
let seq = 0;

function createGlossSpan(text: string, entry: TermEntry): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'gloss-term';
  span.textContent = text;
  span.tabIndex = 0;
  const bubble = document.createElement('span');
  bubble.className = 'gloss-bubble';
  bubble.id = `gloss-tip-${seq += 1}`;
  bubble.setAttribute('role', 'tooltip');
  bubble.textContent = entry.brief;
  span.appendChild(bubble);
  span.setAttribute('aria-describedby', bubble.id);
  return span;
}

function isInsideGloss(node: Node): boolean {
  if (node.nodeType === Node.ELEMENT_NODE) return Boolean((node as Element).closest('.gloss-term'));
  return Boolean(node.parentElement?.closest('.gloss-term'));
}

/** 标注单个文本节点：拆为 before / 术语 span / after（after 递归继续匹配）。 */
function annotateTextNode(node: Text): void {
  const parent = node.parentElement;
  if (!parent || isInsideGloss(node)) return;
  if (parent.closest('script, style, textarea, option')) return;
  const text = node.nodeValue ?? '';
  const match = findFirstMatch(text, getTermList());
  if (!match) return;
  const entry = lookupTerm(match.term);
  if (!entry) return;
  if (match.index > 0) {
    parent.insertBefore(document.createTextNode(text.slice(0, match.index)), node);
  }
  parent.insertBefore(createGlossSpan(match.term, entry), node);
  const rest = text.slice(match.index + match.term.length);
  if (rest) {
    node.nodeValue = rest;
    annotateTextNode(node);
  } else {
    parent.removeChild(node);
  }
}

/** 扫描元素下全部文本节点（先收集后处理，避免遍历中改树）。 */
function scanElement(root: Element): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || isInsideGloss(node)) return NodeFilter.FILTER_REJECT;
      if (parent.closest('script, style, textarea, option')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes: Text[] = [];
  let current: Node | null = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  nodes.forEach(annotateTextNode);
}

/** 单元素模式：元素自身即术语。 */
function annotateElement(el: HTMLElement, term: string): void {
  const entry = lookupTerm(term);
  if (!entry || el.classList.contains('gloss-term')) return;
  el.classList.add('gloss-term');
  el.tabIndex = 0;
  const bubble = document.createElement('span');
  bubble.className = 'gloss-bubble';
  bubble.id = `gloss-tip-${seq += 1}`;
  bubble.setAttribute('role', 'tooltip');
  bubble.textContent = entry.brief;
  el.appendChild(bubble);
  el.setAttribute('aria-describedby', bubble.id);
}

function clearElementAnnotation(el: HTMLElement): void {
  el.classList.remove('gloss-term');
  el.removeAttribute('aria-describedby');
  const bubble = el.querySelector(':scope > .gloss-bubble');
  bubble?.remove();
}

/* ---------- 容器模式：MutationObserver 增量标注 ---------- */
const observers = new WeakMap<Element, MutationObserver>();
const pendingNodes: Node[] = [];
let scheduled = false;

function flushPending(): void {
  scheduled = false;
  const batch = pendingNodes.splice(0);
  batch.forEach(node => {
    if (node.nodeType === Node.TEXT_NODE) annotateTextNode(node as Text);
    else if (node.nodeType === Node.ELEMENT_NODE && !isInsideGloss(node)) scanElement(node as Element);
  });
}

function startObserving(el: Element): void {
  const observer = new MutationObserver(records => {
    records.forEach(record => {
      record.addedNodes.forEach(node => {
        // 跳过自身标注产生的节点（.gloss-term 及其气泡）
        if (isInsideGloss(node)) return;
        pendingNodes.push(node);
      });
    });
    if (!scheduled) {
      scheduled = true;
      // rAF 批量：高频文本替换（如 AI 意见打字机）场景避免逐次同步扫描；无 rAF 环境退化为 setTimeout
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flushPending);
      else window.setTimeout(flushPending, 16);
    }
  });
  observer.observe(el, { childList: true, subtree: true });
  observers.set(el, observer);
}

function stopObserving(el: Element): void {
  observers.get(el)?.disconnect();
  observers.delete(el);
}

/* ---------- 指令定义 ---------- */
export const gloss: ObjectDirective<HTMLElement, string | undefined> = {
  mounted(el, binding) {
    if (typeof binding.value === 'string' && binding.value) {
      annotateElement(el, binding.value);
    } else {
      scanElement(el);
      startObserving(el);
    }
  },
  updated(el, binding) {
    const single = typeof binding.value === 'string' && Boolean(binding.value);
    const wasSingle = el.classList.contains('gloss-term');
    if (single) {
      stopObserving(el);
      clearElementAnnotation(el);
      annotateElement(el, binding.value as string);
    } else if (wasSingle) {
      clearElementAnnotation(el);
      scanElement(el);
      startObserving(el);
    }
    // 容器 → 容器：增量标注由 observer 承担，不重复全量扫描
  },
  unmounted(el) {
    stopObserving(el);
  }
};
