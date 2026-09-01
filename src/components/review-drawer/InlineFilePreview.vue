<template>
  <div ref="viewportEl" class="inline-file-preview" :class="{ 'is-flow': flow }" @click.stop>
    <img
      v-if="!isPdf"
      :src="resolvedUrl || url"
      :alt="title"
      class="inline-file-image"
      @error="error = true"
    />
    <div v-else ref="pagesEl" class="inline-pdf-pages" aria-label="PDF 纵向预览"></div>

    <span v-if="loading" class="inline-file-status">PDF 加载中…</span>
    <span v-else-if="error" class="inline-file-status">
      文件预览不可用（地址可能已过期或需鉴权）
      <button type="button" class="inline-file-retry" @click="resolveAndRender()">重试</button>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { fetchFastGPTFileObjectUrl } from '../../utils/review-image-loader';

const props = withDefaults(defineProps<{ url: string; title?: string; flow?: boolean }>(), {
  title: '',
  flow: false
});
const viewportEl = ref<HTMLElement | null>(null);
const pagesEl = ref<HTMLElement | null>(null);
const loading = ref(false);
const error = ref(false);
const isPdf = computed(() => (
  /\.pdf(?:[?#]|$)/i.test(props.title || '') || /\.pdf(?:[?#]|$)/i.test(props.url)
));

let pdf: pdfjsLib.PDFDocumentProxy | null = null;
let loadVersion = 0;
/** 已解析的预览地址：FastGPT 文件需鉴权拉取为 objectURL，pdfjs/img 只消费解析后的地址。 */
const resolvedUrl = ref('');
let lastObjectUrl = '';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

async function disposePdf(): Promise<void> {
  const current = pdf;
  pdf = null;
  if (current) await current.destroy().catch(() => undefined);
}

/** 释放上一轮 objectURL（不释放会随多文件预览累积泄漏）。 */
function releaseObjectUrl(): void {
  if (lastObjectUrl) {
    URL.revokeObjectURL(lastObjectUrl);
    lastObjectUrl = '';
  }
}

/** 地址解析 + 渲染：FastGPT 文件先鉴权拉取为 objectURL；失败置 error（fail-visible，可重试）。 */
async function resolveAndRender(): Promise<void> {
  const version = ++loadVersion;
  error.value = false;
  releaseObjectUrl();
  resolvedUrl.value = props.url;
  if (props.url && isFastGPTUrl(props.url)) {
    loading.value = true;
    const objectUrl = await fetchFastGPTFileObjectUrl(props.url);
    if (version !== loadVersion) return;
    if (!objectUrl) {
      error.value = true;
      loading.value = false;
      return;
    }
    lastObjectUrl = objectUrl;
    resolvedUrl.value = objectUrl;
  }
  await renderPdf(version);
}

function isFastGPTUrl(url: string): boolean {
  return /\/api\/system\/file\/d\//.test(url);
}

/** PDF 所有页面按顺序渲染到同一滚动容器，用户直接上下滑动查看。 */
async function renderPdf(version: number): Promise<void> {
  error.value = false;
  loading.value = isPdf.value;
  await disposePdf();
  await nextTick();

  const host = pagesEl.value;
  if (!isPdf.value || !host || !resolvedUrl.value) {
    loading.value = false;
    return;
  }
  host.replaceChildren();

  try {
    const documentProxy = await pdfjsLib.getDocument({
      url: resolvedUrl.value,
      withCredentials: false
    }).promise;
    if (version !== loadVersion) {
      await documentProxy.destroy();
      return;
    }
    pdf = documentProxy;

    for (let pageNumber = 1; pageNumber <= documentProxy.numPages; pageNumber += 1) {
      if (version !== loadVersion) return;
      const page = await documentProxy.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(280, (viewportEl.value?.clientWidth || 520) - 28);
      const cssScale = Math.min(1.6, availableWidth / baseViewport.width);
      const viewport = page.getViewport({ scale: cssScale });
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);

      const canvas = document.createElement('canvas');
      canvas.className = 'inline-file-pdf-page';
      canvas.width = Math.ceil(viewport.width * pixelRatio);
      canvas.height = Math.ceil(viewport.height * pixelRatio);
      canvas.style.width = `${Math.ceil(viewport.width)}px`;
      canvas.style.height = `${Math.ceil(viewport.height)}px`;
      canvas.setAttribute('aria-label', `第 ${pageNumber} 页`);
      host.appendChild(canvas);

      const context = canvas.getContext('2d');
      if (!context) throw new Error('浏览器不支持 Canvas');
      await page.render({
        canvasContext: context,
        viewport,
        transform: pixelRatio === 1 ? undefined : [pixelRatio, 0, 0, pixelRatio, 0, 0]
      }).promise;
    }
  } catch {
    if (version === loadVersion) error.value = true;
  } finally {
    if (version === loadVersion) loading.value = false;
  }
}

watch(
  () => [props.url, props.title, isPdf.value],
  () => { void resolveAndRender(); },
  { immediate: true, flush: 'post' }
);

onBeforeUnmount(() => {
  loadVersion += 1;
  releaseObjectUrl();
  void disposePdf();
});
</script>

<style scoped>
.inline-file-preview {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 320px;
  overflow: auto;
  overscroll-behavior: contain;
  background: #e9ebee;
}
.inline-file-preview.is-flow {
  height: auto;
  min-height: 280px;
  overflow: visible;
}
.inline-file-preview.is-flow .inline-pdf-pages { min-height: 280px; }
.inline-pdf-pages {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 14px;
  box-sizing: border-box;
}
.inline-pdf-pages :deep(.inline-file-pdf-page) {
  display: block;
  flex: 0 0 auto;
  max-width: 100%;
  height: auto !important;
  background: #fff;
  box-shadow: 0 3px 14px rgba(0, 0, 0, .14);
}
.inline-file-image {
  display: block;
  max-width: calc(100% - 28px);
  height: auto;
  margin: 14px auto;
  background: #fff;
  box-shadow: 0 3px 14px rgba(0, 0, 0, .14);
}
.inline-file-status {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  padding: 8px 12px;
  border-radius: 4px;
  background: rgba(255, 255, 255, .92);
  color: #746f66;
  font-size: 12px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.inline-file-retry {
  padding: 2px 8px;
  border: 1px solid #d9d6d0;
  border-radius: 3px;
  background: #fff;
  color: #b25e00;
  font-size: 11px;
  cursor: pointer;
}
.inline-file-retry:hover { border-color: #b25e00; }
</style>
