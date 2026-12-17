import type { Page } from '@playwright/test'
import { test, expect } from './setup'
import { STATIC_MODELS, catalogModelFor, catalogModelsFor, modelOptionIdFor } from '../src/models/staticModelCatalog'
import { apimartVideoDefinition } from '../src/models/apimartVideoDefinitions'
import { defaultParametersFor, normalizeParametersFor, parameterValuesFor, validParameterValue, type ModelSelection } from '../src/models/modelCatalog'
import type { SavedCanvas } from '../src/api/persistence'

const canvasID = '33333333-3333-4333-8333-333333333333'
const nodeID = '11111111-1111-4111-8111-111111111111'
const selector = (page: Page) => page.getByRole('button', { name: /^选择(模型|视频模型)/ })
const settings = (page: Page, kind: 'image' | 'video') => page.getByRole('button', { name: kind === 'image' ? /^图片参数，/ : /^视频参数，/ })

async function setupCanvas(page: Page, kind: 'image' | 'video', selection: ModelSelection = { provider: 'apimart', modelId: '', parameters: {} }) {
  const canvas: SavedCanvas = { id: canvasID, title: '静态模型测试', version: 1, assets: [], tasks: [], results: [], updatedAt: new Date().toISOString(), snapshot: {
    viewport: { x: 0, y: 0, zoom: 1 }, nodes: [{ id: nodeID, position: { x: 100, y: 150 }, data: { kind, name: '测试节点', prompt: '', modelSelection: structuredClone(selection) } }],
  } }
  let forbidden = 0
  page.on('request', (request) => {
    if (/\/api\/(model-catalog|credits\/quote|images\/generations|videos\/generations)(?:\?|$)/.test(request.url())) forbidden++
  })
  await page.route('**/api/persistence/config', (route) => route.fulfill({ json: { enabled: true } }))
  await page.route('**/api/canvases**', (route) => {
    if (route.request().url().includes('/tasks')) return route.fulfill({ json: { tasks: [], hasMore: false } })
    if (route.request().method() === 'PUT') {
      canvas.snapshot = route.request().postDataJSON().snapshot
      return route.fulfill({ json: { version: ++canvas.version } })
    }
    return route.fulfill({ json: canvas })
  })
  await page.goto(`/?canvas=${canvasID}`)
  await expect(page.getByLabel('画布保存状态')).toHaveText('画布已保存')
  await page.getByRole('article', { name: '测试节点', exact: true }).click({ position: { x: 70, y: 80 } })
  return { selection: () => canvas.snapshot.nodes[0]!.data.modelSelection!, canvas, forbidden: () => forbidden }
}
async function choose(page: Page, optionId: string) {
  await selector(page).click()
  const menu = page.getByRole('listbox', { name: /模型$/ })
  await menu.locator(`[data-provider="apimart"][data-model-option="${optionId}"]`).click()
  await expect(menu).toHaveCount(0)
}
async function parameters(page: Page, kind: 'image' | 'video') {
  await settings(page, kind).click()
  return page.getByRole('dialog', { name: kind === 'image' ? '图片参数' : '视频参数', exact: true })
}

