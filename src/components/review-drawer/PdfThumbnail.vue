<template>
  <div class="pdf-thumbnail" role="img" :aria-label="title" @click.stop>
    <canvas ref="canvasEl" />
    <div v-if="loading" class="pdf-thumbnail-loading">PDF</div>
    <div v-else-if="error" class="pdf-thumbnail-fallback">
      <strong>PDF</strong>
      <small>文件预览</small>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const props = defineProps<{ url: string; title?: string }>();
const canvasEl = ref<HTMLCanvasElement | null>(null);
const loading = ref(true);
const error = ref(false);
let pdf: pdfjsLib.PDFDocumentProxy | null = null;

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

onMounted(async () => {
  try {
    const task = pdfjsLib.getDocument({ url: props.url, withCredentials: false });
    pdf = await task.promise;
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const width = canvasEl.value?.parentElement?.clientWidth || 240;
    const viewport = page.getViewport({ scale: Math.min(1.2, Math.max(.35, (width - 16) / base.width)) });
    const canvas = canvasEl.value;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) throw new Error('Canvas unavailable');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: context, viewport }).promise;
    loading.value = false;
  } catch {
    error.value = true;
    loading.value = false;
  }
});

onBeforeUnmount(() => { void pdf?.destroy(); });
</script>

<style scoped>
.pdf-thumbnail { position: absolute; inset: 0; display: grid; place-items: center; overflow: hidden; background: #eef0f2; }
.pdf-thumbnail canvas { display: block; max-width: 100%; height: 100%; object-fit: contain; background: #fff; }
.pdf-thumbnail-loading, .pdf-thumbnail-fallback { display: grid; place-items: center; gap: 5px; color: #8d877c; font: 12px var(--mono, monospace); letter-spacing: .2em; }
.pdf-thumbnail-fallback small { font: 10px var(--sans, sans-serif); letter-spacing: .05em; }
</style>
