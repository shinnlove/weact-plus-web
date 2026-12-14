// 从实际交付的离线目录进入每一项。浏览器上下文按身份隔离，不预填会话或修改菜单。
import { chromium, expect } from '@playwright/test'
import { access } from 'node:fs/promises'
import { groups } from './features.mjs'

const file = new URL('../dist-demo/WeAct.html', import.meta.url)
await access(file)
const rows = groups
  .flatMap(([, items]) => items)
  .filter(([scope]) => ['admin', 'subbranch'].includes(scope))
const records = new Map(rows.map((row) => [row[0] + row[1], row]))
expect(records.size, '检查重复后台入口').toBe(rows.length)

// 目录描述业务场景，页面标题采用各后台自身用语。未列出的页面应与目录标题一致。
const titles = {
  'admin/login': '云总店后台登录',
  'subbranch/login': '分店后台登录',
  'admin/dashboard': '经营工作台',
  'subbranch/dashboard': '门店工作台',
  'admin/storefront': '商城陈列与模板',
  'admin/navigation': '微站导航',
  'admin/microsite': '微官网管理',
  'admin/official': '公众号运营',
  'admin/materials': '图文素材',
  'admin/followers': '公众号粉丝',
  'admin/enterprise': '企业与公众号设置',
  'admin/activities': '商品活动',
  'admin/plugins': '互动插件',
  'admin/benefits': '商品推荐与顾客福利',
  'admin/distributors': '分销管理',
  'admin/shop-codes': '门店二维码与位置',
  'admin/products': '商品列表',
  'admin/import': '批量导入商品',
  'admin/allocate': '向分店分拨库存',
  'admin/movements': '云库分拨单',
  'admin/members': '全部会员',
  'subbranch/transfer': '发起区域调拨',
  'subbranch/movements': '调拨记录',
  'subbranch/coupons': '优惠券核销',
  'subbranch/catering': '本店菜单',
}
const menuAlias = { 'admin/products': '商品列表' }
const cafePaths = new Set(['/catering', '/meal-orders', '/dishes'])
const operators = [
  ['admin', 'suchuan.ops', '/dashboard', ['/dishes']],
  ['admin', 'cafe.owner', '/dishes', ['/products']],
  ['subbranch', 'jinhua.chen', '/dashboard', ['/catering', '/meal-orders']],
  ['subbranch', 'cafe.chen', '/catering', ['/orders']],
]
const desktop = { width: 1366, height: 920 }
const phone = { width: 390, height: 844 }
const seen = new Set(),
  failures = [],
  warnings = []
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const button = (root, name) => root.getByRole('button', { name, exact: true })

