<script setup lang="ts">
import { computed } from 'vue'
import { useVueFlow, type Rect } from '@vue-flow/core'
import { AlignStartVertical, Group, Grid2X2, Pencil, Trash2, Ungroup } from '@lucide/vue'
import type { CanvasGroup } from '../api/persistence'
import { layouts } from '../canvas/groupLayout'
import CanvasGroupColor from './CanvasGroupColor.vue'

const props = defineProps<{ flowId: string; box: Rect; count: number; group?: CanvasGroup; groups: CanvasGroup[]; grouped: boolean }>()
const emit = defineEmits<{ create: []; assign: [id: string]; edit: []; color: [value: CanvasGroup['color']]; layout: [key: keyof typeof layouts]; remove: [] }>()
const { dimensions, viewport } = useVueFlow(props.flowId)
const position = computed(() => {
  const { x, y, zoom } = viewport.value
  const box = props.box
  const left = x + (box.x + box.width / 2) * zoom
  const top = y + box.y * zoom
  const margin = Math.min(dimensions.value.width / 2, 171)
  const above = top - (props.group ? 94 : 55)
  const below = top + box.height * zoom + 10
  const yPos = above < 76 && below < dimensions.value.height - 138 ? below : above
  return {
    left: Math.max(margin, Math.min(left, dimensions.value.width - margin)),
    top: Math.max(76, Math.min(dimensions.value.height - 138, yPos)),
  }
})
function choose(e: Event) {
  const input = e.target as HTMLSelectElement
  if (input.value) emit('layout', input.value as keyof typeof layouts)
  input.value = ''
}
// A touch immediately following a marquee drag may not synthesize a click.
// Only activate when the finger lifts over the same button, never on a select.
function finishTap(event: TouchEvent) {
  const button = event.target instanceof Element && event.target.closest('button')
  const touch = event.changedTouches[0]
  if (!button || event.touches.length || !touch || !event.cancelable) return
  if (!button.contains(document.elementFromPoint(touch.clientX, touch.clientY))) return
  event.preventDefault()
  button.click()
}
</script>

<template>
  <div class="selection-actions" :style="{ left: position.left + 'px', top: position.top + 'px' }" role="group" aria-label="选区操作" @pointerdown.stop @touchend="finishTap">
    <template v-if="group">
      <button title="重命名" aria-label="重命名" @click="emit('edit')"><Pencil /></button>
      <CanvasGroupColor :key="group.id" :color="group.color" :above="position.top > 200" @choose="emit('color', $event)" />
      <button title="解除分组" @click="emit('assign', '')"><Ungroup />解组</button>
    </template>
    <template v-else>
      <span>{{ count }} 项</span>
      <button @click="emit('create')"><Group />分组</button>
      <label v-if="groups.length">移到
        <select aria-label="移动到分组" value="placeholder" @change="emit('assign', ($event.target as HTMLSelectElement).value)">
          <option disabled value="placeholder">移动到分组</option>
          <option v-for="item in groups" :key="item.id" :value="item.id">{{ item.name }}</option>
          <option v-if="grouped" value="">移出分组</option>
        </select>
      </label>
    </template>
    <template v-if="count > 1">
      <button title="整理节点" @click="emit('layout', 'grid')"><Grid2X2 />整理</button>
      <label title="对齐与分布"><AlignStartVertical />
        <select aria-label="对齐与分布" value="" @change="choose">
          <option value="" disabled>对齐与分布</option>
          <option v-for="(name, key) in layouts" :key="key" :value="key">{{ name }}</option>
        </select>
      </label>
    </template>
    <button class="remove" :title="group ? '删除分组及其节点' : '删除选中节点'" :aria-label="group ? '删除分组及其节点' : '删除选中节点'" @click="emit('remove')"><Trash2 /></button>
  </div>
</template>

<style scoped>
.selection-actions { position: absolute; display: flex; align-items: center; gap: 2px; transform: translateX(-50%); border: 1px solid #464c40; background: #20241f; color: #eef0ea; padding: 4px; border-radius: 13px; box-shadow: 0 5px 18px #0004; font-size: 13px; z-index: 6; white-space: nowrap; }
span { padding: 0 8px; color: #bdc3b7; }
button, label { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px; cursor: pointer; color: inherit; background: transparent; border: 0; height: 34px; min-width: 34px; padding: 0 8px; border-radius: 8px; }
button:hover, label:hover, label:focus-within { background: #393f35; }
button, select { touch-action: manipulation; }
button.remove:hover { color: #ff9894; }
svg { width: 17px; height: 17px; stroke-width: 1.7; }
select { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
@media(max-width: 420px) { button, label { padding: 0 5px; min-width: 30px; } }
</style>
