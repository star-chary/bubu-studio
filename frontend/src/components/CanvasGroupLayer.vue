<script setup lang="ts">
import { computed } from 'vue'
import type { CanvasGroup } from '../api/persistence'
import type { GraphNode, Rect } from '@vue-flow/core'

const props = defineProps<{
  frames: { group: CanvasGroup; box: Rect; members: GraphNode[] }[]
  active: string; editing: string; target: string; hand: boolean; zoom: number
}>()
const emit = defineEmits<{ down: [event: PointerEvent, id: string]; edit: [id: string]; rename: [name: string]; select: [id: string] }>()
const scale = computed(() => Math.min(3, Math.max(.4, 1 / props.zoom)))
function style(box: Rect) {
  return { left: box.x + 'px', top: box.y + 'px', width: box.width + 'px', height: box.height + 'px' }
}
function focus(el: unknown) {
  if (el instanceof HTMLInputElement && el !== document.activeElement) { el.focus({ preventScroll: true }); el.select() }
}
</script>

<template>
  <div v-for="{ group, box, members } in frames" :key="group.id" class="group-region"
    :class="{ active: group.id === active, target: group.id === target }"
    :style="{ ...style(box), '--tone': 'var(--group-' + group.color + ')', '--label-scale': scale }">
    <input v-if="editing === group.id" :ref="focus" class="group-title nodrag nopan" :value="group.name" maxlength="80" aria-label="分组名称"
      @blur="emit('rename', ($event.target as HTMLInputElement).value)" @keydown.enter="!$event.isComposing && ($event.target as HTMLInputElement).blur()"
      @keydown.esc.stop="emit('rename', '')" />
    <button v-else type="button" class="group-title" :class="{ nopan: !hand }" :title="group.name"
      @pointerdown="emit('down', $event, group.id)" @dblclick.stop="!hand && emit('edit', group.id)"
      @contextmenu.prevent.stop="!hand && emit('select', group.id)" @click="!$event.detail && !hand && emit('select', group.id)">
      <span>{{ group.name }}</span><small>{{ members.length }}</small>
    </button>
    <span v-if="group.id === target" class="join-label">＋ 加入分组</span>
  </div>
</template>

<style scoped>
.group-region { position: absolute; z-index: -1; pointer-events: none; border-radius: 24px; background: color-mix(in srgb, var(--tone) 9%, transparent); border: 1.5px solid color-mix(in srgb, var(--tone) 35%, transparent); }
.group-region.active, .group-region:has(.group-title:hover) { border-color: var(--tone); }
.group-region.target { border-color: var(--color-accent); background: #c0f48420; }
.group-title { position: absolute; left: 0; bottom: calc(100% + 5px); transform-origin: bottom left; transform: scale(var(--label-scale)); touch-action: none; pointer-events: auto; user-select: none; cursor: grab; display: flex; align-items: center; gap: 9px; color: var(--tone); background: transparent; height: 32px; max-width: 290px; padding: 0 7px; font-size: 15px; font-weight: 600; border: none; border-radius: 7px; }
.group-title span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.group-title:active { cursor: grabbing; }
.group-title small { opacity: .68; font-size: 12px; font-weight: 400; }
input.group-title { cursor: text; user-select: text; width: 225px; background: #20241f; outline: 1px solid var(--tone); }
.join-label { position: absolute; top: 8px; right: 12px; color: var(--color-accent); font-size: 14px; }
</style>
