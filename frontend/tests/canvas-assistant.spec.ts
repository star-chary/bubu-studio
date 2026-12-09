import { expect, test } from './setup'

const canvas = '/?temporary=33333333-3333-4333-8333-333333333333'
const notice = '聊天功能正在开发中，暂时不会回复消息。'

test('通过画布悬浮球打开助手，最小化后可以恢复消息和草稿', async ({ page }) => {
  await page.goto(canvas)
  const launcher = page.getByRole('button', { name: '打开创作助手' })
  const panel = page.getByRole('dialog', { name: '创作助手' })
  const input = panel.getByRole('textbox', { name: '输入消息' })
  const thread = panel.getByRole('log', { name: '聊天消息' })
  await expect(launcher).toHaveAttribute('aria-expanded', 'false')
  await expect(panel).toBeHidden()
  await launcher.press('Enter')
  await expect(panel).toBeFocused()
  await expect(panel).toHaveAccessibleDescription(notice)
  await expect(panel.getByRole('button', { name: '关闭创作助手' })).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '发送消息' })).toBeDisabled()

  const message = '帮我写一条 5 秒运镜提示词。'
  await input.fill(message)
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await expect(input).toHaveValue(message)
  await input.press('End')
  await input.press('Shift+Enter')
  await expect(input).toHaveValue(`${message}\n`)
  await input.press('Enter')
  await expect(thread).toHaveText(message)
  await expect(input).toBeEmpty()

  const draft = '再给我一个俯拍版本。'
  await input.fill(draft)
  await panel.getByRole('button', { name: '最小化创作助手' }).click()
  await expect(panel).toBeHidden()
  const restore = page.getByRole('button', { name: '恢复创作助手' })
  await expect(restore).toBeFocused()
  await restore.click()
  await expect(input).toHaveValue(draft)
  await expect(thread).toHaveText(message)

  await input.press('Escape')
  await expect(panel).toBeHidden()
  await expect(restore).toBeFocused()
  await restore.press('Enter')
  await expect(input).toHaveValue(draft)
  await expect(thread).toHaveText(message)
})

test('桌面画布和创作助手并排时仍可缩放和使用右键菜单', async ({ page }) => {
  await page.goto(canvas)
  await page.getByRole('button', { name: '打开创作助手' }).click()
  const panel = page.getByRole('dialog', { name: '创作助手' })
  const zoom = page.getByRole('button', { name: '放大画布', exact: true })
  await zoom.click()
  await expect(page.getByLabel('当前缩放比例')).toHaveText('120%')
  const [flow, assistant] = await Promise.all([
    page.locator('.vue-flow').boundingBox(),
    panel.boundingBox(),
  ])
  expect(flow!.x + flow!.width).toBeLessThanOrEqual(assistant!.x)

  await page.mouse.click(flow!.x + flow!.width - 8, 345, { button: 'right' })
  await page.getByRole('menuitem', { name: '添加节点', exact: true }).click({ timeout: 3000 })
  await page.getByRole('menuitem', { name: '文本', exact: true }).click({ timeout: 3000 })
  await expect(page.getByRole('article', { name: '文本节点 1', exact: true })).toBeAttached()
  await expect(panel).toBeVisible()
})

test('窄屏下提示、最小化按钮和输入区都在可视范围内', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(canvas)
  await page.getByRole('button', { name: '打开创作助手' }).click()
  const panel = page.getByRole('dialog', { name: '创作助手' })
  await expect(panel.getByText(notice, { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(panel.getByRole('button', { name: '最小化创作助手' })).toBeInViewport({ ratio: 1 })
  await expect(panel.getByRole('textbox', { name: '输入消息' })).toBeInViewport({ ratio: 1 })
  await expect(panel.getByRole('button', { name: '发送消息' })).toBeInViewport({ ratio: 1 })
})
