import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect } from './setup'
import type { GenerationTask, SavedCanvas, TaskInput } from '../src/api/persistence'

const canvasID = '11111111-1111-4111-8111-111111111111'
const targetID = '22222222-2222-4222-8222-222222222222'
const sourceID = '33333333-3333-4333-8333-333333333333'
const imageID = '44444444-4444-4444-8444-444444444444'
const editor = (page: Page) => page.getByRole('textbox', { name: '视频提示词', exact: true })
const generate = (page: Page) => page.getByRole('button', { name: '生成视频', exact: true })

async function setup(page: Page, reference?: 'image' | 'audio' | 'video' | 'mixed', videoSeconds = 2, linked = true, videoSize = { width: 854, height: 480 }, imageBytes?: number) {
  const png = readFileSync(new URL('./fixtures/sample-image.png', import.meta.url))
  const mp4 = readFileSync(new URL('./fixtures/reference-video.mp4', import.meta.url))
  const canvas: SavedCanvas = { id: canvasID, version: 1, updatedAt: new Date().toISOString(), assets: [], tasks: [], results: [], snapshot: {
    viewport: { x: 0, y: 0, zoom: 1 }, nodes: [{ id: targetID, position: { x: 80, y: 130 }, data: {
      kind: 'video', name: '中转站视频', prompt: '', videoMode: 'reference', referenceIds: reference && linked ? [sourceID] : [],
      modelSelection: { provider: 'apimart', modelId: 'seedance-2.0', parameters: { size: '16:9', resolution: '720p', duration: 5, generate_audio: false, seed: 42 } },
    } }],
  } }
  if (reference) {
    const video = reference === 'video' || reference === 'mixed'
    canvas.snapshot.nodes.push({ id: sourceID, position: { x: 800, y: 130 }, data: { kind: video ? 'video' : reference, name: video ? '参考视频' : '参考图片', origin: 'upload' } })
    canvas.assets.push({ key: 'source', url: '/api/assets/content?key=source', canvasId: canvasID, nodeId: sourceID, kind: reference === 'image' ? 'images' : video ? 'videos' : 'audios', source: 'uploads', contentType: reference === 'image' ? 'image/png' : video ? 'video/mp4' : 'audio/wav', bytes: video ? mp4.length : (imageBytes ?? png.length), media: reference === 'image' ? { width: 960, height: 540 } : video ? { ...videoSize, durationSeconds: videoSeconds, frameRate: 24, videoCodec: 'h264' } : { durationSeconds: 2 }, videoReference: { eligible: true } })
    if (reference === 'mixed') {
      canvas.snapshot.nodes.push({ id: imageID, position: { x: 800, y: 450 }, data: { kind: 'image', name: '人物图片', origin: 'upload' } })
      canvas.assets.push({ key: 'person', url: '/api/assets/content?key=person', canvasId: canvasID, nodeId: imageID, kind: 'images', source: 'uploads', contentType: 'image/png', bytes: png.length, media: { width: 960, height: 540 }, videoReference: { eligible: true } })
    }
  }
  const submissions: TaskInput[] = []
  const quoteInputs: TaskInput[] = []
  let quotes = 0
  await page.route('**/api/credits', (route) => route.fulfill({ json: { available: 200, reserved: 0 } }))
  await page.route('**/api/credits/quote', (route) => { const input = route.request().postDataJSON(); quotes++; quoteInputs.push(input); return route.fulfill({ json: { points: input.model === 'muse-video-ext' ? 6 : 124, priceVersion: 'apimart-test-v1' } }) })
  await page.route('**/api/persistence/config', (route) => route.fulfill({ json: { enabled: true } }))
  await page.route('**/api/assets/content?*', (route) => { const video = route.request().url().includes('key=output') || ((reference === 'video' || reference === 'mixed') && route.request().url().includes('key=source')); return route.fulfill({ body: video ? mp4 : png, contentType: video ? 'video/mp4' : 'image/png' }) })
  await page.route('**/api/canvases**', (route) => {
    if (route.request().url().includes('/tasks')) return route.fulfill({ json: { tasks: canvas.tasks, hasMore: false } })
    if (route.request().method() === 'PUT') {
      canvas.snapshot = route.request().postDataJSON().snapshot
      return route.fulfill({ json: { version: ++canvas.version } })
    }
    return route.fulfill({ json: canvas })
  })
  await page.route('**/api/videos/generations', async (route) => {
    const { taskId, ...input } = route.request().postDataJSON()
    submissions.push(input)
    const now = new Date().toISOString()
    const task: GenerationTask = { id: taskId, kind: 'video', input, status: 'queued', createdAt: now, updatedAt: now }
    await route.fulfill({ status: 202, json: task })
    const asset = { key: 'output', url: '/api/assets/content?key=output', canvasId: canvasID, nodeId: targetID, kind: 'videos' as const, source: 'generated' as const, contentType: 'video/mp4', bytes: mp4.length, media: { width: 960, height: 540, durationSeconds: 2 } }
    task.status = 'succeeded'
    task.updatedAt = new Date(Date.now() + 100).toISOString()
    task.result = { model: input.model, url: asset.url, asset, durationSeconds: 2 }
    canvas.assets.push(asset)
    canvas.tasks = [task]; canvas.results = [task]
  })
  await page.goto(`/?canvas=${canvasID}`)
  await expect(page.getByLabel('画布保存状态')).toHaveText('画布已保存')
  await page.getByRole('article', { name: '中转站视频', exact: true }).click({ position: { x: 60, y: 70 } })
  return { canvas, submissions, quoteInputs, quotes: () => quotes }
}

