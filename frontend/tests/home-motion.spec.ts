import { test, expect } from './setup'

test('首页鼠标方块逐渐消失，切换到提示词时清理且不阻挡操作', async ({ page }) => {
  await page.route('**/api/prompts?**', route => route.fulfill({ json: { prompts: [], hasMore: false } }))
  await page.goto('/')
  const trail = page.locator('.home-cursor-trail')
  const pixels = trail.locator('.home-cursor-pixel')
  await expect(trail).toBeAttached()
  let x = 100
  await expect.poll(async () => {
    x += 20
    await page.mouse.move(x, 160)
    return pixels.count()
  }).toBeGreaterThan(0)
  await expect(pixels).toHaveCount(0, { timeout: 3000 })

  await page.mouse.move(350, 200)
  await expect(pixels).not.toHaveCount(0)
  await page.getByRole('link', { name: '提示词', exact: true }).click()
  await expect(trail).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '提示词', exact: true })).toBeVisible()
})

test('顶部 MCP 入口可打开面板并复制直接生成的接入提示词', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (value: string) => { document.body.dataset.copied = value } } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'MCP 连接' }).click()
  await expect(page.getByRole('dialog', { name: '连接 Bubu 画布' })).toBeVisible()
  await expect(page.getByLabel('接入提示词')).toHaveValue(/promptParts.*@ 标签.*referenceIds/)
  await expect(page.getByLabel('接入提示词')).toHaveValue(/直接调用 start_generation.*无需先报价或再次确认/)
  await expect(page.locator('.home-cursor-trail')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '复制提示词' }).click()
  await expect(page.getByText('已复制', { exact: true })).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-copied', await page.getByLabel('接入提示词').inputValue())
  await page.getByRole('button', { name: '关闭 MCP 连接' }).click()
  await expect(page.getByRole('dialog', { name: '连接 Bubu 画布' })).toHaveCount(0)
  await expect(page.locator('.home-cursor-trail')).toBeAttached()
})

test('减少动态效果时不创建鼠标方块', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.mouse.move(120, 140)
  await page.mouse.move(200, 160)
  await expect(page.locator('.home-cursor-pixel')).toHaveCount(0)
})

test('首页不提供创作助手入口', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '我的画布', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /创作助手|Bubu AI 助手/ })).toHaveCount(0)
})
