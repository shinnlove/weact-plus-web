// 仅使用本机演示企业。创建独立菜品，核对真实封面和编辑回填，最后从列表删除。
import { expect as baseExpect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { launch, login } from './live-browser.mjs'
const expect = baseExpect.configure({ timeout: 15000 })
const browser = await launch()
const name = '试做饮品' + randomUUID().slice(0, 8)
const errors = []
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const response = (page, action) =>
  page.waitForResponse((r) => new URL(r.url()).pathname === '/Admin/CateManageRequest/' + action)
let page
try {
  page = await login(browser, 'admin', 'merchant')
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (req.method() === 'POST' && !req.headers()['x-csrf-token']) errors.push('缺少防伪令牌')
    if (new URL(req.url()).pathname.startsWith('/api/')) errors.push('调用演示接口')
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(new URL(r.url()).pathname)
  })
  const read = response(page, 'read')
  await page.locator('.entries').getByText('企业菜品', { exact: true }).click()
  const initial = await (await read).json()
  expect(initial.categories.map((c) => c.nav_name)).toContain('现制咖啡')
  expect(initial.categories.map((c) => c.nav_name)).not.toContain('日常服饰')
  await button(page, '添加菜品').click()
  const drawer = page.getByRole('dialog', { name: /^(添加|编辑)菜品$/ })
  await drawer.getByLabel('菜品名称').fill(name)
  await drawer.getByLabel('菜品分类').press('ArrowDown')
  await page.getByRole('option', { name: '现制咖啡', exact: true }).click()
  await drawer.getByLabel('菜品单价').fill('21.50')
  await drawer.getByLabel('菜品会员价').fill('18')
  await drawer.getByLabel('菜品简介').fill('保留原封面')
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 90
    const g = c.getContext('2d')
    g.fillStyle = '#357159'
    g.fillRect(0, 0, 90, 90)
    return c.toDataURL().split(',')[1]
  })
  await drawer
    .getByLabel('上传菜品封面')
    .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  const save = async (action) => {
    await button(drawer, '保存菜品').click()
    const result = response(page, action)
    await button(page.locator('.el-message-box'), '确认保存').click()
    const body = await (await result).json()
    expect(body.errCode).toBe(0)
    await expect(drawer).toBeHidden()
    return body.cate_id
  }
  const upload = response(page, 'cateImgUpload')
  const id = await save('addCateConfirm')
  const path = (await (await upload).json()).data.uploadpath
  expect(path).toMatch(/^\/media\/merchant\//)
  // 不能复用上传者的会话，匿名顾客只能看到已上架菜品的图片。
  const visitor = await browser.newPage({ ignoreHTTPSErrors: true })
  await visitor.goto('https://cateindustry.weact.test:8443/auth/status')
  const checkCover = async (status) => {
    const result = await visitor.evaluate(async (url) => {
      const res = await fetch(url, { credentials: 'omit', cache: 'no-store' })
      return { status: res.status, type: res.headers.get('content-type') }
    }, path + '?thumb=true')
    expect(result.status).toBe(status)
    if (status === 200) expect(result.type).toContain('image/png')
  }
  await checkCover(404)
  const row = page.locator('.el-table__body tr').filter({ hasText: name })
  await expect(row).toContainText('已下架')
  await button(row, '编辑').click()
  await expect(drawer.getByLabel('菜品简介')).toHaveValue('保留原封面')
  await expect(drawer.getByAltText('菜品封面预览')).toHaveAttribute('src', path)
  await expect
    .poll(() => drawer.getByAltText('菜品封面预览').evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(0)
  await drawer.getByLabel('菜品单价').fill('31.25')
  expect(await save('editCateConfirm')).toBe(id)
  await page.getByLabel('菜品搜索').fill(name)
  const searched = response(page, 'searchCate')
  await button(page, '查询').click()
  const result = await (await searched).json()
  expect(result.total).toBe(1)
  expect(result.rows[0]).toMatchObject({
    cate_id: id,
    price: 31.25,
    member_price: 18,
    brief_description: '保留原封面',
    macro_path: path,
  })
  console.log('企业菜品上传、新建、封面预览、编辑、筛选与价格回读通过')
  for (const [action, check] of [
    ['上架', '已上架'],
    ['设为人气', '人气'],
    ['取消人气', ''],
    ['下架', '已下架'],
    ['删除', ''],
  ]) {
    await row.locator('.el-checkbox').click()
    await button(page, action).click()
    const refetch = response(page, 'searchCate')
    await button(page.locator('.el-message-box'), '确认' + action).click()
    const updated = await (await refetch).json()
    if (action === '上架') await checkCover(200)
    if (action === '下架' || action === '删除') await checkCover(404)
    if (action === '删除') {
      expect(updated.total).toBe(0)
      await expect(row).toHaveCount(0)
    } else if (check) await expect(row).toContainText(check)
    else await expect(row).not.toContainText('人气')
  }
  expect(errors).toEqual([])
  console.log('企业菜品上下架、匿名顾客封面权限、人气标记与删除通过')
} catch (e) {
  if (page)
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-650),
    )
  throw e
} finally {
  await browser.close()
}
