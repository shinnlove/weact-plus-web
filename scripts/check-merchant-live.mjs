// 仅供本机独立的 demo-shop 测试库。使用临时密钥，结束时两个渠道均暂停，不下单或请求支付网关。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createPrivateKey, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, login } from './live-browser.mjs'

const material = process.env.WEACT_TEST_MATERIAL
if (!material) throw new Error('请设置本机临时 PKCS8 私钥 WEACT_TEST_MATERIAL')
const privateKey = Buffer.from(
  createPrivateKey(readFileSync(material)).export({ type: 'pkcs8', format: 'pem' }),
)
const applicationKey = readFileSync(join(dirname(material), 'platform.pem'))
const merchantCert = execFileSync('openssl', [
  'req',
  '-new',
  '-x509',
  '-sha256',
  '-days',
  '1',
  '-subj',
  '/CN=1234567890',
  '-key',
  material,
])
const origin = 'https://admin.weact.test:8443'
const root = origin + '/Admin/PaymentSettings/'
const browser = await launch()
try {
  const page = await login(browser, 'admin', 'merchant')
  assert.equal(new URL(page.url()).origin, origin)
  const read = (url) =>
    page.evaluate(async (url) => {
      const response = await fetch(url, { credentials: 'same-origin' })
      if (!response.ok) throw new Error('读取失败 ' + response.status)
      return response.json()
    }, url)
  const session = await read('/auth/status')
  assert.equal(session.tenantId, 'demo-shop')
  assert.equal(session.userId, 'demo-merchant')
  assert.equal(session.role, 'MERCHANT')
  const initial = await read(root + 'index')
  assert.equal(initial.length, 2)
  assert.ok(initial.every((row) => row.manageable && !row.blocked && !row.enabled))
  assert.equal(initial[0].mode, 'ORDINARY')
  assert.equal(initial[1].mode, 'ALIPAY')
  assert.ok(initial[0].merchant.endsWith('7890') && initial[1].application.endsWith('0001'))

  // 模拟缺少 CSRF 的请求，预期由 SSO 过滤器拒绝，且不持有任何新凭据。
  const rejected = await page.evaluate(async (url) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'ALIPAY', revision: -1, enabled: false }),
    })
    return response.status
  }, root + 'switch')
  assert.equal(rejected, 403)
  await page.goto(origin + '/admin/#/enterprise')
  await page.getByRole('heading', { name: '支付签约设置' }).waitFor()
  const form = page.locator('form').filter({ has: page.locator('input[name=merchantId]') })
  const field = (name) => form.locator('input[name="' + name + '"]')
  const button = (name) => form.getByRole('button', { name, exact: true })
  const upload = (name, buffer) => ({ name, mimeType: 'application/octet-stream', buffer })

  async function submit(label, path, expectedStatus = 200) {
    await button(label).click()
    const confirmation = page.getByRole('button', { name: '确认', exact: true })
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) => response.url() === root + path && response.request().method() === 'POST',
      ),
      confirmation.click(),
    ])
    assert.equal(response.status(), expectedStatus)
    assert.ok(response.request().headers()['x-csrf-token'])
    assert.ok(response.headers()['cache-control']?.includes('no-store'))
    const payload = await response.json()
    assert.ok(
      !/privateKey|certificate|apiV3Key|ciphertext|BEGIN PRIVATE KEY/.test(JSON.stringify(payload)),
    )
    if (expectedStatus === 200) {
      await page
        .getByText(new RegExp('修订\\s+' + payload.revision + '(?:\\s|$)'))
        .first()
        .waitFor()
    } else {
      await page.getByText('请核对签约身份、文件格式、证书有效期和密钥。', { exact: true }).waitFor()
    }
    assert.equal((await field('privateKey').inputValue()).length, 0)
    return payload
  }

  async function save(wechat, valid = true) {
    await field('appId').fill(wechat ? 'wxlocaldemo' : '2026122600000001')
    await field('merchantId').fill(!valid ? '1000000000' : wechat ? '1234567890' : '2088000000000001')
    await field('privateKey').setInputFiles(upload('temporary.pem', privateKey))
    await field('certificate').setInputFiles(upload('check.pem', wechat ? merchantCert : applicationKey))
    if (wechat) await field('apiV3Key').fill(randomBytes(16).toString('hex'))
    return submit('保存签约资料', 'save', valid ? 200 : 400)
  }

  await save(true, false)
  const wx = await save(true)
  assert.equal(wx.enabled, false)
  assert.equal(wx.revision, initial[0].revision + 1)
  await page.getByRole('button', { name: /支付宝 RSA2/ }).click()
  const ali = await save(false)
  assert.equal(ali.enabled, false)
  assert.equal(ali.revision, initial[1].revision + 1)
  const enabled = await submit('启用新收款', 'switch')
  assert.equal(enabled.enabled, true)
  const paused = await submit('暂停新收款', 'switch')
  assert.equal(paused.enabled, false)
  assert.equal(paused.revision, ali.revision + 2)
  const replaced = await save(false)
  assert.equal(replaced.enabled, false)
  assert.equal(replaced.revision, ali.revision + 3)
  await page.reload()
  await page.getByRole('button', { name: /支付宝 RSA2/ }).click()
  await page
    .getByText(new RegExp('修订\\s+' + replaced.revision + '(?:\\s|$)'))
    .first()
    .waitFor()
  assert.equal((await field('privateKey').inputValue()).length, 0)
  const latest = await read(root + 'index')
  assert.deepEqual(
    latest.map((row) => row.revision),
    [wx.revision, replaced.revision],
  )
  assert.ok(latest.every((row) => !row.enabled))
  console.log('支付设置通过。微信和支付宝均已保存，启停、替换、脱敏、CSRF 与刷新回读通过。')
} finally {
  privateKey.fill(0)
  await browser.close()
}
