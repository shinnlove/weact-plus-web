// 仅在本机演示库操作新建的门店和授权，不修改原门店。依赖 admin 和 SSO。
import { randomUUID } from 'node:crypto'
import { expect as base } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const expect = base.configure({ timeout: 25000 })
const browser = await launch()
const key = randomUUID().replaceAll('-', '').slice(0, 10)
const name = '验证门店' + key
const initial = 'test' + key
const edited = 'updated' + key
const auth = '/Admin/SubbranchAuthorizeRequest/'
const branches = '/Admin/SubbranchRequest/'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })

try {
  const page = await login(browser, 'admin', 'merchant')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (r.status() >= 400 || path.startsWith('/api/')) errors.push(r.status() + ' ' + path)
    if (r.request().method() === 'POST' && !r.request().headers()['x-csrf-token'])
      errors.push('缺少 CSRF ' + path)
  })
  const open = (path) =>
    page.evaluate((p) => {
      location.hash = p
    }, path)
  const dialog = page.locator('.el-dialog:visible')
  const box = page.locator('.el-message-box:visible')
  const row = page.getByRole('row').filter({ hasText: name })
  async function observe(path, action) {
    const [response] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === 'POST'),
      action(),
    ])
    expect(response.status(), path).toBe(200)
    const data = await response.json()
    if ('errCode' in data) expect(data.errCode, path + ' ' + data.errMsg).toBe(0)
    return data
  }
  const created = await page.evaluate(
    async ({ name, key }) => {
      const session = await (await fetch('/auth/status')).json()
      if (session.role !== 'MERCHANT' || session.tenantId !== 'demo-shop') throw Error('请使用演示商家')
      const r = await fetch('/Admin/SubbranchRequest/addSubbranchConfirm', {
        method: 'POST',
        headers: { 'X-CSRF-Token': session.csrfToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sn: name,
          sc: key,
          prov: '浙江省',
          city: '金华市',
          area: '婺城区',
          addr: '测试街一号',
          sd: '门店授权独立验收',
        }),
      })
      return await r.json()
    },
    { name, key },
  )
  expect(created.status).toBe(1)
  expect(created.sid).toBeTruthy()
  expect(created.sid).not.toBe('demo-branch')
  await observe(auth + 'read', () => open('/authority'))
  await button(page, '新增授权').click()
  await dialog.locator('.el-select').click()
  await page.getByRole('option', { name, exact: true }).click()
  await dialog.getByLabel('授权账号').fill(initial)
  await dialog.getByLabel('门店密码').fill(randomUUID())
  await dialog.locator('.el-switch__core').click()
  const added = await observe(auth + 'addAuthorityConfirm', () => button(dialog, '保存授权').click())
  expect(added.auth_id).toBeTruthy()
  await expect(dialog).toBeHidden()
  const search = page.getByPlaceholder('输入分店名称或账号')
  async function find(account) {
    await search.fill(name)
    const data = await observe(auth + 'searchSubAuthority', () =>
      button(page.locator('.grants'), '查询').click(),
    )
    expect(data.total).toBe(1)
    expect(data.rows[0]).toMatchObject({
      auth_id: added.auth_id,
      subbranch_id: created.sid,
      auth_account: account,
      auth_open: 1,
    })
    await expect(row).toContainText(account)
    await expect(row.locator('.el-tag')).toHaveText('已开启')
  }
  await find(initial)
  await button(row, '编辑').click()
  await dialog.getByLabel('授权账号').fill(edited)
  await observe(auth + 'editAuthorityConfirm', () => button(dialog, '保存授权').click())
  await expect(dialog).toBeHidden()
  await find(edited)
  console.log('新店账号创建、按分店查找、保留密码修改账号并回读通过')
  for (const [label, expected] of [
    ['关闭授权', '已关闭'],
    ['开启授权', '已开启'],
    ['删除授权', ''],
  ]) {
    await expect(row).toContainText(edited)
    await row.locator('.el-checkbox__inner').click()
    await button(page.locator('.grants'), label).click()
    await expect(box).toContainText(name + ' · ' + edited)
    const operation = expected ? 'isOpenAuthority' : 'deleteAuthority'
    const result = await observe(auth + 'searchSubAuthority', () =>
      observe(auth + operation, () => button(box, '确认变更').click()),
    )
    await expect(box).toBeHidden()
    if (expected) {
      expect(result.rows[0]).toMatchObject({
        auth_id: added.auth_id,
        subbranch_id: created.sid,
        auth_open: expected === '已开启' ? 1 : 0,
      })
      await expect(row.locator('.el-tag')).toHaveText(expected)
    } else {
      expect(result.total).toBe(0)
      await expect(row).toHaveCount(0)
    }
  }
  console.log('门店授权关闭、重新开启、撤销和查询回读通过')
  await observe(branches + 'readSubbranches', () => open('/branches'))
  await page.getByPlaceholder('输入查询内容').fill(name)
  const result = await observe(branches + 'readSubbranches', () =>
    button(page.locator('.branches'), '查询').click(),
  )
  expect(result.total).toBe(1)
  expect(result.rows[0]).toMatchObject({ subbranch_id: created.sid, closed_status: 0 })
  await button(row, '停业').click()
  await expect(box).toContainText(name)
  const closed = await observe(branches + 'readSubbranches', () =>
    observe(branches + 'closeSubbranch', () => button(box, '确认变更').click()),
  )
  expect(closed.rows[0]).toMatchObject({ subbranch_id: created.sid, closed_status: 1 })
  await expect(row.locator('.el-tag')).toHaveText('停业')
  await expect(button(row, '门店二维码')).toBeDisabled()
  expect(errors).toEqual([])
  console.log('仅临时门店停业，回读并确认门店二维码已禁用')
} finally {
  await browser.close()
}
