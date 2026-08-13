import type {
  AuditBridgeInboundMessage,
  AuditBridgeOutboundMessage,
  UploadReviewBridge,
  UploadReviewDocumentBlockSnapshot,
  UploadReviewDocumentSectionSnapshot,
  UploadReviewDocumentSnapshot,
  UploadReviewFileSnapshot,
  UploadReviewPageApi,
  UploadReviewRemarkSnapshot
} from '../../types/upload-review';

type BridgePayload = AuditBridgeOutboundMessage;
type ReviewDocumentBlock = UploadReviewDocumentBlockSnapshot;
type ReviewDocumentSection = UploadReviewDocumentSectionSnapshot;
type ReviewDocument = UploadReviewDocumentSnapshot;
type ReviewFile = UploadReviewFileSnapshot;
type RemarkSnapshot = UploadReviewRemarkSnapshot;

/** 审核父页与上传审阅子页的同源通信桥，返回完整 disposer。 */
export function mountAuditReviewBridge(): () => void {
  const params = new URLSearchParams(window.__UPLOAD_REVIEW_QUERY__ || window.location.search);
  if (params.get('audit-bridge') !== '1' || window.parent === window) return () => {};

  const parent = window.parent;
  const bridgeToken = window.__UPLOAD_REVIEW_BRIDGE_TOKEN__ || '';
  const timers = new Set<number>();
  let remarkObserver: MutationObserver | null = null;
  let lastRemarkSnapshot = new Map<string, RemarkSnapshot>();
  let destroyed = false;

  const style = document.createElement('style');
  style.dataset.auditReviewBridge = 'true';
  style.textContent = `
    .audit-focus-flash { animation: auditFocusFlash 1.6s ease-out 2; border-radius: 3px; }
    @keyframes auditFocusFlash {
      0% { background: rgba(255, 133, 3, .34); box-shadow: 0 0 0 2px rgba(255, 133, 3, .55); }
      100% { background: transparent; box-shadow: none; }
    }
  `;
  document.head.appendChild(style);

  function isActive(): boolean {
    return !destroyed && (!bridgeToken || window.__UPLOAD_REVIEW_ACTIVE__ === bridgeToken);
  }

  function schedule(callback: () => void, delay: number): void {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      if (isActive()) callback();
    }, delay);
    timers.add(timer);
  }

  function postToParent(payload: BridgePayload): void {
    if (!isActive()) return;
    parent.postMessage({ source: 'audit-review-bridge', ...payload }, window.location.origin);
  }

  function reviewApi(): UploadReviewPageApi {
    return window.uploadReviewPageApi || {};
  }

  function findBlockByText(value: unknown): HTMLElement | null {
    const container = document.getElementById('reviewContent');
    const needle = text(value).replace(/\s+/g, '').slice(0, 48);
    if (!container || !needle) return null;
    return Array.from(container.querySelectorAll<HTMLElement>('[data-block-id]'))
      .find(block => text(block.textContent).replace(/\s+/g, '').includes(needle)) || null;
  }

  function focusText(value: unknown): boolean {
    const targetText = text(value);
    const block = findBlockByText(targetText);
    if (!block) {
      postToParent({ type: 'audit:focus-result', ok: false, text: targetText });
      return false;
    }

    let found = false;
    const focus = reviewApi().focusDocumentEvidence;
    if (focus) {
      const result = focus({ blockId: block.dataset.blockId, quote: targetText });
      found = isRecord(result) && Boolean(result.found);
    }
    if (!found) block.scrollIntoView({ behavior: 'smooth', block: 'center' });
    block.classList.remove('audit-focus-flash');
    void block.offsetWidth;
    block.classList.add('audit-focus-flash');
    postToParent({ type: 'audit:focus-result', ok: true, text: targetText });
    return true;
  }

  function getReviewFiles(): ReviewFile[] {
    const getter = window.uploadReviewPageDeps?.getReviewFiles;
    if (typeof getter !== 'function') return [];
    const value = getter();
    return Array.isArray(value) ? value.filter(isRecord).map(normalizeReviewFile) : [];
  }

  function activeReviewFile(): ReviewFile | undefined {
    const files = getReviewFiles();
    const indexGetter = window.uploadReviewPageDeps?.getActiveReviewIndex;
    const rawIndex = typeof indexGetter === 'function' ? indexGetter() : 0;
    const index = typeof rawIndex === 'number' ? rawIndex : 0;
    return files[index] || files[0];
  }

  function collectDocumentText(): { text: string; fileName: string } {
    const active = activeReviewFile();
    const documentModel = active?.document;
    if (documentModel) {
      const blockMap = new Map(
        (documentModel.blocks || []).map(block => [block.blockId || '', block])
      );
      const parts: string[] = [];
      (documentModel.sections || []).forEach(section => {
        if (section.title) parts.push(`## ${section.title}`);
        (section.blockIds || []).forEach(blockId => {
          const blockText = blockMap.get(blockId)?.text;
          if (blockText) parts.push(blockText);
        });
      });
      const content = parts.join('\n').trim();
      if (content) {
        return {
          text: content,
          fileName: documentModel.fileName || active?.fileName || ''
        };
      }
    }
    return {
      text: text(document.getElementById('reviewContent')?.innerText),
      fileName: active?.fileName || documentModel?.fileName || ''
    };
  }

  function collectDocumentSections(): {
    sections: Array<{ sectionId: string; text: string }>;
    documentId: string;
    fileName: string;
    ready: boolean;
  } {
    const active = activeReviewFile();
    const documentModel = active?.document;
    if (!documentModel?.sections?.length || !documentModel.blocks?.length) {
      return { sections: [], documentId: '', fileName: '', ready: false };
    }
    const blockMap = new Map(
      documentModel.blocks.map(block => [block.blockId || '', block])
    );
    const sections = documentModel.sections
      .map(section => ({
        sectionId: section.sectionId || '',
        text: (section.blockIds || [])
          .map(blockId => blockMap.get(blockId)?.text || '')
          .join('\n')
          .trim()
      }))
      .filter(section => section.sectionId && section.text);
    return {
      sections,
      documentId: documentModel.documentId || '',
      fileName: documentModel.fileName || active?.fileName || '',
      ready: sections.length > 0
    };
  }

  function requestDocumentSections(retryLeft = 16): void {
    const payload = collectDocumentSections();
    if (payload.ready || retryLeft <= 0) {
      postToParent({ type: 'audit:document-sections', ...payload });
      return;
    }
    schedule(() => requestDocumentSections(retryLeft - 1), 500);
  }

  function snapshotRemarks(): Map<string, RemarkSnapshot> {
    const result = new Map<string, RemarkSnapshot>();
    document.querySelectorAll<HTMLElement>('#documentRemarkPanel .document-remark-card')
      .forEach(card => {
        const remarkId = card.dataset.remarkId || '';
        const quoteNode = card.querySelector<HTMLElement>('.document-remark-quote');
        const quote = text(quoteNode?.getAttribute('title') || quoteNode?.textContent);
        const note = text(card.querySelector<HTMLElement>('.document-remark-note')?.textContent);
        if (!quote && !note) return;
        result.set(remarkId || `${quote}::${note}`, { remarkId, quote, note });
      });
    return result;
  }

  function diffRemarks(): void {
    const next = snapshotRemarks();
    next.forEach((value, key) => {
      if (!lastRemarkSnapshot.has(key)) {
        postToParent({ type: 'audit:remark-added', ...value });
      }
    });
    lastRemarkSnapshot.forEach((value, key) => {
      if (!next.has(key)) {
        postToParent({
          type: 'audit:remark-removed',
          remarkId: value.remarkId,
          quote: value.quote
        });
      }
    });
    lastRemarkSnapshot = next;
  }

  function watchRemarkPanel(): void {
    const panel = document.getElementById('documentRemarkPanel');
    if (!panel || remarkObserver) return;
    lastRemarkSnapshot = snapshotRemarks();
    remarkObserver = new MutationObserver(diffRemarks);
    remarkObserver.observe(panel, { childList: true, subtree: true });
  }

  function loadFiles(value: unknown): boolean {
    const files = Array.isArray(value) ? value.filter(item => item instanceof File) : [];
    const handler = reviewApi().handleFiles;
    if (!handler || !files.length) return false;
    handler(files);
    schedule(watchRemarkPanel, 800);
    return true;
  }

  function retry(operation: () => boolean, maxRetries: number, delay: number): void {
    let retries = 0;
    const run = (): void => {
      if (operation() || retries >= maxRetries) return;
      retries += 1;
      schedule(run, delay);
    };
    run();
  }

  function runAlign(): void {
    const operation = reviewApi().runAutoAlignForActiveTable;
    if (!operation) {
      postToParent({
        type: 'audit:align-done',
        ok: false,
        summary: '审阅页未就绪，无法执行 AI 辅助对齐'
      });
      return;
    }
    Promise.resolve(operation())
      .then(result => postAlignResult(result))
      .catch(error => postToParent({
        type: 'audit:align-done',
        ok: false,
        summary: `AI 辅助对齐失败：${errorMessage(error)}`
      }));
  }

  function postAlignResult(value: unknown): void {
    if (!isRecord(value)) {
      postToParent({
        type: 'audit:align-done',
        ok: false,
        summary: '没有可对齐的表格或文档，或对齐已取消'
      });
      return;
    }
    if (Array.isArray(value.fields)) {
      const filled = value.fields.filter(field => (
        isRecord(field) && text(field.normalizedValue ?? field.value)
      )).length;
      postToParent({
        type: 'audit:align-done',
        ok: true,
        summary: `文档要素对齐完成：识别 ${filled} 条，待确认 ${value.fields.length - filled} 条`
      });
      return;
    }
    const columns = Array.isArray(value.columns) ? value.columns : [];
    if (value.templateType === 'field_mapping_collection' || columns.length) {
      const applied = typeof value.appliedCount === 'number' ? value.appliedCount : columns.length;
      const review = Array.isArray(value.reviewFields) ? value.reviewFields.length : 0;
      postToParent({
        type: 'audit:align-done',
        ok: true,
        summary: `表格字段对齐完成：AI 回填 ${applied} 列，待确认 ${review} 列`
      });
      return;
    }
    postToParent({ type: 'audit:align-done', ok: true, summary: 'AI 辅助对齐已完成' });
  }

  function handleMessage(event: MessageEvent<unknown>): void {
    if (!isActive() || event.origin !== window.location.origin || event.source !== parent) return;
    const message = normalizeInboundMessage(event.data);
    if (!message) return;
    switch (message.type) {
      case 'audit:load-files':
        retry(() => loadFiles(message.files), 20, 250);
        break;
      case 'audit:focus-text':
        retry(() => Boolean(findBlockByText(message.text)) && focusText(message.text), 6, 400);
        break;
      case 'audit:remove-remark':
        if (message.remarkId) reviewApi().removeDocumentRemark?.(String(message.remarkId));
        break;
      case 'audit:get-document-text':
        postToParent({ type: 'audit:document-text', ...collectDocumentText() });
        break;
      case 'audit:get-document-sections':
        requestDocumentSections();
        break;
      case 'audit:run-align':
        runAlign();
        break;
    }
  }

  function destroy(): void {
    destroyed = true;
    window.removeEventListener('message', handleMessage);
    timers.forEach(timer => window.clearTimeout(timer));
    timers.clear();
    remarkObserver?.disconnect();
    remarkObserver = null;
    style.remove();
  }

  const bridge: UploadReviewBridge = {
    source: 'audit-review-bridge',
    token: bridgeToken,
    targetOrigin: window.location.origin,
    post: postToParent,
    destroy
  };

  window.addEventListener('message', handleMessage);
  watchRemarkPanel();
  bridge.post({ type: 'audit:bridge-ready' });
  return bridge.destroy;
}

