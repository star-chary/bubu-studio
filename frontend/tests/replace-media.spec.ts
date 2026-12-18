import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { test, expect } from './setup'
import type { SavedCanvas, TaskInput } from '../src/api/persistence'
import type { StoredAsset } from '../src/api/assets'

const canvasID = '33333333-3333-4333-8333-333333333333'
const sourceID = '11111111-1111-4111-8111-111111111111'
const targetID = '22222222-2222-4222-8222-222222222222'
const generatedID = '44444444-4444-4444-8444-444444444444'
const image = readFileSync(fileURLToPath(new URL('./fixtures/sample-image.png', import.meta.url)))
const video = readFileSync(fileURLToPath(new URL('./fixtures/reference-video.mp4', import.meta.url)))
const audio = readFileSync(fileURLToPath(new URL('./fixtures/reference-audio.wav', import.meta.url)))
const article = (page: Page, name: string) => page.getByRole('article', { name, exact: true })
const editor = (page: Page) => page.getByRole('textbox', { name: '图片提示词' })

function makeAsset(nodeId: string, key: string, kind: StoredAsset['kind'] = 'images', source: StoredAsset['source'] = 'uploads'): StoredAsset {
  return { canvasId: canvasID, nodeId, key, url: `/api/assets/content?key=${encodeURIComponent(key)}`, kind, source,
    contentType: kind === 'images' ? 'image/png' : kind === 'videos' ? 'video/mp4' : 'audio/wav', bytes: image.length,
    media: { width: 960, height: 540, durationSeconds: 2, frameRate: 24, videoCodec: 'h264' }, videoReference: { eligible: true } }
}

function canvasForImage(): SavedCanvas {
  return { id: canvasID, version: 1, updatedAt: new Date().toISOString(), tasks: [], results: [],
    assets: [makeAsset(sourceID, 'old-image'), makeAsset(generatedID, 'generated-image', 'images', 'generated')],
    snapshot: { viewport: { x: 0, y: 0, zoom: 1 }, nodes: [
      { id: sourceID, position: { x: 40, y: 130 }, data: { kind: 'image', name: '原图.png', origin: 'upload' } },
      { id: targetID, position: { x: 680, y: 130 }, data: { kind: 'image', name: '创作节点', prompt: '参考 @原图.png', referenceIds: [sourceID], promptParts: [
        { type: 'text', text: '参考 ' }, { type: 'reference', nodeId: sourceID, kind: 'image', name: '原图.png' },
      ] } },
      { id: generatedID, position: { x: 40, y: 520 }, data: { kind: 'image', name: '生成结果', origin: 'generated' } },
    ] } }
}