test('APIMart 文生视频按固定报价提交，结果回填并在刷新后恢复', async ({ page }, info) => {
  const state = await setup(page)
  await page.getByRole('button', { name: /^选择视频生成类型/ }).click()
  const modes = page.getByRole('listbox', { name: '视频生成模式' })
  await expect(modes.getByRole('option', { name: /^文生视频/ })).toBeEnabled()
  await expect(modes.getByRole('option', { name: /^全能参考/ })).toBeEnabled()
  await modes.getByRole('option', { name: /^文生视频/ }).click()
  await expect(generate(page)).toBeDisabled()
  await editor(page).fill('A paper boat moves slowly on calm water.')
  await expect(generate(page)).toBeEnabled()
  await expect(page.locator('.credit-cost-trigger')).toHaveText('124')
  await generate(page).click()
  const target = page.getByRole('article', { name: '中转站视频', exact: true })
  await expect(target.locator('video')).toHaveJSProperty('readyState', 4)
  expect(state.submissions).toHaveLength(1)
  expect(state.submissions[0]).toMatchObject({ provider: 'apimart', model: 'seedance-2.0', mode: 'text', ratio: '16:9', resolution: '720p', duration: 5, generateAudio: false, acceptedPoints: 124, priceVersion: 'apimart-test-v1' })
  expect(state.submissions[0]).not.toHaveProperty('references')
  expect(state.submissions[0]).not.toHaveProperty('seed')
  expect(state.quotes()).toBeGreaterThan(0)
  await page.mouse.click(700, 100)
  await target.getByRole('button', { name: '播放视频', exact: true }).click()
  await expect.poll(() => target.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByLabel('画布保存状态')).toHaveText('画布已保存')
  await page.reload()
  await expect(target.locator('video')).toHaveJSProperty('readyState', 4)
  await target.click({ position: { x: 60, y: 70 } })
  await expect(editor(page)).toHaveText('A paper boat moves slowly on calm water.')
  await expect(page.getByRole('button', { name: /^选择视频生成类型，当前文生视频/ })).toBeVisible()
  expect(state.canvas.snapshot.nodes[0]!.data.modelSelection!.parameters.seed).toBe(42)
  expect(state.submissions).toHaveLength(1)
  await page.screenshot({ path: info.outputPath('apimart-video-restored.png') })
})

