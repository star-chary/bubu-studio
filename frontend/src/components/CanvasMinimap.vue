<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useVueFlow, type Rect } from '@vue-flow/core'
import { bounds, nodeRect } from '../canvas/groupLayout'
import { MAX_ZOOM, MIN_ZOOM } from '../canvas/viewport'

const props = defineProps<{ flowId: string }>()
const { nodes, viewport, dimensions, setViewport } = useVueFlow(props.flowId)
const blocks = computed(() => nodes.value.map(n => ({ id: n.id, ...nodeRect(n) })))
const visible = computed(() => {
  const { x, y, zoom } = viewport.value
  return { x: -x / zoom, y: -y / zoom, width: dimensions.value.width / zoom, height: dimensions.value.height / zoom }
})
// Keep a constant projection during a drag even when the viewport crosses the outermost nodes.
const projection = computed(() => {
  const r = bounds([...blocks.value, visible.value])
  const scale = Math.min(172 / Math.max(1, r.width), 120 / Math.max(1, r.height))
  return { scale, x: 94 - (r.x + r.width / 2) * scale, y: 68 - (r.y + r.height / 2) * scale }
})
const drag = shallowRef<{ id: number; x: number; y: number; ratio: number; view: typeof viewport.value; map: typeof projection.value }>()
const map = computed(() => drag.value?.map ?? projection.value)
function project(r: Rect) {
  const { x, y, scale } = map.value
  return { x: x + r.x * scale, y: y + r.y * scale, width: Math.max(1, r.width * scale), height: Math.max(1, r.height * scale) }
}
function start(e: PointerEvent) {
  if (e.button || drag.value) return
  const rect = e.currentTarget as SVGRectElement
  const screenScale = rect.getScreenCTM()?.a
  if (!screenScale) return
  rect.setPointerCapture(e.pointerId)
  drag.value = { id: e.pointerId, x: e.clientX, y: e.clientY, view: { ...viewport.value }, map: map.value,
    ratio: viewport.value.zoom / (screenScale * map.value.scale) }
}
function move(e: PointerEvent) {
  const d = drag.value
  if (!d || d.id !== e.pointerId) return
  void setViewport({ zoom: d.view.zoom, x: d.view.x - (e.clientX - d.x) * d.ratio, y: d.view.y - (e.clientY - d.y) * d.ratio })
}
function wheel(e: WheelEvent) {
  if (drag.value) return
  const view = viewport.value
  const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 120 : 1)
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * 2 ** (-delta / 500)))
  const cx = dimensions.value.width / 2, cy = dimensions.value.height / 2
  void setViewport({ zoom, x: cx - (cx - view.x) * zoom / view.zoom, y: cy - (cy - view.y) * zoom / view.zoom })
}
</script>

<template>
  <svg class="canvas-minimap" viewBox="0 0 188 136" aria-label="画布缩览" @wheel.stop.prevent="wheel" @contextmenu.prevent>
    <rect v-for="block in blocks" :key="block.id" v-bind="project(block)" fill="#585958" />
    <rect class="map-window" v-bind="project(visible)" @pointerdown.prevent="start" @pointermove="move" @lostpointercapture="drag = undefined" />
  </svg>
</template>

<style scoped>
.canvas-minimap { display: block; width: 188px; height: auto; aspect-ratio: 188 / 136; background: #252625; border: 1px solid #393a39; border-radius: 16px; overflow: hidden; touch-action: none; }
.map-window { stroke: #929492; stroke-width: 1.3; fill: #0001; cursor: grab; }
.map-window:active { cursor: grabbing; stroke: #dedfde; }
@media (max-width: 700px), (max-height: 550px) { .canvas-minimap { width: 138px; border-radius: 12px; } }
</style>
