<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue'
import { createHomeOrbRenderer, homeOrbCanvasScale, homeOrbInitialTime } from './homeOrbRenderer'

const canvas = useTemplateRef<HTMLCanvasElement>('orbCanvas')
const canvasSize = (homeOrbCanvasScale * 100) + '%'
const rendered = shallowRef(false)
let cleanup: (() => void) | undefined

onMounted(() => {
  if (!canvas.value) return
  const element = canvas.value

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const listeners = new AbortController()
  const { signal } = listeners
  const frameInterval = 1000 / 30
  let renderer: ReturnType<typeof createHomeOrbRenderer> = null
  let initialized = false
  let animationFrame: number | null = null
  let lastDraw: number | null = null
  let elapsed = homeOrbInitialTime

  function stopAnimation() {
    if (animationFrame !== null) cancelAnimationFrame(animationFrame)
    animationFrame = null
    lastDraw = null
  }

  function draw(timestamp: number) {
    if (lastDraw === null || timestamp - lastDraw >= frameInterval - 1) {
      if (lastDraw !== null) elapsed += Math.min((timestamp - lastDraw) / 1000, 0.1)
      lastDraw = timestamp
      renderer?.draw(elapsed)
    }
    animationFrame = requestAnimationFrame(draw)
  }

  function updateAnimation() {
    if (!renderer || !element.clientWidth || document.hidden || reducedMotion.matches) {
      stopAnimation()
      return
    }
    animationFrame ??= requestAnimationFrame(draw)
  }

  function resize() {
    const size = Math.round(element.clientWidth * Math.min(window.devicePixelRatio, 1.5))
    if (!size) {
      stopAnimation()
      return
    }
    if (!initialized) {
      initialized = true
      renderer = createHomeOrbRenderer(element)
    }
    if (!renderer) return

    renderer.resize(size)
    renderer.draw(elapsed)
    rendered.value = true
    updateAnimation()
  }

  element.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    stopAnimation()
    renderer?.dispose()
    renderer = null
    rendered.value = false
  }, { signal })
  element.addEventListener('webglcontextrestored', () => {
    initialized = false
    resize()
  }, { signal })
  document.addEventListener('visibilitychange', updateAnimation, { signal })
  reducedMotion.addEventListener('change', updateAnimation, { signal })
  window.addEventListener('resize', resize, { signal })

  const observer = new ResizeObserver(resize)
  observer.observe(element)
  cleanup = () => {
    stopAnimation()
    observer.disconnect()
    listeners.abort()
    renderer?.dispose()
  }
})

onBeforeUnmount(() => cleanup?.())
</script>

<template>
  <span class="home-orb" aria-hidden="true">
    <span v-if="!rendered" class="home-orb-fallback"></span>
    <canvas
      ref="orbCanvas"
      class="home-orb-canvas"
      :class="{ 'is-rendered': rendered }"
      :style="{ width: canvasSize, height: canvasSize }"
      width="1"
      height="1"
    ></canvas>
  </span>
</template>

<style scoped>
.home-orb { position: relative; isolation: isolate; display: block; aspect-ratio: 1; pointer-events: none; }
.home-orb::before {
  position: absolute;
  z-index: -1;
  inset: -14%;
  background: radial-gradient(circle, #4f6e343b 16%, transparent 69%);
  content: '';
}
.home-orb-fallback {
  position: absolute;
  inset: 2%;
  border-radius: 50%;
  background:
    radial-gradient(circle at 63% 34%, #f2f0e6b8 0 1px, transparent 3px),
    radial-gradient(circle at 29% 53%, #f2f0e66b 0 1px, transparent 3px),
    radial-gradient(circle at 78% 68%, #bbff59c4 0 1px, transparent 4px),
    radial-gradient(ellipse at 78% 81%, #94c74faa, transparent 25%),
    radial-gradient(ellipse at 21% 26%, #647a4561, transparent 28%),
    radial-gradient(circle, #0a0d0a 53%, #212a1d 81%, #4b5c3b);
}
.home-orb-fallback::after {
  position: absolute;
  inset: -14%;
  background:
    radial-gradient(circle at 81% 81%, #fbffe9 0 1px, #bbff59b3 2px, transparent 6px),
    radial-gradient(circle at 82% 18%, #f7ecff 0 1px, #c6a4f5b3 2px, transparent 6px),
    radial-gradient(circle at 12% 70%, #fff1e8 0 1px, #ff987eb3 2px, transparent 6px);
  content: '';
}
.home-orb-canvas {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  visibility: hidden;
}
.home-orb-canvas.is-rendered { visibility: visible; }
</style>