test('APIMart 全能参考提交已保存图片，切换文生保留参考草稿，切换已接入型号保留兼容功能', async ({ page }) => {
  const state = await setup(page, 'image')
  await expect(page.getByRole('article', { name: '参考图片', exact: true })).not.toContainText('读取中')
  await expect(generate(page)).toBeDisabled()
  await editor(page).fill('Keep the colors of the reference image and animate the shapes slowly.')
  await expect(generate(page)).toBeEnabled()
  await page.getByRole('button', { name: /^选择视频生成类型/ }).click()
  await page.getByRole('option', { name: /^文生视频/ }).click()
  await expect(page.getByLabel('已连接但本次不使用的参考素材')).toBeVisible()
  expect(state.canvas.snapshot.nodes[0]!.data.referenceIds).toEqual([sourceID])
  await page.getByRole('button', { name: /^选择视频生成类型/ }).click()
  await page.getByRole('option', { name: /^全能参考/ }).click()
  await generate(page).click()
  await expect.poll(() => state.submissions.length).toBe(1)
  expect(state.submissions[0]).toMatchObject({ provider: 'apimart', mode: 'reference', references: [{ nodeId: sourceID, assetKey: 'source', kind: 'image' }] })
  expect(state.quotes()).toBeGreaterThan(0)
  await expect(page.getByRole('article', { name: '中转站视频', exact: true }).locator('video')).toHaveJSProperty('readyState', 4)
  await page.getByRole('button', { name: /^选择视频模型/ }).click()
  await page.getByRole('option', { name: 'Kling 4.0（APIMart）', exact: true }).click()
  await expect(page.getByRole('button', { name: /^选择视频生成类型，当前全能参考/ })).toBeVisible()
  await expect(generate(page)).toBeEnabled()
})

test('APIMart 音频参考仍不能绕过当前限制', async ({ page }) => {
  const state = await setup(page, 'audio')
  await editor(page).fill('Animate the scene.')
  await expect(page.getByText(/当前不支持音频参考/)).toBeVisible()
  await expect(generate(page)).toBeDisabled()
  expect(state.submissions).toHaveLength(0)
  expect(state.quotes()).toBe(0)
})

for (const [name, model] of [['Seedance 2.0', 'seedance-2.0'], ['Seedance 2.0 Fast', 'seedance-2.0-fast']]) test(`${name} 使用已保存视频参考并按报价提交`, async ({ page }) => {
  const state = await setup(page, 'video', 2, false)
  if (model === 'seedance-2.0-fast') await chooseModel(page, name!)
  await editor(page).fill('Reference the motion in the video.')
  await page.getByRole('button', { name: '参考', exact: true }).click()
  await page.getByRole('article', { name: '参考视频', exact: true }).click({ position: { x: 70, y: 60 } })
  await expect(page.getByRole('dialog').locator('.reference-index')).toContainText('视频1')
  await page.keyboard.press('Escape')
  await expect(generate(page)).toBeEnabled()
  await generate(page).click()
  await expect.poll(() => state.submissions.length).toBe(1)
  expect(state.submissions[0]).toMatchObject({ provider: 'apimart', model, mode: 'reference', references: [{ nodeId: sourceID, assetKey: 'source', kind: 'video' }], acceptedPoints: 124, priceVersion: 'apimart-test-v1' })
  await expect(page.getByRole('article', { name: '中转站视频', exact: true }).locator('video')).toHaveJSProperty('readyState', 4)
  await chooseModel(page, 'Kling 4.0')
  await expect(page.getByText(/当前不支持视频参考/)).toBeVisible()
  await expect(generate(page)).toBeDisabled()
})

test('Seedance 视频参考超出总时长时不请求报价或生成', async ({ page }) => {
  const state = await setup(page, 'video', 16)
  await editor(page).fill('Reference the motion in the video.')
  await expect(page.getByText(/参考视频总时长不能超过 15 秒/)).toBeVisible()
  await expect(generate(page)).toBeDisabled()
  expect(state.quotes()).toBe(0)
  expect(state.submissions).toHaveLength(0)
})

