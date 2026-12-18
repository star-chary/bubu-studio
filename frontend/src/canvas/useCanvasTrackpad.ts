import { watch, type Ref } from 'vue'
import { useVueFlow } from '@vue-flow/core'
import { MAX_ZOOM, MIN_ZOOM } from './viewport'

// A fast swipe can grow to mouse-wheel-sized deltas. Keep panning through
// the accelerated and inertial parts of the same gesture.
const PAN_GAP_MS = 180
const WHEEL_STEP_PX = 80

export function useCanvasTrackpad(flowId: string, hand: Ref<boolean>) {
  const { viewport, setViewport, screenToFlowCoordinate } = useVueFlow(flowId)
  let lastPan = -Infinity
  watch(hand, () => { lastPan = -Infinity })

  function wheel(event: WheelEvent) {
    if (hand.value || event.defaultPrevented || event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return
    if (event.target instanceof Element && event.target.closest('.nowheel, input, textarea, select, [contenteditable]')) return
    const { deltaX, deltaY, timeStamp } = event
    if (!deltaX && !deltaY) return

    const view = viewport.value
    // Desktop pinch events carry Ctrl. Anchor the zoom at the cursor even
    // when the recognizer switches directly from a two-finger pan to pinch.
    if (event.ctrlKey) {
      lastPan = -Infinity
      event.preventDefault()
      event.stopPropagation()
      const anchor = screenToFlowCoordinate({ x: event.clientX, y: event.clientY })
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.zoom * Math.exp(-deltaY / 100)))
      void setViewport({
        x: view.x + anchor.x * (view.zoom - zoom),
        y: view.y + anchor.y * (view.zoom - zoom),
        zoom,
      })
      return
    }

    // WheelEvent has no standard device type. Leave isolated, coarse vertical
    // steps to Vue Flow's existing mouse-wheel zoom.
    const fine = deltaX !== 0 || Math.abs(deltaY) < WHEEL_STEP_PX || !Number.isInteger(deltaY)
    if (!fine && timeStamp - lastPan > PAN_GAP_MS) return
    lastPan = timeStamp
    event.preventDefault()
    event.stopPropagation()
    void setViewport({ x: view.x - deltaX, y: view.y - deltaY, zoom: view.zoom })
  }

  return wheel
}