async function layout(page, frame, resizing) {
  // Element 表格有时在视口切换的首个布局周期发出一次通知。只单独记录该次通知。
  // 同一轮继续报错、没有表格时、正常加载时及所有其他脚本异常均判失败。
  const table = (await frame.locator('main.content .el-table').count()) > 0
  const resize = async (size) => {
    resizing.width = table ? size.width : 0
    resizing.recorded = false
    await page.setViewportSize(size)
  }
  try {
    for (const size of [desktop, phone]) {
      if (page.viewportSize().width !== size.width) await resize(size)
      // 允许表格内部按需左右滚动，禁止撑宽整个应用、主内容层或外壳。
      await expect
        .poll(
          async () => {
            const widths = await frame
              .locator('main')
              .first()
              .evaluate(async (main) => {
                await document.fonts.ready
                await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
                return [
                  document.documentElement.scrollWidth - innerWidth,
                  main.scrollWidth - main.clientWidth,
                ]
              })
            const shell = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
            return Math.max(shell, ...widths)
          },
          { message: '页面在 ' + size.width + 'px 下出现横向溢出', timeout: 2400 },
        )
        .toBeLessThanOrEqual(1)
    }
    await resize(desktop)
    await frame
      .locator('main')
      .first()
      .evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))),
          ),
      )
  } finally {
    resizing.width = 0
  }
}
async function checkAccount(scope, username, landing, denied, limited = false) {
  const page = await browser.newPage({ viewport: desktop, offline: true })
  const frame = page.frameLocator('#' + scope)
  const isCafe = username.startsWith('cafe.')
  const target = rows.filter(
    ([app, path]) => app === scope && path !== '/login' && cafePaths.has(path) === isCafe,
  )
  const backend = scope === 'admin' ? '云总店后台' : '分店后台'
  let active = ''
  page.setDefaultTimeout(10000)
  const resizing = { width: 0, recorded: false }
  page.on('pageerror', (e) => {
    if (
      resizing.width &&
      !resizing.recorded &&
      e.message === 'ResizeObserver loop completed with undelivered notifications.'
    ) {
      resizing.recorded = true
      warnings.push(username + active + '@' + resizing.width)
      return
    }
    failures.push(username + active + ' ' + e.message)
  })
  const open = async (path) => {
    active = path
    const card = page.locator('.feature[data-scope="' + scope + '"][data-path="' + path + '"]')
    await expect(card.locator('strong')).toHaveText(records.get(scope + path)[2])
    await card.click()
    await expect(page.locator('iframe#' + scope)).toBeVisible()
  }
  const home = () => page.locator('#home').click()
  const current = async (path) => {
    const expected = titles[scope + path] ?? records.get(scope + path)[2]
    await expect(frame.locator('main.content').getByRole('heading').first()).toHaveText(expected)
    await expect(frame.locator('main.content').getByRole('heading').first()).toBeVisible()
    const tab = frame.locator('.tab.current a')
    await expect(tab).toHaveText(/\S+/)
    await expect(frame.locator('.el-menu-item.is-active')).toHaveText(await tab.innerText())
    await expect
      .poll(() => page.evaluate((app) => sessionStorage.getItem('weact:review:route:' + app), scope))
      .toBe(path)
    await expect(frame.locator('main.content')).not.toContainText(
      /初始化失败|资料读取失败|当前功能仅开放给本地演示账号/,
    )
  }
  try {
    await page.goto(file.href)
    // 餐饮用目录直达，服装先走登录页。低权限账号从无权的深链接进入。
    await open(limited ? denied[0] : isCafe ? landing : '/login')
    await expect(frame.locator('.login-panel h1')).toHaveText(titles[scope + '/login'])
    if (!isCafe && !limited) {
      await layout(page, frame, resizing)
      seen.add(scope + '/login')
    }
    await frame.locator('#username').fill(username)
    await button(frame, '进入' + backend).click()
    await current(landing)
    const menu = frame.locator('.rail .el-menu-item')
    if (!limited) await expect(menu).toHaveCount(target.length)
    if (limited)
      await expect(frame.getByRole('menuitem', { name: '活动管理', exact: true })).toHaveCount(0)
    await home()
    if (!limited)
      for (const [, path] of target) {
        try {
          await open(path)
          await current(path)
          await layout(page, frame, resizing)
          seen.add(scope + path)
          if (seen.size % 10 === 0) console.log('已检查 ' + seen.size + ' / ' + records.size + ' 项')
        } catch (error) {
          failures.push(username + path + ' ' + error.message)
          await page.setViewportSize(desktop)
        } finally {
          await home()
        }
      }
    for (const path of denied) {
      await open(path)
      await current(landing)
      await expect(
        frame.getByRole('menuitem', {
          name: menuAlias[scope + path] ?? records.get(scope + path)[2],
          exact: true,
        }),
      ).toHaveCount(0)
      await home()
    }
    console.log(
      username +
        ' · ' +
        (limited ? '低权限回跳' : target.length + ' 个业务入口') +
        ' · 未授权入口 ' +
        denied.length,
    )
  } catch (error) {
    failures.push(username + active + ' ' + error.message)
  } finally {
    await page.close()
  }
}
try {
  for (const account of operators) await checkAccount(...account)
  await checkAccount('admin', 'suchuan.plus', '/dashboard', ['/activities'], true)
  if (warnings.length)
    console.warn(
      'Element 表格缩放时的单次 ResizeObserver 通知（按页面和切换宽度列出）',
      warnings.join('、'),
    )
  const missed = Array.from(records.keys()).filter((key) => !seen.has(key))
  if (missed.length) failures.push('未通过验收的目录入口 ' + missed.join('、'))
  if (failures.length) throw new Error(failures.join('\n'))
  console.log('双后台离线验收通过 · ' + seen.size + ' 项（含两个登录页） · 1366px / 390px · 5 个账号')
} finally {
  await browser.close()
}