async function chooseModel(page: Page, name: string) {
  await page.getByRole('button', { name: /^选择视频模型/ }).click()
  await page.getByRole('option', { name: `${name}（APIMart）`, exact: true }).click()
}
async function chooseMode(page: Page, name: string) {
  await page.getByRole('button', { name: /^选择视频生成类型/ }).click()
  await page.getByRole('option', { name: new RegExp(`^${name}`) }).click()
}

test('Kling V4.5 Preview 文生支持六种比例、固定音频和 45 秒报价', async ({ page }, info) => {
  const state = await setup(page)
  await chooseModel(page, 'Kling V4.5 Preview')
  await page.getByRole('button', { name: /^选择视频生成类型，当前文生视频/ }).click()
  await expect(page.getByRole('option', { name: /^全能参考/ })).toBeDisabled()
  await page.getByRole('option', { name: /^文生视频/ }).click()
  await editor(page).fill('A paper boat moves slowly.')
  await page.getByRole('button', { name: /^视频参数，/ }).click()
  const panel = page.getByRole('dialog', { name: '视频参数', exact: true })
  await expect(panel.getByRole('group', { name: '比例', exact: true }).getByRole('radio')).toHaveCount(6)
  await panel.getByRole('radio', { name: '3:4', exact: true }).check()
  await expect(panel.getByRole('radio', { name: '1080p', exact: true })).toBeChecked()
  await expect(panel.getByRole('radio', { name: '720p', exact: true })).toHaveCount(0)
  await panel.getByRole('radio', { name: '480p', exact: true }).check()
  await expect(panel.getByRole('slider')).toHaveAttribute('min', '3')
  await expect(panel.getByRole('slider')).toHaveAttribute('max', '45')
  const seconds = panel.getByRole('spinbutton', { name: '视频时长', exact: true })
  await seconds.fill('45')
  await seconds.blur()
  await expect(panel.getByRole('slider')).toHaveValue('45')
  const audio = panel.getByRole('checkbox', { name: '生成音频', exact: true })
  await expect(audio).toBeChecked()
  await expect(audio).toBeDisabled()
  await page.screenshot({ path: info.outputPath('kling45-text.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => {
    const box = await panel.boundingBox()
    return box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844
  }).toBe(true)
  await page.screenshot({ path: info.outputPath('kling45-mobile.png') })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.keyboard.press('Escape')
  const expected = { model: 'kling-v4.5-preview', mode: 'text', ratio: '3:4', duration: 45, resolution: '480p', generateAudio: true }
  await expect.poll(() => state.quoteInputs.at(-1)).toMatchObject(expected)
  await generate(page).click()
  await expect.poll(() => state.submissions.length).toBe(1)
  expect(state.submissions[0]).toMatchObject(expected)
})

test('Kling V4.5 Preview 图生按首帧比例生成，切回文生保留比例', async ({ page }) => {
  const state = await setup(page, 'image')
  await chooseModel(page, 'Kling V4.5 Preview')
  await editor(page).fill('Animate the paper boat.')
  const settings = page.getByRole('button', { name: /^视频参数，/ })
  await settings.click()
  await page.getByRole('radio', { name: '21:9', exact: true }).check()
  await page.keyboard.press('Escape')
  await chooseMode(page, '图生视频')
  await settings.click()
  await expect(page.getByRole('group', { name: '比例', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await chooseMode(page, '文生视频')
  await expect(settings).toHaveAccessibleName(/21:9/)
  await chooseMode(page, '图生视频')
  await expect(generate(page)).toBeDisabled()
  await page.getByRole('button', { name: '选为起始图片 参考图片', exact: true }).click()
  await generate(page).click()
  await expect.poll(() => state.submissions.length).toBe(1)
  expect(state.submissions[0]).toMatchObject({
    model: 'kling-v4.5-preview', mode: 'image', duration: 5, resolution: '1080p', generateAudio: true,
    references: [{ nodeId: sourceID, assetKey: 'source', kind: 'image', role: 'first_frame' }],
  })
  expect(state.submissions[0]!.parameters).not.toHaveProperty('aspect_ratio')
})

test('Muse Video 保留默认有声且隐藏音频开关，按次报价并提交参考图', async ({ page }) => {
  const state = await setup(page, 'image')
  await chooseModel(page, 'Muse Video')
  await editor(page).fill('Make the boat move slowly.')
  await page.getByRole('button', { name: /^视频参数，/ }).click()
  const dialog = page.getByRole('dialog', { name: '视频参数' })
  await expect(dialog.getByRole('checkbox', { name: '生成音频' })).toHaveCount(0)
  await expect(dialog.getByRole('group', { name: '生成音频' })).toHaveCount(0)
  await expect(dialog).toContainText('720P')
  await expect(dialog).toContainText('10')
  await page.keyboard.press('Escape')
  await expect(page.locator('.credit-cost-trigger')).toHaveText('6')
  await generate(page).click()
  await expect.poll(() => state.submissions.length).toBe(1)
  expect(state.submissions[0]).toMatchObject({ model: 'muse-video-ext', mode: 'reference', duration: 10, resolution: '720p', generateAudio: true, acceptedPoints: 6, parameters: { aspect_ratio: 'auto', n: 1, audio: true }, references: [{ nodeId: sourceID, assetKey: 'source', kind: 'image' }] })
  await expect(page.getByRole('article', { name: '中转站视频', exact: true }).locator('video')).toHaveJSProperty('readyState', 4)
})

test('Muse Video 参考图片超过 11 MiB 时不报价或提交', async ({ page }) => {
  const state = await setup(page, 'image', 2, true, { width: 854, height: 480 }, 11 * 1024 * 1024 + 1)
  await chooseModel(page, 'Muse Video')
  await editor(page).fill('Make the boat move slowly.')
  await expect(page.getByText(/参考图片大小无效或总大小超过 11 MiB/)).toBeVisible()
  await expect(generate(page)).toBeDisabled()
  expect(state.submissions).toHaveLength(0)
  expect(state.quoteInputs.filter((input) => input.model === 'muse-video-ext')).toHaveLength(0)
})

test('统一三项功能按型号置灰，尚未接入的专用工作流型号不进入列表', async ({ page }) => {
  await setup(page)
  await page.getByRole('button', { name: /^选择视频模型/ }).click()
  for (const name of ['MiniMax H3 Regeneration', 'Wan 2.7 VideoEdit']) {
    await expect(page.getByRole('option', { name: `${name}（APIMart）`, exact: true })).toHaveCount(0)
  }
  await page.getByRole('option', { name: 'Vidu Q4 Preview（APIMart）', exact: true }).click()
  await page.getByRole('button', { name: /^选择视频生成类型/ }).click()
  const menu = page.getByRole('listbox', { name: '视频生成模式' })
  await expect(menu.getByRole('option')).toHaveCount(3)
  await expect(menu.getByRole('option', { name: /^文生视频/ })).toBeDisabled()
  await expect(menu.getByRole('option', { name: /^全能参考/ })).toBeEnabled()
  await expect(menu.getByRole('option', { name: /^图生视频/ })).toBeEnabled()
  await menu.getByRole('option', { name: /^图生视频/ }).click()
  await expect(generate(page)).toBeDisabled()
  await expect(page.getByRole('button', { name: /^选择视频生成类型，当前图生视频/ })).toBeVisible()
})

for (const resolution of ['480p', '720p', '1080p']) test(`Seedance 2.5 ${resolution} 可报价并提交 20 秒视频参考生成 20 秒`, async ({ page }) => {
  const state = await setup(page, 'video', 20)
  await chooseModel(page, 'Seedance 2.5')
  await editor(page).fill('Use the reference motion in a new scene.')
  await page.getByRole('button', { name: /^视频参数，/ }).click()
  const quality = page.getByRole('group', { name: '清晰度', exact: true })
  await expect(quality.getByRole('radio')).toHaveCount(3)
  await quality.getByRole('radio', { name: resolution, exact: true }).click()
  await expect(quality.getByRole('radio', { name: resolution, exact: true })).toBeChecked()
  await page.getByRole('spinbutton', { name: '视频时长', exact: true }).fill('20')
  await page.getByRole('spinbutton', { name: '视频时长', exact: true }).press('Tab')
  await page.keyboard.press('Escape')
  await expect(generate(page)).toBeEnabled()
  await expect.poll(() => state.quoteInputs.some((input) => input.model === 'seedance-2.5' && input.resolution === resolution && input.duration === 20)).toBe(true)
  await generate(page).click()
  await expect.poll(() => state.submissions.length).toBe(1)
  expect(state.submissions[0]).toMatchObject({ model: 'seedance-2.5', resolution, duration: 20, references: [{ nodeId: sourceID, assetKey: 'source', kind: 'video' }] })
})

for (const videoSize of [{ width: 1000, height: 450 }, { width: 2560, height: 1440 }]) {
  test(`Seedance 2.5 可以提交 ${videoSize.width}×${videoSize.height} 的视频参考`, async ({ page }) => {
    const state = await setup(page, 'video', 2, true, videoSize)
    await chooseModel(page, 'Seedance 2.5')
    await editor(page).fill('Use the reference motion in a new scene.')
    await expect(generate(page)).toBeEnabled()
    await generate(page).click()
    await expect.poll(() => state.submissions.length).toBe(1)
    expect(state.submissions[0]).toMatchObject({ model: 'seedance-2.5', references: [{ nodeId: sourceID, assetKey: 'source', kind: 'video' }] })
  })
}

for (const [name, model] of [['Kling 2.6 Motion Control', 'kling-v2-6-motion-control'], ['Kling 3.0 Motion Control', 'kling-v3-motion-control']]) test(`${name} 需要人物图和 20 秒动作视频`, async ({ page }) => {
  const state = await setup(page, 'mixed', 20)
  await chooseModel(page, name!)
  await editor(page).fill('Make the person follow the reference motion.')
  await expect(page.getByRole('button', { name: /^选择视频生成类型，当前动作控制/ })).toBeVisible()
  await expect(page.getByText(/动作控制需要 1 张人物参考图和 1 段参考视频/)).toBeVisible()
  await expect(generate(page)).toBeDisabled()
  expect(state.quotes()).toBe(0)
  await page.getByRole('button', { name: '参考', exact: true }).click()
  await page.getByRole('article', { name: '人物图片', exact: true }).click({ position: { x: 70, y: 60 } })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog').locator('.prompt-reference.has-error')).toHaveCount(0)
  await expect(page.getByText(/输出时长跟随视频/)).toBeVisible()
  await expect(generate(page)).toBeEnabled()
  await generate(page).click()
  await expect.poll(() => state.submissions.length).toBe(1)
  expect(state.submissions[0]).toMatchObject({ model, mode: 'reference', parameters: { mode: 'std' }, references: [{ nodeId: sourceID, assetKey: 'source', kind: 'video' }, { nodeId: imageID, assetKey: 'person', kind: 'image' }] })
  expect(state.submissions[0]).not.toHaveProperty('duration')
})

test('切换模型保留兼容功能，不兼容时选择已支持的默认功能并保留素材草稿', async ({ page }) => {
  const state = await setup(page, 'image')
  await editor(page).fill('A geometric animation.')
  await chooseModel(page, 'Kling 3.0 Turbo')
  await expect(page.getByRole('button', { name: /^选择视频生成类型，当前文生视频/ })).toBeVisible()
  await expect(page.getByLabel('已连接但本次不使用的参考素材')).toBeVisible()
  await page.getByRole('button', { name: /^选择视频生成类型/ }).click()
  await expect(page.getByRole('option', { name: /^全能参考/ })).toBeDisabled()
  await page.getByRole('option', { name: /^图生视频/ }).click()
  await chooseModel(page, 'Vidu Q4 Preview')
  await expect(page.getByRole('button', { name: /^选择视频生成类型，当前图生视频/ })).toBeVisible()
  await chooseModel(page, 'Grok Imagine Video 1.5')
  await expect(page.getByRole('button', { name: /^选择视频生成类型，当前文生视频/ })).toBeVisible()
  await expect(editor(page)).toHaveText('A geometric animation.')
  expect(state.canvas.snapshot.nodes[0]!.data.referenceIds).toEqual([sourceID])
})

test('图生不会自动挑选已有参考图，明确选择后保存首帧角色并提交', async ({ page }, info) => {
  const state = await setup(page, 'image')
  await expect(page.getByRole('article', { name: '参考图片', exact: true })).not.toContainText('读取中')
  await editor(page).fill('The geometric shapes move gently.')
  await chooseMode(page, '图生视频')
  await expect(generate(page)).toBeDisabled()
  await expect(page.getByText('请明确选择一张起始图片', { exact: true })).toBeVisible()
  const firstFrame = page.getByRole('button', { name: '选为起始图片 参考图片', exact: true })
  await expect(firstFrame).toHaveAttribute('aria-pressed', 'false')
  await firstFrame.click()
  await expect(generate(page)).toBeEnabled()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByLabel('画布保存状态')).toHaveText('画布已保存')
  expect(state.canvas.snapshot.nodes[0]!.data.firstFrameId).toBe(sourceID)
  await page.reload()
  await page.getByRole('article', { name: '中转站视频', exact: true }).click({ position: { x: 60, y: 70 } })
  await expect(firstFrame).toHaveAttribute('aria-pressed', 'true')
  await expect(generate(page)).toBeEnabled()
  await page.screenshot({ path: info.outputPath('first-frame-restored.png') })
  await generate(page).click()
  await expect.poll(() => state.submissions.length).toBe(1)
  expect(state.submissions[0]).toMatchObject({ mode: 'image', provider: 'apimart', ratio: '16:9', parameters: { size: '16:9', resolution: '720p', duration: 5, generate_audio: false }, references: [{ nodeId: sourceID, assetKey: 'source', kind: 'image', role: 'first_frame' }] })
  expect(state.submissions[0]!.parameters).not.toHaveProperty('seed')
  expect(state.quotes()).toBeGreaterThan(0)
})

test('移除已指定起始图后禁用生成并清理首帧选择', async ({ page }) => {
  const state = await setup(page, 'image')
  await editor(page).fill('Animate the starting image.')
  await chooseMode(page, '图生视频')
  await page.getByRole('button', { name: '选为起始图片 参考图片', exact: true }).click()
  await expect(generate(page)).toBeEnabled()
  await page.getByRole('button', { name: '移除参考 参考图片', exact: true }).click()
  await expect(generate(page)).toBeDisabled()
  await expect.poll(() => state.canvas.snapshot.nodes[0]!.data.firstFrameId).toBeUndefined()
  expect(state.submissions).toHaveLength(0)
})

test('实际时长无法确定的型号不出现在视频模型列表', async ({ page }) => {
  await setup(page)
  await page.getByRole('button', { name: /^选择视频模型/ }).click()
  await expect(page.getByRole('option', { name: 'Gemini Omni 1.1 Flash（APIMart）', exact: true })).toHaveCount(0)
  await expect(page.getByRole('option', { name: 'Seedance 2.5（APIMart）', exact: true })).toHaveCount(1)
})

test('仅支持文生与图生的型号可使用首帧，不会被普通参考能力的限制误拦截', async ({ page }) => {
  const state = await setup(page, 'image')
  await editor(page).fill('The scene in the starting image moves gently.')
  for (const name of ['Kling 3.0 Turbo', 'Vidu Q3 Pro']) {
    await chooseModel(page, name)
    await chooseMode(page, '图生视频')
    await page.getByRole('button', { name: '选为起始图片 参考图片', exact: true }).click()
    await expect(generate(page)).toBeEnabled()
    await expect(page.getByRole('list', { name: '已选参考' })).not.toContainText('!')
  }
  await generate(page).click()
  await expect.poll(() => state.submissions.length).toBe(1)
  expect(state.submissions[0]).toMatchObject({ model: 'viduq3-pro', mode: 'image', parameters: { duration: 5, resolution: '720p' }, references: [{ role: 'first_frame', kind: 'image', nodeId: sourceID }] })
})