test('固定清单只包含采纳的主力与候选，基础参数都有文档来源和合法初值', () => {
  expect(catalogModelsFor('image').map((m) => m.modelId)).toEqual([
    'seedream-5-5', 'muse-image-ext', 'seedream-5-0-lite', 'seedream-5-0-pro', 'gemini-nano-banana-2.1', 'z-image-turbo',
  ])
  expect(catalogModelsFor('video').map((m) => m.modelId)).toEqual([
    'muse-video-2-ext', 'seedance-2.5', 'seedance-2.0', 'seedance-2.0-fast', 'kling-v4.5-preview', 'kling-v4',
    'wan3.0-video', 'wan3.0-video-prime', 'MiniMax-H3', 'MiniMax-H3-Max', 'flux-3-video',
  ])
  expect(new Set(STATIC_MODELS.map((model) => model.optionId)).size).toBe(STATIC_MODELS.length)
  expect(STATIC_MODELS.filter((model) => model.modelId === 'midjourney').map((model) => model.optionId)).toEqual([
    'midjourney-8.2', 'midjourney-8.1', 'midjourney-7', 'midjourney-niji7',
  ])
  for (const obsolete of ['dall-e-3', 'gpt-image-1', 'seedance-1-5-pro', 'MiniMax-H3-Context-IR']) {
    expect(STATIC_MODELS.some((model) => model.modelId === obsolete)).toBe(false)
  }
  expect(catalogModelFor('grok-imagine-video-1.5', 'video')?.generationEnabled).toBe(false)
  for (const model of STATIC_MODELS) {
    expect(model.document).toMatch(/^https:\/\/docs\.apimart\.ai\//)
    expect(catalogModelsFor(model.category).some((item) => item.optionId === model.optionId)).toBe(model.generationEnabled)
    const defaults = defaultParametersFor(model)
    for (const field of model.parameters!.parameters) {
      expect(['ratio', 'resolution', 'duration', 'audio', 'count']).toContain(field.role)
      expect(['enum', 'integer', 'boolean', 'fixed']).toContain(field.kind)
      if (defaults[field.key] !== undefined) expect(validParameterValue(field, defaults[field.key], defaults), `${model.optionId}.${field.key}`).toBe(true)
    }
  }
})

test('参数按供应商原字段保存，时长特殊值、固定数量和联动不伪造范围', () => {
  const seedance = catalogModelFor('seedance-2.5', 'video')!
  expect(seedance.parameters!.parameters.find((field) => field.role === 'resolution')).toMatchObject({ enum: ['480p', '720p', '1080p'], default: '480p' })
  const duration = seedance.parameters!.parameters.find((field) => field.role === 'duration')!
  expect(validParameterValue(duration, -1, {})).toBe(false) // New tasks require a priceable duration.
  expect(apimartVideoDefinition('seedance-2.5')!.parameters.find((field) => field.role === 'duration')!.specialValues).toContainEqual(expect.objectContaining({ value: -1 })) // Historical execution contract remains readable.
  const wanDuration = catalogModelFor('wan3.0-video', 'video')!.parameters!.parameters.find((field) => field.role === 'duration')!
  expect(validParameterValue(wanDuration, -1, {})).toBe(false)
  for (const value of [0, 3, 31]) expect(validParameterValue(duration, value, {})).toBe(false)
  expect(normalizeParametersFor(seedance, { aspect_ratio: '9:16', duration: 8, generate_audio: false }).value).toMatchObject({ size: '9:16', duration: 8, generate_audio: false })
  expect(catalogModelFor('gemini-omni-1.1-flash', 'video')!.parameters!.parameters.some((field) => field.role === 'duration')).toBe(false)
  const kling = catalogModelFor('kling-v3', 'video')!
  expect(kling.parameters!.parameters.find((field) => field.role === 'resolution')!.key).toBe('mode')
  const single = catalogModelFor('seedream-5-0-pro', 'image')!
  expect(single.parameters!.parameters.find((field) => field.role === 'count')).toMatchObject({ kind: 'fixed', fixed: 1 })
  const raw = { aspect_ratio: '4:3', seed: 42, quality: 'high' }
  expect(parameterValuesFor(seedance, raw).size).toBe('4:3')
  expect(raw).toEqual({ aspect_ratio: '4:3', seed: 42, quality: 'high' })
})

test('四个 Midjourney 选项共用上游身份，Niji 与版本独立且不把质量当成清晰度', () => {
  for (const [id, version, niji] of [['midjourney-8.2', '8.2', false], ['midjourney-8.1', '8.1', false], ['midjourney-7', '7', false], ['midjourney-niji7', '7', true]] as const) {
    const model = catalogModelFor(id, 'image')!
    const value = normalizeParametersFor(model, { version: '6.1', niji: !niji }).value
    expect(value).toMatchObject({ version, niji })
    expect(modelOptionIdFor({ provider: 'apimart', modelId: model.modelId, parameters: value }, 'image')).toBe(id)
    expect(model.modelId).toBe('midjourney')
    expect(model.parameters!.parameters.some((field) => field.key === 'quality')).toBe(false)
  }
  expect(catalogModelFor('midjourney', 'image', { version: '6.1' })).toBeUndefined()
})

test('初次打开与过期缓存均不请求目录，所有固定型号都能立即展开基础面板', async ({ page }, info) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    const request = indexedDB.open('frame-space-model-catalog', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('catalogs')
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('catalogs', 'readwrite')
      tx.objectStore('catalogs').put({ storedAt: 0, formatVersion: 1, payload: { status: 'loading', models: [] } }, '99999999-9999-4999-8999-999999999999:apimart')
      tx.oncomplete = () => db.close()
    }
  })
  for (const kind of ['image', 'video'] as const) {
    const db = await setupCanvas(page, kind)
    for (const model of catalogModelsFor(kind)) {
      await choose(page, model.optionId)
      const dialog = await parameters(page, kind)
      await expect(dialog.locator('fieldset')).toHaveCount(model.parameters!.parameters.filter((field) => !field.hidden).length)
      await expect(dialog.locator('details')).toHaveCount(0)
      await expect(dialog).not.toContainText('可选范围未提供')
      await expect(dialog).not.toContainText('更多设置')
      if (['seedance-2.5', 'kling-v4.5-preview', 'kling-v4', 'flux-3-video'].includes(model.optionId)) {
        await dialog.screenshot({ path: info.outputPath(`${model.optionId}.png`) })
      }
      await page.keyboard.press('Escape')
    }
    // Finish this fixture's autosave before the next fixture reuses its canvas URL.
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByLabel('画布保存状态')).toHaveText('画布已保存')
    expect(db.forbidden()).toBe(0)
  }
})

