<script setup lang="ts">
import { shallowRef, watch } from 'vue'
import { Check } from '@lucide/vue'
import type { CanvasGroup } from '../api/persistence'

type Color = CanvasGroup['color']
defineProps<{ color: Color; above: boolean }>()
const emit = defineEmits<{ choose: [color: Color] }>()
const colors: Record<Color, string> = {
  gray: '灰色', teal: '青色', blue: '蓝色', indigo: '靛蓝色', purple: '紫色',
  green: '绿色', yellow: '黄色', orange: '橙色', red: '红色', pink: '粉色',
}
const open = shallowRef(false)
const picker = shallowRef<HTMLElement | null>(null)
const trigger = shallowRef<HTMLButtonElement | null>(null)

function close() {
  open.value = false
  trigger.value?.focus({ preventScroll: true })
}
function onEscape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  close()
}
function choose(value: Color) {
  emit('choose', value)
  close()
}
watch(open, (visible, _, onCleanup) => {
  if (!visible) return
  function dismiss(event: Event) {
    if (event.target instanceof Node && !picker.value?.contains(event.target)) open.value = false
  }
  document.addEventListener('pointerdown', dismiss, true)
  document.addEventListener('focusin', dismiss)
  onCleanup(() => {
    document.removeEventListener('pointerdown', dismiss, true)
    document.removeEventListener('focusin', dismiss)
  })
})
</script>

<template>
  <div ref="picker" class="color-picker" @keydown.esc="onEscape">
    <button ref="trigger" type="button" class="trigger" title="分组颜色" aria-label="分组颜色"
      :aria-expanded="open" @click="open = !open">
      <span class="dot" :style="{ background: 'var(--group-' + color + ')' }"></span>
    </button>
    <div v-if="open" class="palette" :class="{ above }" role="group" aria-label="选择分组颜色">
      <button v-for="(name, value) in colors" :key="value" type="button" :aria-label="name"
        :aria-pressed="color === value" @click="choose(value)">
        <span class="dot" :style="{ background: 'var(--group-' + value + ')' }">
          <Check v-if="color === value" :size="15" :stroke-width="3" aria-hidden="true" />
        </span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.color-picker { display: flex; }
button { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: none; border-radius: 50%; background: transparent; cursor: pointer; touch-action: manipulation; }
.trigger { width: 34px; height: 34px; border-radius: 8px; }
.trigger:hover, .trigger[aria-expanded=true] { background: #393f35; }
.dot { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; color: #171b16; }
.trigger .dot { width: 17px; height: 17px; }
.palette { position: absolute; top: calc(100% + 8px); left: 50%; transform: translateX(-50%); display: grid; grid-template-columns: repeat(5, 36px); width: max-content; padding: 7px; border: 1px solid #464c40; border-radius: 16px; background: #20241f; box-shadow: 0 8px 24px #0006; }
.palette.above { top: auto; bottom: calc(100% + 8px); }
.palette button:hover .dot, .palette button[aria-pressed=true] .dot { outline: 1.5px solid #eef0ea; outline-offset: 2px; }
</style>
