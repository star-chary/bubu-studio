import { computed, onBeforeUnmount, onMounted, shallowRef, watch, type Ref } from 'vue'
import { useVueFlow, type GraphNode, type NodeDragEvent, type Rect } from '@vue-flow/core'
import type { CanvasGroup } from '../api/persistence'
import { MEDIA_NODE_HEADER_HEIGHT } from './media'
import { bounds, nodeRect } from './groupLayout'

export function useCanvasGroups(flowId: string, groups: Ref<CanvasGroup[]>, membership: Ref<Record<string, string>>,
  enabled: Ref<boolean>, closeTools: () => void) {
  const { nodes, getSelectedNodes, viewport, screenToFlowCoordinate, multiSelectionActive } = useVueFlow(flowId)
  const activeId = shallowRef('')
  const editing = shallowRef('')
  const targetId = shallowRef('')
  const tool = shallowRef<'select' | 'hand'>(matchMedia('(pointer: coarse)').matches ? 'hand' : 'select')
  const space = shallowRef(false)
  const hand = computed(() => !enabled.value || space.value || tool.value === 'hand')
  const frames = computed(() => {
    const members = new Map<string, GraphNode[]>()
    for (const node of nodes.value) {
      const id = membership.value[node.id]
      if (!id) continue
      if (!members.has(id)) members.set(id, [])
      members.get(id)!.push(node)
    }
    return groups.value.flatMap(group => {
      const list = members.get(group.id)
      return list?.length ? [{ group, members: list, box: bounds(list.map(nodeRect), 32) }] : []
    })
  })
  const active = computed(() => frames.value.find(f => f.group.id === activeId.value))
  const selection = computed(() => active.value?.members ?? getSelectedNodes.value)
  const selectionBox = computed(() => active.value?.box ?? (selection.value.length > 1 ? bounds(selection.value.map(nodeRect), 12) : null))
  const marquee = shallowRef<Rect>()
  function select(ids: Set<string>) {
    for (const n of nodes.value) n.selected = ids.has(n.id)
  }
  function clear() {
    closeTools()
    activeId.value = ''
    select(new Set())
  }
  function activate(id: string) {
    clear()
    activeId.value = id
  }
  function assign(id: string, members = selection.value) {
    for (const node of members) {
      if (id) membership.value[node.id] = id
      else delete membership.value[node.id]
    }
    clear()
  }
  function create() {
    if (!selection.value.length || active.value) return
    let index = 1
    while (groups.value.some(g => g.name === '分组 ' + index)) index++
    const id = crypto.randomUUID()
    groups.value.push({ id, name: '分组 ' + index, color: 'gray' })
    assign(id)
    activeId.value = id
    editing.value = id
  }
  function rename(name: string) {
    const group = groups.value.find(g => g.id === editing.value)
    if (group && name.trim()) group.name = name.trim().slice(0, 80)
    editing.value = ''
  }
  let boxStart: { id: number; x: number; y: number; previous: Set<string>; append: boolean } | undefined
  let groupStart: { id: number; x: number; y: number; items: { node: GraphNode; x: number; y: number }[] } | undefined
  let blockClick = false
  function pointerDown(e: PointerEvent) {
    blockClick = false
    if (!enabled.value || !(e.target instanceof Element) || e.button !== 0) return
    if (!e.isPrimary) { cancel(); return }
    if (e.pointerType === 'touch' && !hand.value && e.target.closest('.vue-flow__node')) {
      multiSelectionActive.value = true
      closeTools()
    }
    if (e.target.closest('.vue-flow__node, .vue-flow__pane')) activeId.value = ''
    if (!e.target.matches('.vue-flow__pane') || hand.value) return
    const append = e.shiftKey || e.pointerType === 'touch'
    boxStart = { id: e.pointerId, x: e.clientX, y: e.clientY, append, previous: new Set(getSelectedNodes.value.map(n => n.id)) }
    e.target.setPointerCapture(e.pointerId)
  }
  function groupDown(e: PointerEvent, id: string) {
    if (!enabled.value || e.button || !e.isPrimary || hand.value) return
    activate(id)
    const label = e.currentTarget as Element
    label.setPointerCapture(e.pointerId)
    groupStart = { id: e.pointerId, x: e.clientX, y: e.clientY, items: selection.value.map(node => ({ node, ...node.position })) }
  }
  function pointerMove(e: PointerEvent) {
    if (groupStart?.id === e.pointerId) {
      const dx = (e.clientX - groupStart.x) / viewport.value.zoom
      const dy = (e.clientY - groupStart.y) / viewport.value.zoom
      for (const item of groupStart.items) item.node.position = { x: item.x + dx, y: item.y + dy }
      return
    }
    const start = boxStart
    if (!start || start.id !== e.pointerId) return
    const width = Math.abs(start.x - e.clientX), height = Math.abs(start.y - e.clientY)
    if (!marquee.value && width + height < 5) return
    closeTools()
    const x = Math.min(start.x, e.clientX), y = Math.min(start.y, e.clientY)
    marquee.value = { x, y, width, height }
    const a = screenToFlowCoordinate({ x, y }), b = screenToFlowCoordinate({ x: x + width, y: y + height })
    const ids = new Set(start.append ? start.previous : [])
    for (const n of nodes.value) {
      const r = nodeRect(n)
      if (r.x < b.x && r.x + r.width > a.x && r.y + MEDIA_NODE_HEADER_HEIGHT < b.y && r.y + r.height > a.y) ids.add(n.id)
    }
    select(ids)
  }
  function pointerUp(e: PointerEvent) {
    if (e.pointerType === 'touch') multiSelectionActive.value = false
    if (boxStart?.id === e.pointerId) {
      blockClick = !!marquee.value
      boxStart = undefined
      marquee.value = undefined
    }
    if (groupStart?.id === e.pointerId) groupStart = undefined
  }
  function cancel() {
    multiSelectionActive.value = false
    if (boxStart && marquee.value) blockClick = true
    if (boxStart) select(boxStart.previous)
    if (groupStart) for (const item of groupStart.items) item.node.position = { x: item.x, y: item.y }
    boxStart = groupStart = undefined
    marquee.value = undefined
    targetId.value = ''
  }
  function captureClick(e: MouseEvent) {
    if (!(e.target instanceof Element) || !e.target.matches('.vue-flow__pane')) return
    if (blockClick) {
      e.stopPropagation()
      blockClick = false
      return
    }
    if (!enabled.value || e.button !== 0) return
    // Keep group backgrounds transparent to dragging. Only hit-test a completed
    // pane click, in reverse paint order when two groups overlap.
    const { x, y } = screenToFlowCoordinate({ x: e.clientX, y: e.clientY })
    for (let i = frames.value.length - 1; i >= 0; i--) {
      const { box, group } = frames.value[i]
      if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) {
        activate(group.id)
        return
      }
    }
  }
  function dragOver({ node, nodes: moving }: NodeDragEvent) {
    if (!node || !enabled.value) return
    const rect = nodeRect(node)
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
    const sources = new Set(moving.map(n => membership.value[n.id]))
    targetId.value = frames.value.find(({ group, box }) => !sources.has(group.id) &&
      x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height)?.group.id ?? ''
  }
  function drop(e: NodeDragEvent) {
    if (targetId.value && enabled.value) assign(targetId.value, e.nodes)
    targetId.value = ''
  }
  function keydown(e: KeyboardEvent) {
    if (!enabled.value || e.isComposing || e.defaultPrevented || e.altKey || document.querySelector('dialog[open]') ||
      (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable], [role="textbox"], [role="dialog"]'))) return
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyG') {
      e.preventDefault()
      if (e.repeat) return
      if (e.shiftKey && active.value) assign('')
      else if (!e.shiftKey) create()
    } else if (!e.ctrlKey && !e.metaKey) {
      if (e.code === 'Space' && !(e.target instanceof Element && e.target.closest('button, a'))) {
        e.preventDefault()
        space.value = true
      }
      if (e.code === 'KeyV') tool.value = 'select'
      if (e.code === 'KeyH') tool.value = 'hand'
      if (e.key === 'Escape') {
        if (boxStart || groupStart) cancel()
        else clear()
      }
    }
  }
  function keyup(e: KeyboardEvent) { if (e.code === 'Space') space.value = false }
  function reset() { space.value = false; cancel() }
  watch(enabled, value => { if (!value) { reset(); activeId.value = ''; select(new Set()) } })
  onMounted(() => {
    document.addEventListener('keydown', keydown)
    document.addEventListener('keyup', keyup)
    window.addEventListener('blur', reset)
  })
  onBeforeUnmount(() => {
    document.removeEventListener('keydown', keydown)
    document.removeEventListener('keyup', keyup)
    window.removeEventListener('blur', reset)
  })
  return { tool, hand, frames, active, activeId, targetId, editing, selection, selectionBox, marquee, create, activate,
    assign, rename, pointerDown, pointerMove, pointerUp, groupDown, captureClick, cancel, dragOver, drop }
}