test('有价格疑义的图片型号从菜单隐藏，历史草稿保留', async ({ page }) => {
  const original: ModelSelection = { provider: 'apimart', modelId: 'midjourney', parameters: { version: '8.2', niji: false, hd: true } }
  const db = await setupCanvas(page, 'image', original)
  await selector(page).click()
  for (const id of ['midjourney-8.2', 'midjourney-niji7', 'gpt-image-2.5-flare', 'flux-2-flex']) {
    await expect(page.locator(`[data-model-option="${id}"]`)).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
  await page.reload()
  await page.getByRole('article', { name: '测试节点', exact: true }).click({ position: { x: 70, y: 80 } })
  expect(db.selection()).toEqual(original)
  await expect(page.getByRole('button', { name: '生成暂未接入' })).toBeDisabled()
  expect(db.forbidden()).toBe(0)
})

test('旧 Muse ID 解析为同一模型，菜单只出现一次', async ({ page }) => {
  const original: ModelSelection = { provider: 'apimart', modelId: 'muse-video-ext', parameters: { duration: 10, aspect_ratio: 'auto', resolution: '720p', audio: true, n: 1 } }
  const db = await setupCanvas(page, 'video', original)
  await expect(selector(page)).toContainText('Muse Video 2.0 Ext')
  await selector(page).click()
  await expect(page.getByRole('option', { name: /Muse Video/ })).toHaveCount(1)
  await page.keyboard.press('Escape')
  const dialog = await parameters(page, 'video')
  await expect(dialog.getByRole('slider')).toHaveValue('10')
  await expect(dialog.getByRole('slider')).toHaveAttribute('min', '4')
  await expect(dialog.getByRole('slider')).toHaveAttribute('max', '30')
  expect(db.selection()).toEqual(original)
})

test('历史基础字段别名能回显，编辑只替换该项，未展示高级字段仍保存', async ({ page }, info) => {
  const db = await setupCanvas(page, 'video', { provider: 'apimart', modelId: 'wan3.0-video', parameters: {
    aspect_ratio: '4:3', resolution: '720p', duration: 8, seed: 42, output_format: 'mov', custom: { untouched: true },
  } })
  const dialog = await parameters(page, 'video')
  await expect(dialog.getByRole('radio', { name: '4:3', exact: true })).toBeChecked()
  await expect(dialog.getByRole('slider')).toHaveAttribute('min', '2')
  await expect(dialog.getByRole('slider')).toHaveAttribute('max', '30')
  await dialog.getByRole('radio', { name: '9:16', exact: true }).check()
  await expect.poll(() => db.selection().parameters.size).toBe('9:16')
  expect(db.selection().parameters.aspect_ratio).toBeUndefined()
  expect(db.selection().parameters).toMatchObject({ seed: 42, output_format: 'mov', custom: { untouched: true } })
  await expect(dialog.getByRole('radio', { name: '自动时长', exact: true })).toHaveCount(0)
  await page.setViewportSize({ width: 820, height: 640 })
  await expect.poll(async () => {
    const box = await dialog.boundingBox()
    return !!box && box.x >= 15 && box.y >= 15 && box.x + box.width <= 805 && box.y + box.height <= 625
  }).toBe(true)
  await dialog.screenshot({ path: info.outputPath('basic-parameters-small-viewport.png') })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.reload()
  await page.getByRole('article', { name: '测试节点', exact: true }).click({ position: { x: 70, y: 80 } })
  const restored = await parameters(page, 'video')
  await expect(restored.getByRole('slider')).toHaveValue('8')
  expect(db.selection().parameters.custom).toEqual({ untouched: true })
  expect(db.forbidden()).toBe(0)
})

test('生成数量保持整数，固定数量只读，清晰度和音频字段正确保存', async ({ page }) => {
  const image = await setupCanvas(page, 'image')
  await choose(page, 'seedream-5-0-lite')
  let dialog = await parameters(page, 'image')
  await dialog.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('4')
  await dialog.getByRole('spinbutton', { name: '生成数量', exact: true }).blur()
  await expect.poll(() => image.selection().parameters.n).toBe(4)
  await page.keyboard.press('Escape')
  await choose(page, 'seedream-5-0-pro')
  dialog = await parameters(page, 'image')
  await expect(dialog.getByRole('group', { name: '生成数量', exact: true })).toHaveText(/生成数量\s*1张/)
  await expect(dialog.getByRole('group', { name: '生成数量', exact: true }).getByRole('radio')).toHaveCount(0)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByLabel('画布保存状态')).toHaveText('画布已保存')
  const video = await setupCanvas(page, 'video')
  await choose(page, 'seedance-2.5')
  dialog = await parameters(page, 'video')
  await dialog.getByRole('radio', { name: '1080p', exact: true }).check()
  await dialog.getByRole('checkbox', { name: '生成音频', exact: true }).uncheck()
  await expect.poll(() => video.selection().parameters.resolution).toBe('1080p')
  await expect.poll(() => video.selection().parameters.generate_audio).toBe(false)
  await page.keyboard.press('Escape')
  await choose(page, 'kling-v4')
  dialog = await parameters(page, 'video')
  await expect(dialog.getByRole('checkbox', { name: '生成音频', exact: true })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: '生成音频', exact: true })).toBeDisabled()
})