async function setup(page: Page, canvas: SavedCanvas, options: { hold?: boolean; fail?: boolean; loseResponse?: boolean } = {}) {
  let calls = 0
  let generated: (TaskInput & { taskId: string }) | undefined
  let release = () => {}
  const pending = options.hold ? new Promise<void>((resolve) => { release = resolve }) : Promise.resolve()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/persistence/config', (route) => route.fulfill({ json: { enabled: true } }))
  await page.route('**/api/storage/config', (route) => route.fulfill({ json: { enabled: true, maxImageBytes: 20 << 20, maxVideoBytes: 200 << 20, maxAudioBytes: 15_000_000 } }))
  await page.route('**/api/assets/content?*', (route) => {
    const key = new URL(route.request().url()).searchParams.get('key') ?? ''
    const data = key.includes('video') ? video : key.includes('audio') ? audio : image
    return route.fulfill({ contentType: key.includes('video') ? 'video/mp4' : key.includes('audio') ? 'audio/wav' : 'image/png', body: data })
  })
  await page.route('**/api/assets?*', async (route) => {
    calls++
    const request = route.request()
    const params = new URL(request.url()).searchParams
    expect(params.get('canvasId')).toBe(canvasID)
    expect(params.get('nodeId')).toBe(sourceID)
    await pending
    if (options.fail) return route.fulfill({ status: 503, json: { error: { message: '模拟保存失败' } } })
    const original = canvas.assets.find((item) => item.nodeId === sourceID)!
    const key = original.kind === 'images' ? 'new-image' : original.kind === 'videos' ? 'new-video' : 'new-audio'
    const replacement = makeAsset(sourceID, key, original.kind)
    canvas.assets = [...canvas.assets.filter((item) => item.nodeId !== sourceID), replacement]
    if (options.loseResponse) return route.abort('failed')
    return route.fulfill({ status: 201, json: replacement })
  })
  await page.route('**/api/canvases**', (route) => {
    const request = route.request()
    if (new URL(request.url()).pathname.endsWith('/tasks')) return route.fulfill({ json: { tasks: [], hasMore: false } })
    if (request.method() === 'PUT') {
      const body = request.postDataJSON()
      if (body.version !== canvas.version) return route.fulfill({ status: 409, json: { error: { code: 'VERSION_CONFLICT', message: '版本冲突' } } })
      canvas.snapshot = body.snapshot
      canvas.version++
      return route.fulfill({ json: { version: canvas.version } })
    }
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/asset-copy')) {
      const id = new URL(request.url()).pathname.split('/').at(-2)!
      const node = canvas.snapshot.nodes.find((item) => item.id === id)
      const original = canvas.assets.find((item) => item.key === node?.data.copySourceKey)!
      const copied = makeAsset(id, `copy-${id}`, original.kind, original.source)
      canvas.assets.push(copied)
      return route.fulfill({ status: 201, json: copied })
    }
    return route.fulfill({ json: canvas })
  })
  await page.route('**/api/images/generations', (route) => {
    generated = route.request().postDataJSON()
    return route.fulfill({ status: 400, json: { error: { message: '测试中未调用模型' } } })
  })
  await page.goto(`/?canvas=${canvasID}`)
  await expect(page.locator('.canvas-page')).toHaveAttribute('data-save-state', 'saved')
  return { canvas, release, errors, calls: () => calls, generated: () => generated }
}

async function choose(page: Page, nodeName: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  const node = article(page, nodeName)
  await node.click({ position: { x: 80, y: 80 } })
  const chooser = page.waitForEvent('filechooser')
  await node.getByRole('button', { name: '替换素材' }).click()
  await (await chooser).setFiles(file)
}

