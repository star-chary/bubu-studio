<script setup lang="ts">
import { shallowRef } from 'vue'
import { Hand, Map, MousePointer2 } from '@lucide/vue'
import CanvasMinimap from './CanvasMinimap.vue'

defineProps<{ flowId: string; hand: boolean; locked: boolean }>()
const emit = defineEmits<{ change: [tool: 'select' | 'hand'] }>()
const showMap = shallowRef(!matchMedia('(max-width: 700px)').matches)
</script>

<template>
  <div class="canvas-tools" @pointerdown.stop>
    <CanvasMinimap v-if="showMap" :flow-id="flowId" />
    <div class="tool-strip" role="group" aria-label="画布工具">
      <button aria-label="选择工具" title="选择工具 (V)" :disabled="locked" :aria-pressed="!hand" @click="emit('change', 'select')"><MousePointer2 /></button>
      <button aria-label="抓手工具" title="抓手工具 (H)" :disabled="locked" :aria-pressed="hand" @click="emit('change', 'hand')"><Hand /></button>
      <span class="toolbar-divider"></span>
      <button aria-label="显示画布缩览" title="画布缩览" :aria-pressed="showMap" @click="showMap = !showMap"><Map /></button>
    </div>
  </div>
</template>

<style scoped>
.canvas-tools { position: absolute; left: 28px; bottom: max(24px, env(safe-area-inset-bottom)); display: grid; justify-items: start; gap: 12px; pointer-events: none; }
.canvas-tools > * { pointer-events: auto; }
.tool-strip { display: flex; align-items: center; padding: 5px; background: #191c18; border: 1px solid #42483d; border-radius: 14px; box-shadow: 0 8px 24px #0006; }
button { width: 36px; height: 36px; display: grid; place-items: center; border: none; border-radius: 8px; color: #d4d9cf; background: transparent; cursor: pointer; }
button:hover { background: #30372b; }
button[aria-pressed=true] { background: #35422d; color: var(--color-accent); }
button svg { width: 18px; height: 18px; stroke-width: 1.65; }
@media (max-width: 700px) { .canvas-tools { left: 10px; } }
</style>