for (const [kind, modelId] of [['video', 'veo3.1-quality-official'], ['video', 'kling-v3'], ['image', 'flux-3-image'], ['image', 'qwen-image-3.0-pro']] as const) {
  test(`下架的 ${modelId} 保留旧草稿，无法重新选择、报价或生成`, async ({ page }) => {
    const original: ModelSelection = { provider: 'apimart', modelId, parameters: { custom: 'keep' } }
    const db = await setupCanvas(page, kind, original)
    await selector(page).click()
    await expect(page.locator(`[data-model-option="${modelId}"]`)).toHaveCount(0)
    await expect(page.getByRole('listbox').getByRole('status')).toContainText('历史模型')
    await page.keyboard.press('Escape')
    await page.getByRole('textbox', { name: /提示词$/ }).fill('保留原稿')
    await expect(page.getByLabel('画布保存状态')).toHaveText('画布已保存')
    await page.reload()
    await page.getByRole('article', { name: '测试节点', exact: true }).click({ position: { x: 70, y: 80 } })
    await expect(page.getByRole('button', { name: '生成暂未接入' })).toBeDisabled()
    expect(db.selection()).toEqual(original)
    expect(db.forbidden()).toBe(0)
  })
}

test('已过滤历史型号保留原始选择和复杂参数，列表无法重新选入且不会误走方舟', async ({ page }) => {
  const original: ModelSelection = { provider: 'apimart', modelId: 'gpt-image-1', parameters: { quality: 'high', size: '1024x1024', old: { keep: [1, 2] } } }
  const db = await setupCanvas(page, 'image', original)
  await expect(selector(page)).toContainText('gpt-image-1')
  await selector(page).click()
  await expect(page.locator('[data-model-option="gpt-image-1"]')).toHaveCount(0)
  await expect(page.getByRole('listbox', { name: '图片模型' }).getByRole('status')).toContainText('历史模型')
  await page.keyboard.press('Escape')
  const dialog = await parameters(page, 'image')
  await expect(dialog).toContainText('原选择与参数继续保留')
  await page.keyboard.press('Escape')
  await page.getByRole('textbox', { name: '图片提示词', exact: true }).fill('编辑提示词以触发保存')
  await expect(page.getByLabel('画布保存状态')).toHaveText('画布已保存')
  expect(db.selection()).toEqual(original)
  expect(db.forbidden()).toBe(0)
})
