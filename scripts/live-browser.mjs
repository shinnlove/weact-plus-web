// 固定指向本机 .test 演示域名，避免测试账号或表单误发给其他环境。
import { chromium, expect } from '@playwright/test'
export function demoPassword() {
  const password = process.env.WEACT_DEMO_PASSWORD
  if (!password) throw Error('请设置本机演示账号的 WEACT_DEMO_PASSWORD')
  return password
}
export async function launch() {
  return chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: [
      '--host-resolver-rules=MAP *.weact.test 127.0.0.1',
      '--no-proxy-server',
      '--disable-dev-shm-usage',
    ],
  })
}

export async function login(browser, site, account) {
  const entry = {
    admin: 'admin',
    subbranch: 'subbranch',
    home: 'shop',
    wemall: 'shop',
    cateindustry: 'dining',
  }[site]
  if (!entry) throw Error('未知测试站点')
  const origin = 'https://' + site + '.weact.test:8443'
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(25000)
  page.on('pageerror', (e) => console.error('页面错误', e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), new URL(r.url()).pathname)
  })
  try {
    const start =
      '/' + entry + '/?e_id=demo-shop&eid=demo-shop' + (site === 'wemall' ? '&sid=demo-branch' : '')
    if (entry === site) {
      await page.goto(origin + start)
      await page.locator('#tenant').fill('demo-shop')
      await page.getByRole('button', { name: '前往统一登录' }).click()
    } else
      await page.goto(
        origin + '/auth/login?' + new URLSearchParams({ e_id: 'demo-shop', returnTo: start }),
      )
    await page.locator('#password input[name=account]').waitFor()
    expect(new URL(page.url()).origin).toBe('https://auth.weact.test:8443')
    await page.locator('#password input[name=account]').fill(account)
    await page.locator('#login-password').fill(demoPassword())
    await page.locator('#password button[type=submit]').click()
    await page.waitForURL((url) => url.origin === origin && url.pathname === '/' + entry + '/')
    if (entry === site) await page.locator('.entries').waitFor()
    return page
  } catch (e) {
    console.error(
      site,
      new URL(page.url()).pathname,
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(0, 230),
    )
    throw e
  }
}
