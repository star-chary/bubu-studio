import type { Page } from '@playwright/test'
import type { SavedCanvas } from '../src/api/persistence'
import { expect, test } from './setup'

async function load(page: Page, withText = false) {
  const id = '33333333-3333-4333-8333-333333333333'
  const canvas: SavedCanvas = {
    id, title: '分镜', version: 1, tasks: [], results: [], assets: [], updatedAt: new Date().toISOString(),
    snapshot: { viewport: { x: 0, y: 0, zoom: 1 }, nodes: [240, 805, 2010].map((x, i) => ({
      id: '11111111-1111-4111-8111-00000000000' + i,
      position: { x, y: 265 + 65 * i }, data: { kind: 'image', name: '分镜 ' + i },
    })) },
  }
  if (withText) {
    canvas.snapshot.formatVersion = 2
    canvas.snapshot.nodes[0].data = { kind: 'text', name: '文案', text: '清晨' }
    canvas.snapshot.groups = ['文案组', '图片组'].map((name, i) => ({ id: '22222222-2222-4222-8222-22222222222' + i, name, color: 'gray' }))
    canvas.snapshot.nodes[0].groupId = canvas.snapshot.groups[0].id
    canvas.snapshot.nodes[1].groupId = canvas.snapshot.groups[1].id
  }
  await page.route('**/api/persistence/config', route => route.fulfill({ json: { enabled: true } }))
  await page.route('**/api/canvases**', route => {
    if (route.request().url().includes('/tasks')) return route.fulfill({ json: { tasks: [], hasMore: false } })
    if (route.request().method() === 'PUT') {
      canvas.snapshot = route.request().postDataJSON().snapshot
      return route.fulfill({ json: { version: ++canvas.version } })
    }
    return route.fulfill({ json: canvas })
  })
  await page.goto('/?canvas=' + id)
  await expect(page.locator('.vue-flow__node')).toHaveCount(3)
  return canvas
}
async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 8 })
  await page.mouse.up()
}
test('框选、成组、整理、跨刷新拖动与解组', async ({ page }, info) => {
  const canvas = await load(page)
  await drag(page, 185, 235, 750, 300)
  await expect(page.getByText('2 项')).toBeVisible()
  await page.keyboard.press('Control+g')
  const name = page.getByLabel('分组名称')
  await name.fill('第一场 · 清晨')
  await name.press('Enter')
  await page.getByRole('button', { name: '分组颜色', exact: true }).click()
  await page.getByRole('button', { name: '蓝色', exact: true }).click()
  await page.getByTitle('整理节点').click()
  await expect.poll(() => canvas.snapshot.groups?.[0]?.color).toBe('blue')
  expect(canvas.snapshot.formatVersion).toBe(2)
  expect(canvas.snapshot.nodes[1].position.y).toBe(265)
  expect(canvas.snapshot.nodes[2].groupId).toBeUndefined()
  await page.reload()
  const title = page.locator('.group-title')
  await expect(title).toContainText('第一场 · 清晨')
  const box = (await title.boundingBox())!
  await drag(page, box.x + 24, box.y + 12, 50, 65)
  await page.screenshot({ path: info.outputPath('group.png') })
  await expect.poll(() => canvas.snapshot.nodes[0].position.x).toBeCloseTo(290)
  expect(canvas.snapshot.nodes[1].position.y).toBeCloseTo(330)
  await page.keyboard.press('Control+Shift+g')
  await expect(title).toHaveCount(0)
  await expect.poll(() => canvas.snapshot.groups).toBeUndefined()
  expect(canvas.snapshot.formatVersion).toBe(2)
  expect(canvas.snapshot.nodes).toHaveLength(3)
})
test('缩览只绘制节点和视口，拖拽比例固定，滚轮缩放', async ({ page }) => {
  await load(page)
  const windowRect = page.locator('.map-window')
  await expect(page.locator('.canvas-minimap rect')).toHaveCount(4)
  // SVG 的外包框包含描边。按视口边线中心之间的距离换算画布像素。
  const box = await windowRect.evaluate(el => el.getBoundingClientRect().toJSON())
  await drag(page, Math.round(box.x) + 30, Math.round(box.y) + 12, 35, 4)
  const transform = () => page.locator('.vue-flow__transformationpane').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).e)
  await expect.poll(transform).toBeCloseTo(-35 * 1440 / box.width, 0)
  await windowRect.hover()
  await page.mouse.wheel(0, -240)
  await expect(page.getByLabel('当前缩放比例')).toHaveText('139%')
  await page.getByRole('button', { name: '显示画布缩览' }).click()
  await expect(windowRect).toHaveCount(0)
})
test('Shift 追加选择、批量移动、右键建组及移出', async ({ page }) => {
  await load(page)
  await page.mouse.click(330, 358)
  await page.keyboard.down('Shift')
  await page.mouse.click(925, 410)
  await page.keyboard.up('Shift')
  await expect(page.getByText('2 项')).toBeVisible()
  await drag(page, 330, 358, 48, 36)
  await expect.poll(async () => (await page.locator('.vue-flow__node').nth(1).boundingBox())?.x).toBeCloseTo(853, 0)
  await page.mouse.click(370, 390, { button: 'right' })
  await page.getByRole('menuitem', { name: '创建分组' }).click()
  await page.getByLabel('分组名称').press('Enter')
  await expect(page.locator('.group-title small')).toHaveText('2')
  await page.mouse.click(370, 390, { button: 'right' })
  await page.getByRole('menuitem', { name: '移出分组' }).click()
  await expect(page.locator('.group-title small')).toHaveText('1')
})
test('跨组选择文本，解组后连接仍保留', async ({ page }) => {
  const canvas = await load(page, true)
  await page.mouse.click(960, 410)
  await page.getByRole('button', { name: '文本', exact: true }).click()
  await page.getByRole('article', { name: '文案', exact: true }).locator('.selection-overlay').click()
  await page.getByRole('button', { name: '结束参考选择', exact: true }).click()
  await expect(page.locator('.vue-flow__edge')).toHaveCount(1)
  await page.getByTitle('文案组').click()
  await page.getByTitle('解除分组').click()
  await expect.poll(() => canvas.snapshot.groups?.length).toBe(1)
  await page.reload()
  await expect(page.locator('.vue-flow__edge')).toHaveCount(1)
})
test('空格临时抓手，松开后恢复框选，节点可拖入已有组', async ({ page }) => {
  await load(page)
  await page.keyboard.down('Space')
  await drag(page, 542, 180, 40, 20)
  await page.keyboard.up('Space')
  await expect(page.getByRole('button', { name: '选择工具' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await page.locator('.vue-flow__node').first().boundingBox())?.x).toBeCloseTo(280)
  await page.mouse.click(320, 380, { button: 'right' })
  await page.getByRole('menuitem', { name: '创建分组' }).click()
  await page.getByLabel('分组名称').press('Enter')
  await drag(page, 930, 428, -415, 0)
  await expect(page.locator('.group-title small')).toHaveText('2')
})

test.describe('触屏工具', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  test('手动切换框选并创建分组，缩览可以收起', async ({ page }, info) => {
    await load(page)
    await expect(page.getByRole('button', { name: '抓手工具' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '显示画布缩览' }).tap()
    await expect(page.locator('.canvas-minimap')).toBeVisible()
    await page.getByRole('button', { name: '选择工具' }).tap()
    for (let i = 0; i < 8; i++) await page.getByRole('button', { name: '缩小画布', exact: true }).tap()
    const client = await page.context().newCDPSession(page)
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 124, y: 212 }] })
    for (let i = 1; i <= 10; i++) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 124 + 25 * i, y: 212 + 29 * i }] })
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await client.detach()
    await expect(page.locator('.vue-flow__node.selected')).toHaveCount(2)
    await page.getByRole('button', { name: '分组', exact: true }).tap()
    await page.getByLabel('分组名称').press('Enter', { timeout: 2200 })
    await expect(page.locator('.group-title small')).toHaveText('2')
    await page.getByRole('button', { name: '显示画布缩览' }).tap()
    await expect(page.locator('.canvas-minimap')).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('mobile.png') })
  })
})
