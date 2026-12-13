import { test, expect, type Page } from '@playwright/test'

async function openProducts(page: Page) {
  await page.goto('/admin/')
  await page.getByRole('button', { name: '进入云总店后台' }).click()
  await expect(page).toHaveURL(/#\/dashboard$/)
  await page.goto('/admin/#/products')
  await expect(page.getByRole('heading', { name: '商品列表' })).toBeVisible()
}

test('云总店按货号和名称检索、导出 SKU，并从库存预警查看详情', async ({ page }) => {
  await openProducts(page)
  const field = page.getByPlaceholder('输入商品名称或货号')
  await field.fill('sc-26103')
  await field.press('Enter')
  await expect(page.getByText('共 1 款商品')).toBeVisible()
  await expect(page.getByText('双面羊毛大衣', { exact: true })).toBeVisible()
  await field.fill('高腰直筒牛仔裤')
  await page.getByRole('button', { name: '查询' }).click()
  await expect(page.getByText('SC-26086', { exact: true })).toBeVisible()

  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 CSV' }).click()
  const download = await downloading
  const stream = await download.createReadStream()
  const data = await stream.toArray()
  const csv = Buffer.concat(data).toString('utf8')
  expect(csv).toContain('SC-26086-OT-M')
  expect(csv).not.toContain('SC-26103')
  expect(csv.split('\r\n')).toHaveLength(4)

  await page.getByRole('button', { name: '重置' }).click()
  await page.goto('/admin/#/products?low=1&productId=SC-26124')
  const detail = page.getByRole('dialog', { name: '商品详情' })
  await expect(detail.getByText('SC-26124-OT-L')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(detail).toBeHidden()
  await expect(page.getByText('SC-26124', { exact: true })).toBeVisible()
  await expect(page.getByText('SC-26103', { exact: true })).toHaveCount(0)
})

test('云总店校验规格后创建并编辑商品，分店授权不改变库存，上下架可保存', async ({ page }) => {
  await openProducts(page)
  await page.getByRole('button', { name: '新增商品' }).click()
  const editor = page.getByRole('dialog', { name: '新增商品' })
  await editor.getByPlaceholder('请输入商品名称').fill('亚麻短袖')
  await editor.getByPlaceholder('请输入唯一货号').fill('QA-501')
  await editor.locator('.el-select__wrapper').filter({ hasText: '请选择末级分类' }).click()
  await page.getByText('短袖', { exact: true }).click()
  await editor.getByPlaceholder('请输入吊牌价').fill('159')
  await editor.getByPlaceholder('请输入重量').fill('0.35')
  const cover = await page.evaluate(
    () => document.createElement('canvas').toDataURL('image/png').split(',')[1],
  )
  await editor.locator('.product-gallery input[type="file"]').setInputFiles({
    name: 'tee.png',
    mimeType: 'image/png',
    buffer: Buffer.from(cover, 'base64'),
  })
  await expect(editor.getByAltText('商品封面预览')).toBeVisible()
  await editor.getByPlaceholder('请输入零售价').fill('129.90')
  await editor.getByLabel('规格 1 颜色').fill('象牙白')
  await editor.getByLabel('规格 1 尺码').fill('M')
  await editor.getByLabel('规格 1 库存').fill('1.2')
  const save = editor.getByRole('button', { name: '保存商品' })
  await save.click()
  await expect(editor.getByText(/库存必须为非负整数/)).toBeVisible()
  await editor.getByLabel('规格 1 库存').fill('9')
  await editor.getByRole('button', { name: '添加规格' }).click()
  await editor.getByLabel('规格 2 颜色').fill('象牙白')
  await editor.getByLabel('规格 2 尺码').fill('m')
  await save.click()
  await expect(editor.getByText(/与已有规格重复/)).toBeVisible()
  await editor.getByLabel('规格 2 尺码').fill('L')
  await editor.getByLabel('规格 2 库存').fill('3')
  await save.click()
  const row = page.getByRole('row').filter({ hasText: 'QA-501' })
  await expect(row.getByText('已下架')).toBeVisible()
  await row.getByRole('button', { name: '编辑' }).click()
  const edit = page.getByRole('dialog', { name: '编辑商品' })
  for (const key of ['颜色', '尺码', '库存']) {
    await expect(edit.getByLabel('规格 1 ' + key)).toBeDisabled()
  }
  await edit.getByPlaceholder('请输入商品名称').fill('亚麻休闲短袖')
  await edit.getByRole('button', { name: '保存商品' }).click()
  await expect(row.getByText('亚麻休闲短袖')).toBeVisible()

  const more = row.getByText('更多', { exact: true })
  await more.click()
  await page.getByRole('menuitem', { name: '授权分店' }).click()
  const authorization = page.getByRole('dialog', { name: '授权分店' })
  await authorization.getByText('浙江金华店', { exact: false }).click()
  await authorization.getByRole('button', { name: '保存授权' }).click()
  await expect(row.getByText('1', { exact: true })).toBeVisible()
  await expect(row.getByText('12', { exact: true })).toBeVisible()
  for (const action of ['上架', '下架']) {
    await more.click()
    await page.getByRole('menuitem', { name: action, exact: true }).click()
    await page.getByRole('button', { name: '确认' + action }).click()
    await expect(row.getByText(action === '上架' ? '在售' : '已下架')).toBeVisible()
  }

  await page.reload()
  await expect(row.getByText('已下架')).toBeVisible()
  await expect(row.getByText('亚麻休闲短袖')).toBeVisible()
  await expect(row.getByText('12', { exact: true })).toBeVisible()
  await expect(row.getByText('1', { exact: true })).toBeVisible()
})

test('长边超过 1600 的本地图片先压缩再展示封面预览', async ({ page }) => {
  await openProducts(page)
  await page.getByRole('button', { name: '新增商品' }).click()
  const editor = page.getByRole('dialog', { name: '新增商品' })
  const photo = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 3200
    canvas.height = 2000
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#5e7ea6'
    ctx.fillRect(0, 0, 3200, 2000)
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  await editor.locator('.product-gallery input[type="file"]').setInputFiles({
    name: 'jacket.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(photo, 'base64'),
  })
  const cover = editor.getByAltText('商品封面预览')
  await expect(cover).toBeVisible()
  await expect.poll(() => cover.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(1600)
  await expect.poll(() => cover.evaluate((img) => (img as HTMLImageElement).naturalHeight)).toBe(1000)
  await editor.getByRole('button', { name: '移除' }).click()
  await expect(cover).toHaveCount(0)
})
