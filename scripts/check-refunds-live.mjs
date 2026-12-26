// 仅运行在本机测试站点，先向独立演示库导入后端工程的 scripts/fixtures/check-refunds-live.sql。
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { launch, login } from './live-browser.mjs'

const browser = await launch()
let current
try {
  const site = process.env.WEACT_REFUND_SITE
  if (site && !['admin', 'subbranch'].includes(site)) throw new Error('未知测试站点')
  if (!site || site === 'admin') {
    const page = await login(browser, 'admin', 'merchant')
    current = page
    const origin = 'https://admin.weact.test:8443'
    const root = origin + '/Admin/RefundManageRequest/'
    const identity = await page.evaluate(() => fetch('/auth/status').then((r) => r.json()))
    assert.equal(identity.tenantId, 'demo-shop')
    assert.equal(identity.userId, 'demo-merchant')
    assert.equal(identity.role, 'MERCHANT')
    // 页面仅实际提交驳回和已退差价完结，禁止测试发出任何新的原路退款。
    await page.route(root + 'agreeRefund', (route) => route.abort())
    const panel = page.locator('.aftersales')
    const row = (id) => panel.locator('tbody tr').filter({ hasText: id })
    const click = async (name) => panel.getByRole('button', { name, exact: true }).click()
    const review = panel.locator('.review')
    const open = async (id, action = '审核') => {
      await row(id).getByRole('button', { name: action }).click()
      await expect(review).toContainText(id)
    }
    async function decide(label, method, oid) {
      page.once('dialog', (dialog) => dialog.accept())
      const [response] = await Promise.all([
        page.waitForResponse((res) => res.url() === root + method && res.request().method() === 'POST'),
        click(label),
      ])
      assert.equal(response.status(), 200)
      assert.ok(response.request().headers()['x-csrf-token'])
      const form = new URLSearchParams(response.request().postData())
      assert.ok(form.get('reviewNo'))
      const payload = await response.json()
      assert.equal(payload.errCode, 0, payload.errMsg)
      assert.equal(payload.data, oid)
      await expect(panel).toHaveAttribute('aria-busy', 'false')
      await expect(review).toHaveCount(0)
    }
    await page.goto(origin + '/admin/#/refunds')
    await open('P0-RF-REJECT')
    await review.getByLabel('驳回原因').fill('测试驳回，保留原履约')
    await decide('驳回申请', 'rejectRefund', 'p0-refund-reject')
    await click('已驳回')
    await expect(row('P0-RF-REJECT')).toContainText('待交付')
    await open('P0-RF-REJECT', '查看')
    await expect(review).toContainText('测试驳回，保留原履约')
    await click('待处理')
    await open('P0-RF-DIFF')
    await expect(review).toContainText('顾客已等待满 72 小时')
    await expect(review).toContainText('本轮可退 ¥43.99')
    const receipt = review.getByRole('checkbox', { name: '已收到并验收整单退货' })
    await expect(receipt).toHaveAttribute('required', '')
    await review.getByLabel('退款金额（元）').fill('1.50')
    await expect(receipt).toHaveCount(0)
    await expect(review.getByRole('button', { name: '驳回申请' })).toHaveCount(0)
    await decide('完成退差价，恢复履约', 'finishDifference', 'p0-refund-diff')
    await click('已退差价')
    await expect(row('P0-RF-DIFF')).toContainText('已交付')
    await open('P0-RF-DIFF', '查看')
    await expect(review).toContainText('已协商退差价')
    await expect(review).toContainText('¥5.01')
    console.log('售后通过。驳回与退差价均保留原履约，验收及催办提示通过。')
  }
  if (!site || site === 'subbranch') {
    const branch = await login(browser, 'subbranch', 'branch')
    current = branch
    await branch.goto('https://subbranch.weact.test:8443/subbranch/#/refunds')
    const branchPanel = branch.locator('.aftersales')
    await branchPanel
      .locator('tbody tr')
      .filter({ hasText: 'P0-RF-REJECT' })
      .getByRole('button', { name: '查看' })
      .click()
    await expect(branchPanel.locator('.review')).toContainText(site ? '待处理' : '已驳回')
    await expect(branchPanel.getByText('P0-RF-DIFF')).toHaveCount(0)
    await expect(branchPanel.getByRole('button', { name: '提交原路退款' })).toHaveCount(0)
    console.log('分店售后隔离与只读详情通过。')
  }
} catch (error) {
  console.error(
    await current
      ?.locator('body')
      .innerText()
      .then((s) => s.slice(0, 400))
      .catch(() => ''),
  )
  throw error
} finally {
  await browser.close()
}
