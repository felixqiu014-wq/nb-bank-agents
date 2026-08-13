export type TourPlacement = 'top' | 'right' | 'bottom' | 'left';

export interface TourStep {
  target: string;
  title: string;
  text: string;
  placement?: TourPlacement;
}

export interface TourOptions {
  key: string;
  steps: TourStep[];
  delay?: number;
  autoStart?: boolean;
}

export interface TourController {
  start(manual?: boolean): void;
  close(remember?: boolean): void;
  setSteps(steps: TourStep[]): void;
  destroy(): void;
}

/** 可销毁的新手引导控制器，不注册 window 全局入口。 */
export function mountTour(options: TourOptions): TourController {
  const storeKey = `meridian.tour.${options.key}`;
  let steps = [...options.steps];
  let card: HTMLDivElement | null = null;
  let index = 0;
  let active = false;
  let destroyed = false;
  let autoStartTimer: number | undefined;
  let rafId: number | undefined;
  let repositionTimer: number | undefined;

  function visibleSteps(): TourStep[] {
    return steps.filter(step => {
      const element = document.querySelector<HTMLElement>(step.target);
      if (!element) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 2 && rect.height > 2;
    });
  }

  function afterStableLayout(callback: () => void): void {
    const run = (): void => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!destroyed) callback();
      }));
    };
    document.fonts?.ready.then(run).catch(run);
  }

  function place(step: TourStep): boolean {
    const element = document.querySelector<HTMLElement>(step.target);
    if (!element || !card) return false;
    forceInstantScroll(element);
    const target = element.getBoundingClientRect();
    const padding = 10;
    const gap = 14;

    const cardWidth = card.offsetWidth;
    const cardHeight = card.offsetHeight;
    let top = target.bottom + padding + gap;
    let left = target.left + target.width / 2 - cardWidth / 2;
    if (step.placement === 'top') {
      top = target.top - padding - gap - cardHeight;
    } else if (step.placement === 'left') {
      top = target.top + target.height / 2 - cardHeight / 2;
      left = target.left - padding - gap - cardWidth;
    } else if (step.placement === 'right') {
      top = target.top + target.height / 2 - cardHeight / 2;
      left = target.right + padding + gap;
    }

    if (top < 12) top = target.bottom + padding + gap;
    if (top + cardHeight > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - cardHeight - 12);
    }
    left = Math.max(12, Math.min(left, window.innerWidth - cardWidth - 12));
    card.style.top = `${top}px`;
    card.style.left = `${left}px`;
    return true;
  }

  function render(): void {
    if (!card) return;
    const currentSteps = visibleSteps();
    if (!currentSteps.length) {
      close(false);
      return;
    }
    index = Math.min(index, currentSteps.length - 1);
    const step = currentSteps[index];
    card.replaceChildren(buildCardContent(step, currentSteps.length));
    card.style.opacity = '0';
    afterStableLayout(() => {
      if (!place(step) || !card) return;
      card.style.opacity = '1';
      if (repositionTimer) window.clearTimeout(repositionTimer);
      repositionTimer = window.setTimeout(() => {
        if (active) place(visibleSteps()[index]);
      }, 160);
    });
  }

  function buildCardContent(step: TourStep, total: number): DocumentFragment {
    const fragment = document.createDocumentFragment();
    const stepBar = document.createElement('div');
    stepBar.className = 't-step';
    const progress = document.createElement('span');
    progress.textContent = `引导 · ${index + 1} / ${total}`;
    const skip = button('跳过', 't-skip');
    skip.addEventListener('click', () => close(true), { once: true });
    stepBar.append(progress, skip);

    const title = document.createElement('h3');
    title.textContent = step.title;
    const description = document.createElement('p');
    description.textContent = step.text;

    const nav = document.createElement('div');
    nav.className = 't-nav';
    const dots = document.createElement('div');
    dots.className = 't-dots';
    Array.from({ length: total }, (_, dotIndex) => {
      const dot = document.createElement('i');
      if (dotIndex === index) dot.className = 'on';
      dots.appendChild(dot);
    });
    const actions = document.createElement('div');
    actions.className = 't-actions';
    if (index > 0) {
      const previous = button('上一步', 't-btn');
      previous.addEventListener('click', () => {
        index -= 1;
        render();
      }, { once: true });
      actions.appendChild(previous);
    }
    const next = button(index === total - 1 ? '完成' : '下一步', 't-btn primary');
    next.addEventListener('click', () => {
      if (index >= total - 1) close(true);
      else {
        index += 1;
        render();
      }
    }, { once: true });
    actions.appendChild(next);
    nav.append(dots, actions);
    fragment.append(stepBar, title, description, nav);
    return fragment;
  }

  function start(manual = false): void {
    if (destroyed || active || !visibleSteps().length) return;
    if (manual) cancelAutoStart();
    active = true;
    index = 0;
    card = document.createElement('div');
    card.className = 'tour-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', '新手引导');
    document.body.append(card);
    render();
  }

  function close(remember = false): void {
    cancelAutoStart();
    active = false;
    card?.remove();
    card = null;
    if (remember) {
      try {
        localStorage.setItem(storeKey, 'done');
      } catch { /* 隐私模式下忽略 */ }
    }
  }

  function setSteps(nextSteps: TourStep[]): void {
    steps = [...nextSteps];
    if (active) {
      index = 0;
      render();
    }
  }

  function scheduleReposition(): void {
    if (!active || rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = undefined;
      const step = visibleSteps()[index];
      if (step) place(step);
    });
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (!active) return;
    if (event.key === 'Escape') close(true);
    if (event.key === 'ArrowRight') card?.querySelector<HTMLButtonElement>('.t-btn.primary')?.click();
    if (event.key === 'ArrowLeft') card?.querySelector<HTMLButtonElement>('.t-btn:not(.primary)')?.click();
  }

  function cancelAutoStart(): void {
    if (autoStartTimer) window.clearTimeout(autoStartTimer);
    autoStartTimer = undefined;
  }

  function destroy(): void {
    destroyed = true;
    close(false);
    window.removeEventListener('resize', scheduleReposition);
    window.removeEventListener('scroll', scheduleReposition, true);
    window.removeEventListener('keydown', handleKeydown);
    if (rafId) cancelAnimationFrame(rafId);
    if (repositionTimer) window.clearTimeout(repositionTimer);
  }

  window.addEventListener('resize', scheduleReposition);
  window.addEventListener('scroll', scheduleReposition, true);
  window.addEventListener('keydown', handleKeydown);

  if (options.autoStart !== false && !readSeen(storeKey)) {
    autoStartTimer = window.setTimeout(() => afterStableLayout(() => start(false)), options.delay ?? 1000);
  }

  return { start, close, setSteps, destroy };
}

function forceInstantScroll(element: HTMLElement): void {
  const htmlBehavior = document.documentElement.style.scrollBehavior;
  const bodyBehavior = document.body.style.scrollBehavior;
  document.documentElement.style.scrollBehavior = 'auto';
  document.body.style.scrollBehavior = 'auto';
  element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
  document.documentElement.style.scrollBehavior = htmlBehavior;
  document.body.style.scrollBehavior = bodyBehavior;
}

function button(label: string, className: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.textContent = label;
  return element;
}

function readSeen(key: string): boolean {
  try {
    return Boolean(localStorage.getItem(key));
  } catch {
    return false;
  }
}
