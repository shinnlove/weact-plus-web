// 本机 --demo 隔离库。其他验收结束后依次导入 check-branches-live.sql、check-paths-live.sql。
// 可指定一个或多个站点。每次运行使用独立登录会话，结束时确认注销。
import assert from 'node:assert/strict'
import { launch, login, demoPassword } from './live-browser.mjs'
const browser = await launch()
const roles = {
  branches: 'menu-extra',
  admin: 'merchant',
  subbranch: 'branch',
  superadmin: 'platform',
  home: 'buyer',
  wemall: 'buyer',
  cateindustry: 'buyer',
  guideapp: 'guide',
}
const sites = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(roles)
async function open(site) {
  if (site === 'branches') return login(browser, 'subbranch', 'menu-extra')
  if (!['superadmin', 'guideapp'].includes(site)) return login(browser, site, roles[site])
  const page = await browser.newPage({ ignoreHTTPSErrors: true })
  const origin = 'https://' + site + '.weact.test:8443'
  if (site === 'superadmin') {
    await page.goto(origin + '/platform/?e_id=demo-shop')
    await page.getByRole('button', { name: '前往统一登录' }).click()
  } else
    await page.goto(
      origin +
        '/auth/login?' +
        new URLSearchParams({ e_id: 'demo-shop', returnTo: '/GuideApp/GuideOrder/guideOrderList' }),
    )
  await page.locator('#password input[name=account]').waitFor()
  assert.equal(new URL(page.url()).origin, 'https://auth.weact.test:8443')
  await page.locator('#password input[name=account]').fill(roles[site])
  await page.locator('#login-password').fill(demoPassword())
  await page.locator('#password button[type=submit]').click()
  await page.waitForURL((url) => url.origin === origin && !url.pathname.startsWith('/auth/'))
  return page
}
async function verify(site) {
  assert.ok(Object.hasOwn(roles, site))
  const page = await open(site)
  assert.equal(
    new URL(page.url()).origin,
    'https://' + (site === 'branches' ? 'subbranch' : site) + '.weact.test:8443',
  )
  const api = async (path, fields, kind) => {
    const result = await page.evaluate(
      async ({ path, fields, kind }) => {
        const init = {
          headers: { Accept: kind === 'html' ? 'text/html' : 'application/json' },
          cache: 'no-store',
        }
        if (fields) {
          const s = await (await fetch('/auth/status')).json()
          if (!s.authenticated || s.tenantId !== 'demo-shop' || !s.csrfToken)
            throw Error('请使用指定的本机演示账号')
          init.method = 'POST'
          init.headers['X-CSRF-Token'] = s.csrfToken
          init.body = new URLSearchParams(fields)
          if (kind === 'image') {
            const c = document.createElement('canvas')
            c.width = 300
            c.height = 180
            c.getContext('2d').fillRect(0, 0, 150, 80)
            init.body = new FormData()
            init.body.append('file', await new Promise((resolve) => c.toBlob(resolve)), 'local.png')
          }
        }
        const res = await fetch(path, init)
        if (!res.ok) throw Error(path + ' HTTP ' + res.status)
        if (kind === 'html')
          return {
            ok:
              res.headers.get('content-type')?.includes('text/html') &&
              !new URL(res.url).pathname.startsWith('/auth/'),
          }
        return res.json()
      },
      { path, fields, kind },
    )
    if (kind === 'html') assert.ok(result.ok, path)
    assert.ok(!Number(result.errCode), path + ' ' + result.errMsg)
    assert.ok(result.status !== 0, path + ' ' + result.msg)
    console.log(site, path, '通过')
    return result
  }
  try {
    if (site === 'branches') {
      const branch = '/Subbranch/CateMenu/'
      assert.equal((await api('/auth/status')).branchId, 'p1-stock-store')
      assert.ok(!(await api(branch + 'read')).rootNavId)
      await api(branch + 'open', { name: '新店菜单' })
      assert.ok((await api(branch + 'read')).rootNavId)
    }
    if (site === 'admin') {
      await api('/Admin/EnterpriseSet/bindPublicNumber', null, 'html')
      const status = await api('/Admin/EnterpriseSetRequest/bindingStatus')
      assert.ok(status.mode)
      if (status.mode === 'component')
        assert.ok(Array.isArray(await api('/wechat/open/authorizer/scopes')))
      const c = '/Admin/CouponRequest/'
      for (const path of [
        'addBriefCoupon',
        'couponFitSubbranch?cid=p0-live-offer',
        'preUserCoupon?cid=p0-live-offer',
      ])
        await api('/Admin/Coupon/' + path, null, 'html')
      for (const path of ['readUserCoupon', 'couponUsedSubbranch'])
        assert.ok(Array.isArray((await api(c + path, { coupon_id: 'p0-live-offer' })).rows))
      const cover = (await api(c + 'singleUploadHandle', {}, 'image')).data.uploadpath
      assert.ok(cover)
      const time = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
      const id = (
        await api(c + 'addBriefCouponCfm', {
          cn: '验收简版券',
          ct: 1,
          dn: 2,
          lc: 10,
          cdis: 100,
          pa: 20,
          st: time(1),
          et: time(30),
          ip: cover,
          aw: '门店优惠',
          ins: '满十元可用',
          cd: '演示',
        })
      ).coupon_id
      assert.ok(id)
      const rows = async () => (await api(c + 'readMyCoupon', { page: 1, rows: 50 })).rows
      assert.ok((await rows()).some((x) => x.coupon_id === id))
      assert.match(cover, /^\/media\/merchant\/[0-9a-f]{32}$/)
      for (const host of ['home', 'wemall', 'subbranch']) {
        const response = await browser.newPage({ ignoreHTTPSErrors: true })
        try {
          const image = await response.goto('https://' + host + '.weact.test:8443' + cover)
          assert.equal(image.status(), 200)
          assert.match(image.headers()['content-type'], /^image\/png/)
        } finally {
          await response.close()
        }
      }
      await api(c + 'delMyCoupon', { coupon_id: id })
      assert.ok(!(await rows()).some((x) => x.coupon_id === id))
      const score = '/Admin/ScoreExchangeRequest/'
      const listed = async () =>
        (await api(score + 'getScoreExchangeProduct?rows=100')).rows.filter((x) =>
          ['p1-stock-a', 'p1-stock-b'].includes(x.product_id),
        )
      assert.equal((await listed()).length, 2)
      assert.equal((await api(score + 'removebatch', { proidlist: 'p1-stock-a,p1-stock-b' })).data, true)
      assert.equal((await listed()).length, 0)
      const oid = 'p1-home-collect'
      assert.equal((await api('/Admin/OrderManageRequest/markSend', { oid })).data, oid)
    }
    if (site === 'guideapp') {
      for (const path of [
        'GuideOrder/guideOrderList',
        'ExclusiveService/guideFansList',
        'GuideInfo/guideIDCard?eid=demo-shop&gid=demo-guide',
      ]) {
        const d = await api('/GuideApp/' + path)
        assert.ok(d && typeof d === 'object')
      }
    }
    if (site === 'subbranch')
      assert.ok(
        Array.isArray(
          (
            await api('/Subbranch/CouponEnroll/conditionSearchRecord', {
              searchcontent: '验收',
              page: 1,
              rows: 20,
            })
          ).rows,
        ),
      )
    if (site === 'home') {
      for (const path of ['customerPresent', 'myQuestions?page=1&rows=10', 'profile'])
        await api('/Home/MemberHandle/' + path)
    }
    const eid = 'demo-shop',
      sid = 'demo-branch',
      gid = 'demo-guide'
    if (site === 'wemall') {
      for (const path of ['storeList', 'querySubbranch'])
        assert.ok(
          (await api('/WeMall/Store/' + path + '?eid=' + eid + '&longitude=121.4&latitude=31.2')).data
            .length,
        )
      for (const path of ['queryGuideList', 'queryGuideCommentList'])
        assert.ok((await api('/WeMall/Guide/' + path, { eid, sid, gid })).data)
      const coupons = '/WeMall/CouponRequest/'
      const ticket = (await api(coupons + 'getCouponConfirm', { cid: 'p1-live-offer', sid })).data
      assert.ok(
        ticket && (await api(coupons + 'wallet', { sid })).data.some((x) => x.ticketId === ticket),
      )
    }
    if (['home', 'wemall'].includes(site)) {
      const home = site === 'home',
        root = home ? '/Home' : '/WeMall'
      const oid = 'p1-' + site + '-urge'
      for (let i = 0; i < 2; i++)
        assert.equal((await api(root + '/OrderRequest/remindRefund', { oid })).data, oid)
      const store = { sid: home ? '' : sid }
      const add = await api(root + '/CartRequest/addCart', {
        ...store,
        pid: 'demo-product',
        skuid: home ? 'demo-sku' : 'demo-branch-sku',
        count: 1,
      })
      const cid = add.data.cart_id
      assert.ok(cid)
      await api(root + '/CartRequest/deleteCart', { ...store, cid })
      const view = await api(root + '/Cart/cartView?sid=' + store.sid)
      assert.ok(!view.data.some((x) => x.cart_id === cid))
    }
    await api('/auth/logout', {})
    assert.equal((await api('/auth/status')).authenticated, false)
  } finally {
    await page.context().close()
  }
}
try {
  for (const site of sites) {
    try {
      await verify(site)
    } catch (e) {
      console.error(site, e)
      process.exitCode = 1
    }
  }
} finally {
  await browser.close()
}