test('替换已引用的上传图片，保留标签和连线，生成请求及刷新使用新素材', async ({ page }, info) => {
  const db = await setup(page, canvasForImage(), { hold: true })
  await expect(article(page, '原图.png').getByRole('img')).toBeVisible()
  await article(page, '生成结果').click({ position: { x: 80, y: 80 } })
  await expect(article(page, '生成结果').getByRole('button', { name: '替换素材' })).toHaveCount(0)
  await article(page, '原图.png').click({ position: { x: 80, y: 80 } })
  await expect(article(page, '原图.png').getByRole('button', { name: '替换素材' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('replacement-button.png') })
  await choose(page, '原图.png', { name: '新图.png', mimeType: 'image/png', buffer: image })
  await expect.poll(db.calls).toBe(1)
  await expect(article(page, '原图.png')).toContainText('替换中')
  await article(page, '创作节点').click({ position: { x: 80, y: 80 } })
  await expect(page.getByRole('button', { name: '生成图片', exact: true })).toBeDisabled()
  const chip = editor(page).locator('[data-prompt-reference]')
  await expect(chip).toHaveAttribute('data-node-id', sourceID)
  await expect(chip).not.toHaveClass(/is-invalid/)
  await expect(page.locator('.vue-flow__edge')).toHaveCount(1)
  db.release()
  await expect(article(page, '新图.png').getByRole('img')).toHaveAttribute('src', /^blob:/)
  await expect(page.getByRole('button', { name: '生成图片', exact: true })).toBeEnabled()
  await expect(chip).toHaveAttribute('data-node-id', sourceID)
  await expect(chip).not.toHaveClass(/is-invalid/)
  await page.screenshot({ path: info.outputPath('replacement-reference.png') })
  await page.getByRole('button', { name: '生成图片', exact: true }).click()
  await expect.poll(() => db.generated()?.referenceKeys).toEqual(['new-image'])
  expect(db.generated()?.promptParts?.find((part) => part.type === 'reference')).toMatchObject({ nodeId: sourceID })
  await expect(page.locator('.canvas-page')).toHaveAttribute('data-save-state', 'saved')
  await page.reload()
  await expect(article(page, '新图.png').getByRole('img')).toHaveAttribute('src', /new-image/)
  await article(page, '创作节点').click({ position: { x: 80, y: 80 } })
  await expect(editor(page).locator('[data-prompt-reference]')).toHaveAttribute('data-node-id', sourceID)
  await expect(page.locator('.vue-flow__edge')).toHaveCount(1)
  expect(db.canvas.snapshot.nodes.find((node) => node.id === targetID)?.data.referenceIds).toEqual([sourceID])
  expect(db.errors).toEqual([])
})

test('类型不符或上传失败时保留原素材和引用', async ({ page }) => {
  const db = await setup(page, canvasForImage(), { fail: true })
  await choose(page, '原图.png', { name: '错误视频.mp4', mimeType: 'video/mp4', buffer: video })
  await expect(page.getByRole('alert')).toContainText('同类型图片')
  expect(db.calls()).toBe(0)
  await choose(page, '原图.png', { name: '新图.png', mimeType: 'image/png', buffer: image })
  await expect(page.getByRole('alert')).toContainText('模拟保存失败')
  await expect(article(page, '原图.png').getByRole('img')).toHaveAttribute('src', /old-image/)
  await article(page, '创作节点').click({ position: { x: 80, y: 80 } })
  await expect(editor(page).locator('[data-prompt-reference]')).not.toHaveClass(/is-invalid/)
  await expect(page.locator('.vue-flow__edge')).toHaveCount(1)
  await page.reload()
  await expect(article(page, '原图.png').getByRole('img')).toHaveAttribute('src', /old-image/)
  expect(db.canvas.assets.find((asset) => asset.nodeId === sourceID)?.key).toBe('old-image')
  expect(db.errors).toEqual([])
})

test('上传响应丢失时暂停使用该参考，刷新后恢复已保存的素材', async ({ page }) => {
  const db = await setup(page, canvasForImage(), { loseResponse: true })
  await choose(page, '原图.png', { name: '新图.png', mimeType: 'image/png', buffer: image })
  await expect(page.getByText('替换结果暂时无法确认，请刷新画布核对后再重试。')).toBeVisible()
  await expect(article(page, '原图.png')).toContainText('结果待确认，请刷新画布')
  await article(page, '创作节点').click({ position: { x: 80, y: 80 } })
  await expect(page.getByRole('button', { name: '生成图片', exact: true })).toBeDisabled()
  await expect(editor(page).locator('[data-prompt-reference]')).not.toHaveClass(/is-invalid/)
  expect(db.calls()).toBe(1)
  await page.reload()
  await expect(article(page, '原图.png').getByRole('img')).toHaveAttribute('src', /new-image/)
  await article(page, '创作节点').click({ position: { x: 80, y: 80 } })
  await expect(page.getByRole('button', { name: '生成图片', exact: true })).toBeEnabled()
  await expect(editor(page).locator('[data-prompt-reference]')).toHaveAttribute('data-node-id', sourceID)
  expect(db.calls()).toBe(1)
})

test('替换期间复制节点，副本不会继承临时替换状态', async ({ page }) => {
  const db = await setup(page, canvasForImage(), { hold: true })
  await choose(page, '原图.png', { name: '新图.png', mimeType: 'image/png', buffer: image })
  await expect.poll(db.calls).toBe(1)
  await article(page, '原图.png').click({ button: 'right', position: { x: 80, y: 80 } })
  await page.getByRole('menuitem', { name: '复制', exact: true }).click()
  await page.mouse.click(600, 650, { button: 'right' })
  await page.getByRole('menuitem', { name: '粘贴', exact: true }).click()
  const copy = article(page, '原图.png 副本')
  await expect(copy.getByRole('img')).toBeVisible()
  await expect(copy).not.toContainText('替换中')
  await copy.click({ position: { x: 80, y: 80 } })
  await expect(copy.getByRole('button', { name: '替换素材' })).toBeEnabled()
  db.release()
  await expect(article(page, '新图.png')).toBeVisible()
})

for (const item of [
  { kind: 'video' as const, stored: 'videos' as const, original: '原视频.mp4', replacement: '新视频.mp4', mime: 'video/mp4', bytes: video },
  { kind: 'audio' as const, stored: 'audios' as const, original: '原音频.wav', replacement: '新音频.wav', mime: 'audio/wav', bytes: audio },
]) {
  test(`已上传的${item.kind === 'video' ? '视频' : '音频'}可以同类型替换并刷新恢复`, async ({ page }) => {
    const canvas = canvasForImage()
    canvas.snapshot.nodes = [{ id: sourceID, position: { x: 40, y: 130 }, data: { kind: item.kind, name: item.original, origin: 'upload' } }]
    canvas.assets = [makeAsset(sourceID, `old-${item.kind}`, item.stored)]
    const db = await setup(page, canvas)
    await expect(article(page, item.original)).not.toContainText('正在读取')
    await choose(page, item.original, { name: item.replacement, mimeType: item.mime, buffer: item.bytes })
    await expect(article(page, item.replacement)).toBeVisible()
    await expect(page.locator('.canvas-page')).toHaveAttribute('data-save-state', 'saved')
    await page.reload()
    await expect(article(page, item.replacement)).toBeVisible()
    expect(db.canvas.assets.find((asset) => asset.nodeId === sourceID)?.key).toBe(`new-${item.kind}`)
    expect(db.errors).toEqual([])
  })
}

test('临时画布的上传节点也能本地替换', async ({ page }) => {
  await page.goto(`/?temporary=${canvasID}`)
  await page.mouse.click(100, 150, { button: 'right' })
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: '上传', exact: true }).click()
  await (await chooser).setFiles({ name: '临时原图.png', mimeType: 'image/png', buffer: image })
  await expect(article(page, '临时原图.png').getByRole('img')).toBeVisible()
  await choose(page, '临时原图.png', { name: '临时新图.png', mimeType: 'image/png', buffer: image })
  await expect(article(page, '临时新图.png').getByRole('img')).toHaveAttribute('src', /^blob:/)
  await expect(page.getByRole('article')).toHaveCount(1)
})

test.describe('触屏操作', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  test('选中上传节点后可点击右上角替换', async ({ page }, info) => {
    const canvas = canvasForImage()
    canvas.snapshot.viewport = { x: 20, y: 35, zoom: 0.6 }
    canvas.snapshot.nodes = [canvas.snapshot.nodes[0]!]
    canvas.assets = [canvas.assets[0]!]
    await setup(page, canvas)
    const node = article(page, '原图.png')
    await node.tap({ position: { x: 80, y: 80 } })
    const button = node.getByRole('button', { name: '替换素材' })
    await expect(button).toBeVisible()
    expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(43)
    await page.screenshot({ path: info.outputPath('replacement-mobile.png') })
    const chooser = page.waitForEvent('filechooser')
    await button.tap()
    await (await chooser).setFiles({ name: '手机新图.png', mimeType: 'image/png', buffer: image })
    await expect(article(page, '手机新图.png')).toBeVisible()
  })
})
