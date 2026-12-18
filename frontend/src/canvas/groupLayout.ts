import type { GraphNode, Rect } from '@vue-flow/core'
import { getPreviewSize, MEDIA_NODE_HEADER_HEIGHT } from './media'
import { TEXT_NODE_HEIGHT, TEXT_NODE_WIDTH } from './textNode'

export function nodeRect(node: GraphNode): Rect {
  const size = node.type === 'text' ? { width: TEXT_NODE_WIDTH, height: TEXT_NODE_HEIGHT } : getPreviewSize(node.data)
  return { ...node.position, width: size.width, height: size.height + MEDIA_NODE_HEADER_HEIGHT }
}

export function bounds(rects: Rect[], padding = 0): Rect {
  const x = Math.min(...rects.map(r => r.x)) - padding
  const y = Math.min(...rects.map(r => r.y)) - padding
  return { x, y, width: Math.max(...rects.map(r => r.x + r.width)) + padding - x,
    height: Math.max(...rects.map(r => r.y + r.height)) + padding - y }
}

export const layouts = {
  grid: '整理节点', left: '左对齐', center: '水平居中', right: '右对齐',
  top: '顶部对齐', middle: '垂直居中', bottom: '底部对齐', x: '水平等间距', y: '垂直等间距',
}

export function arrange(nodes: GraphNode[], mode: keyof typeof layouts) {
  if (nodes.length < 2) return
  const items = nodes.map(node => ({ node, ...nodeRect(node) }))
  const box = bounds(items)
  if (mode === 'grid') {
    const cols = Math.ceil(Math.sqrt(items.length))
    items.sort((a, b) => a.y - b.y || a.x - b.x)
    let y = box.y
    for (let i = 0; i < items.length; i += cols) {
      const row = items.slice(i, i + cols).sort((a, b) => a.x - b.x)
      let x = box.x
      for (const item of row) {
        item.node.position = { x, y }
        x += item.width + 48
      }
      y += Math.max(...row.map(item => item.height)) + 48
    }
    return
  }
  if (mode === 'x' || mode === 'y') {
    const dim = mode === 'x' ? 'width' : 'height'
    const gap = Math.max(0, (box[dim] - items.reduce((sum, item) => sum + item[dim], 0)) / (items.length - 1))
    let cursor = box[mode]
    for (const item of items.sort((a, b) => a[mode] - b[mode])) {
      item.node.position = { ...item.node.position, [mode]: cursor }
      cursor += item[dim] + gap
    }
    return
  }
  for (const item of items) {
    const { x, y } = box
    const dx = box.width - item.width, dy = box.height - item.height
    item.node.position = {
      x: mode === 'left' ? x : mode === 'center' ? x + dx / 2 : mode === 'right' ? x + dx : item.x,
      y: mode === 'top' ? y : mode === 'middle' ? y + dy / 2 : mode === 'bottom' ? y + dy : item.y,
    }
  }
}
