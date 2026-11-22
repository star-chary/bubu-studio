<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const layer = ref<HTMLElement | null>(null)
const colors = ['#c0ff59', '#c6a4f5', '#ff987e', '#ffbd6a']
const particles = new Set<HTMLElement>()
let gsap: typeof import('gsap').gsap | undefined
let disposed = false
let lastX = Number.NaN
let lastY = Number.NaN
let colorIndex = 0

function removeParticle(particle: HTMLElement) {
  particles.delete(particle)
  particle.remove()
}

function onPointerMove(event: PointerEvent) {
  if (event.pointerType !== 'mouse' || !gsap || !layer.value) return
  if (Math.hypot(event.clientX - lastX, event.clientY - lastY) < 12) return
  lastX = event.clientX
  lastY = event.clientY

  if (particles.size >= 36) {
    const oldest = particles.values().next().value
    if (oldest) {
      gsap.killTweensOf(oldest)
      removeParticle(oldest)
    }
  }

  const particle = document.createElement('span')
  particle.className = 'home-cursor-pixel'
  particle.style.backgroundColor = colors[colorIndex++ % colors.length]!
  layer.value.appendChild(particle)
  particles.add(particle)
  gsap.set(particle, { x: event.clientX - 8, y: event.clientY - 4, scale: .85, opacity: .95 })
  gsap.to(particle, {
    y: '+=10',
    scale: .35,
    opacity: 0,
    duration: .8,
    ease: 'power2.in',
    onComplete: () => removeParticle(particle),
  })
}

onMounted(async () => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const module = await import('gsap')
  if (disposed) return
  gsap = module.gsap
  window.addEventListener('pointermove', onPointerMove, { passive: true })
})

onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('pointermove', onPointerMove)
  gsap?.killTweensOf([...particles])
  particles.forEach(removeParticle)
})
</script>

<template>
  <div ref="layer" class="home-cursor-trail" aria-hidden="true"></div>
</template>

<style>
.home-cursor-trail { position: fixed; z-index: 50; inset: 0; overflow: hidden; pointer-events: none; }
.home-cursor-pixel { position: absolute; top: 0; left: 0; width: 10px; height: 10px; border-radius: 1px; pointer-events: none; }
</style>
