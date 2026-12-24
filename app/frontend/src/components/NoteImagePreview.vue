<template>
  <dialog
    ref="viewer"
    class="note-image-preview"
    :class="{ idle }"
    :aria-label="t('masonry.viewFull')"
    @pointermove="showControls"
    @pointerdown="showControls"
    @focusin="showControls"
    @cancel.prevent="emit('close')"
    @click.self="emit('close')"
    @keydown.stop
    @wheel.prevent.stop="wheel"
  >
    <img
      ref="image"
      :src="src"
      tabindex="-1"
      autofocus
      alt=""
      draggable="false"
      :class="{ pannable: scale > 1, dragging: pointer !== null }"
      :style="{
        width: fit.width + 'px', height: fit.height + 'px',
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
      }"
      @load="measure"
      @pointerdown.prevent="startPan"
      @pointermove="pan"
      @lostpointercapture="pointer = null"
      @dblclick.prevent="reset"
    />
    <div class="preview-controls">
      <button :title="t('masonry.zoomOut')" :disabled="scale <= minScale" @click="zoom(scale / 1.25)"><Minus /></button>
      <button class="preview-scale" :title="t('masonry.resetZoom')" @click="reset">{{ Math.round(scale * 100) }}%</button>
      <button :title="t('masonry.zoomIn')" :disabled="scale >= maxScale" @click="zoom(scale * 1.25)"><Plus /></button>
    </div>
    <button class="note-image-preview-close" :aria-label="t('common.close')" @click="emit('close')"><X /></button>
  </dialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Minus, Plus, X } from '@lucide/vue'

defineProps<{ src: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const viewer = ref<HTMLDialogElement>()
const image = ref<HTMLImageElement>()
const minScale = 0.1
const maxScale = 10
const scale = ref(1)
const fit = reactive({ width: 0, height: 0 })
const offset = reactive({ x: 0, y: 0 })
const pointer = ref<number | null>(null)
let lastX = 0
let lastY = 0
const idle = ref(false)
let idleTimer: ReturnType<typeof setTimeout>

function showControls() {
  idle.value = false
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => { idle.value = true }, 1800)
}

function reset() {
  scale.value = 1
  offset.x = offset.y = 0
}

function moveTo(x: number, y: number) {
  // Keep the original fitted area covered so a dragged image cannot get lost.
  const range = Math.max(0, scale.value - 1) / 2
  offset.x = Math.max(-fit.width * range, Math.min(fit.width * range, x))
  offset.y = Math.max(-fit.height * range, Math.min(fit.height * range, y))
}

function measure() {
  const img = image.value
  const box = viewer.value
  if (!box || !img?.naturalWidth || !img.naturalHeight) return
  const unit = Math.min((box.clientWidth - 64) / img.naturalWidth, (box.clientHeight - 64) / img.naturalHeight)
  fit.width = img.naturalWidth * unit
  fit.height = img.naturalHeight * unit
  moveTo(offset.x, offset.y)
}

function zoom(next: number, x = 0, y = 0) {
  const prev = scale.value
  scale.value = Math.min(maxScale, Math.max(minScale, next))
  if (Math.abs(scale.value - 1) < 0.0001) return reset()
  // x and y are relative to the dialog center, in unscaled CSS pixels.
  const ratio = scale.value / prev
  moveTo(x + (offset.x - x) * ratio, y + (offset.y - y) * ratio)
}

function wheel(event: WheelEvent) {
  if (!event.deltaY || !viewer.value) return
  showControls()
  const rect = viewer.value.getBoundingClientRect()
  const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? rect.height : 1
  const delta = Math.min(240, Math.max(-240, event.deltaY * unit))
  zoom(scale.value * Math.pow(1.2, -delta / 100),
    event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2)
}

function startPan(event: PointerEvent) {
  if (event.button !== 0 || scale.value <= 1 || pointer.value !== null) return
  image.value?.setPointerCapture(event.pointerId)
  pointer.value = event.pointerId
  lastX = event.clientX
  lastY = event.clientY
}

function pan(event: PointerEvent) {
  if (event.pointerId !== pointer.value) return
  moveTo(offset.x + event.clientX - lastX, offset.y + event.clientY - lastY)
  lastX = event.clientX
  lastY = event.clientY
}

const observer = new ResizeObserver(measure)
onMounted(() => {
  viewer.value!.showModal()
  showControls()
  observer.observe(viewer.value!)
  measure()
})
onBeforeUnmount(() => {
  clearTimeout(idleTimer)
  observer.disconnect()
  viewer.value?.close()
})
</script>

<style scoped>
.note-image-preview {
  position: fixed;
  inset: 0;
  margin: 0;
  padding: 0;
  border: 0;
  width: 100vw;
  height: 100vh;
  max-width: 100vw;
  max-height: 100vh;
  overflow: hidden;
  overscroll-behavior: contain;
  background: rgba(0, 0, 0, 0.8);
  cursor: zoom-out;
}
.note-image-preview[open] { display: grid; place-items: center; }
.note-image-preview::backdrop { background: transparent; }
img { display: block; cursor: default; touch-action: none; user-select: none; outline: none; }
img.pannable { cursor: grab; }
img.dragging { cursor: grabbing; }
.preview-controls, .note-image-preview-close {
  position: absolute;
  background: rgba(15, 15, 20, 0.83);
  border: 1px solid rgba(255,255,255,.18);
  border-radius: 24px;
  transition: opacity .15s;
}
.idle .preview-controls:not(:hover):not(:has(:focus-visible)),
.idle .note-image-preview-close:not(:hover):not(:focus-visible) { opacity: 0; }
.preview-controls {
  display: flex;
  left: 50%;
  transform: translateX(-50%);
  bottom: 18px;
  align-items: center;
  padding: 2px;
}
button {
  display: grid;
  place-items: center;
  cursor: pointer;
  border: none;
  background: transparent;
  color: white;
  border-radius: 20px;
  width: 36px;
  height: 36px;
  padding: 0;
}
.preview-controls button:hover:not(:disabled) { background-color: rgba(255,255,255,.18); }
.note-image-preview-close:hover { background-color: rgba(45,45,55,.95); }
button:disabled { opacity: 0.4; cursor: default; }
button svg { width: 18px; height: 18px; }
.preview-scale { width: 64px; font-size: 13px; font-variant-numeric: tabular-nums; }
.note-image-preview-close { top: 18px; right: 22px; width: 40px; height: 40px; }
</style>