function normalizeInboundMessage(value: unknown): AuditBridgeInboundMessage | null {
  if (!isRecord(value) || value.source === 'audit-review-bridge' || typeof value.type !== 'string') return null;
  switch (value.type) {
    case 'audit:load-files':
      return { type: value.type, files: value.files };
    case 'audit:focus-text':
      return { type: value.type, text: value.text };
    case 'audit:remove-remark':
      return { type: value.type, remarkId: value.remarkId };
    case 'audit:get-document-text':
    case 'audit:get-document-sections':
    case 'audit:run-align':
      return { type: value.type };
    default:
      return null;
  }
}

function normalizeReviewFile(value: Record<string, unknown>): ReviewFile {
  return {
    fileName: text(value.fileName),
    document: normalizeReviewDocument(value.document)
  };
}

function normalizeReviewDocument(value: unknown): ReviewDocument | undefined {
  if (!isRecord(value)) return undefined;
  return {
    documentId: text(value.documentId),
    fileName: text(value.fileName),
    blocks: Array.isArray(value.blocks)
      ? value.blocks.filter(isRecord).map((block): ReviewDocumentBlock => ({
          blockId: text(block.blockId),
          text: text(block.text)
        }))
      : [],
    sections: Array.isArray(value.sections)
      ? value.sections.filter(isRecord).map((section): ReviewDocumentSection => ({
          sectionId: text(section.sectionId),
          title: text(section.title),
          blockIds: Array.isArray(section.blockIds)
            ? section.blockIds.map(text).filter(Boolean)
            : []
        }))
      : []
  };
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || '未知错误');
}
