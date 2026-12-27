// 仅连接本机合成商家。修改与删除均使用本次新增时返回的编号，不依赖演示数据的行顺序。
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { launch, login } from './live-browser.mjs'

const browser = await launch()
const key = randomUUID().replaceAll('-', '').slice(0, 10)
const branches = 'SubbranchRequest/'
const guides = 'GuideManageRequest/'
const customers = 'CustomerRequest/'
const levels = 'MemberInfoRequest/'
const nav = 'NavigationMenuRequest/'
const failures = []
let page
async function check(label, work) {
  try {
    await work()
    console.log(label, '通过')
  } catch (error) {
    console.error(label, error.message)
    failures.push(label)
  }
}
async function request(path, values = {}, mode = 'get') {
  const packet = await page.evaluate(
    async ({ path, values, mode }) => {
      if (location.origin !== 'https://admin.weact.test:8443') throw Error('只允许本机演示站点')
      const session = await (await fetch('/auth/status', { cache: 'no-store' })).json()
      if (!session.csrfToken || session.role !== 'MERCHANT' || session.tenantId !== 'demo-shop')
        throw Error('请使用本机演示商家')
      const headers = { Accept: 'application/json' }
      const url = new URL('/Admin/' + path, location.origin)
      let body
      if (mode === 'get') url.search = new URLSearchParams(values).toString()
      else {
        headers['X-CSRF-Token'] = session.csrfToken
        if (mode === 'json') {
          headers['Content-Type'] = 'application/json'
          body = JSON.stringify(values)
        } else if (mode === 'image') {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 128
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = '#486050'
          ctx.fillRect(0, 0, 128, 128)
          ctx.fillStyle = '#fafafa'
          ctx.fillRect(36, 36, 56, 56)
          const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
          body = new FormData()
          body.append('file', blob, 'branch.png')
        } else body = new URLSearchParams(values)
      }
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers,
        body,
        redirect: 'error',
        cache: 'no-store',
      })
      return { status: response.status, result: await response.json().catch(() => null) }
    },
    { path, values, mode },
  )
  const { status, result } = packet
  assert.equal(status, 200, path + ' HTTP ' + status)
  assert.ok(result && !result.errCode, path + ' ' + (result?.errMsg || '接口未返回有效结果'))
  return result
}
const post = (path, values) => request(path, values, 'form')
function fresh(id) {
  assert.match(id, /^[a-zA-Z0-9_-]{1,32}$/)
  assert.ok(!id.startsWith('demo-'))
  return id
}
async function navigation() {
  const title = '联调栏目' + key
  const { data } = await request(
    nav + 'addNavConfirm',
    { nav_name: title, nav_type_selected: 2, father_nav_selected: '-1' },
    'json',
  )
  const nav_id = fresh(data)
  const read = async () =>
    (await request(nav + 'allNavInit', { id: '-1' })).data.find((row) => row.nav_id === nav_id)
  assert.equal((await read()).nav_name, title)
  try {
    const changes = { nav_id, nav_name: title + '改', nav_order: 4, temporary_stop: 1 }
    assert.equal((await post(nav + 'editNavConfirm', changes)).data, nav_id)
    const saved = await read()
    for (const [field, value] of Object.entries(changes)) assert.equal(saved[field], value)
  } finally {
    assert.equal((await post(nav + 'deleteNav', { nav_id })).data, nav_id)
    assert.equal(await read(), undefined)
  }
}
async function membership(sid) {
  const lv = 1000 + Number.parseInt(key.slice(0, 5), 16)
  const level = { lv, ln: '临时会员' + key, bd: '测试等级', mc: 5 }
  const created = await post(levels + 'setLevelConfirm', level)
  assert.equal(created.status, 1)
  const mp = fresh(created.member_level_id)
  const readLevel = async () =>
    (await request(levels + 'allMemberLevel', { page: 1, rows: 100 })).rows.find(
      (row) => row.member_level_id === mp,
    )
  try {
    const renamed = level.ln + '改'
    assert.equal(
      (await post(levels + 'setLevelConfirm', { ...level, ln: renamed, mp, ef: 1 })).status,
      1,
    )
    assert.equal((await readLevel()).level_name, renamed)
    const member = { cnam: '验收会员' + key, card: key, shop: '-1', clev: 0, csex: 0 }
    const registered = await post(customers + 'addCustomerConfirm', {
      ...member,
      cacc: 'temp' + key,
      cpas: randomUUID(),
    })
    assert.equal(registered.status, 1)
    const customer_id = fresh(registered.customer_id)
    const read = () => request(customers + 'read', { customer_id, page: 1 })
    try {
      const changes = { ...member, cnum: customer_id, cnam: member.cnam + '改', shop: sid, clev: lv }
      assert.equal((await post(customers + 'editCustomerConfirm', changes)).status, 1)
      const result = await read()
      assert.equal(result.total, 1)
      const row = result.rows[0]
      assert.equal(row.customer_id, customer_id)
      assert.equal(row.customer_name, changes.cnam)
      assert.equal(row.member_level, lv)
      assert.equal(row.level_name, renamed)
      assert.equal(row.subordinate_shop, sid)
      assert.equal(row.original_membercard, key)
    } finally {
      assert.equal((await post(customers + 'del', { customer_id })).success, true)
      assert.equal((await read()).total, 0)
    }
  } finally {
    assert.equal((await post(levels + 'delLevelConfirm', { mp })).status, 1)
    assert.equal(await readLevel(), undefined)
  }
}
async function seller(sid) {
  const profile = { gsi: sid, gac: 'staff' + key, gna: '临时导购' + key, gni: '测试', gls: 1, gts: 0 }
  const added = await post(guides + 'addGuideCfm', { ...profile, password: randomUUID() })
  const gid = fresh(added.guide_id)
  const read = () =>
    request(guides + 'read', { page: 1, searchcondition: 'account', searchcontent: profile.gac })
  try {
    const gna = profile.gna + '改'
    assert.equal((await post(guides + 'editGuideCfm', { ...profile, gid, gna })).guide_id, gid)
    const result = await read()
    assert.equal(result.total, 1)
    assert.equal(result.rows[0].guide_id, gid)
    assert.equal(result.rows[0].guide_name, gna)
    assert.equal(result.rows[0].subbranch_id, sid)
    assert.deepEqual((await request(guides + 'getGuideOrder', { gid })).data.detaillist, [])
  } finally {
    assert.equal((await post(guides + 'del', { rowgdata: gid })).count, 1)
    assert.equal((await read()).total, 0)
  }
}
try {
  page = await login(browser, 'admin', 'merchant')
  await check('企业菜单及会员统计', async () => {
    const { data } = await request('Enterprise/main')
    assert.ok(Array.isArray(data.menus))
    assert.ok(data.allcuscount >= 1 && data.todaycuscount >= 0 && data.couponcount >= 0)
  })
  await check('导航创建、编辑停用、删除和回读', navigation)
  const sn = '临时门店' + key
  const created = await request(
    branches + 'addSubbranchConfirm',
    { sn, sc: key, prov: '浙江省', city: '金华市', area: '婺城区', addr: '验收路一号', sd: '本机演示' },
    'json',
  )
  assert.equal(created.status, 1)
  const sid = fresh(created.sid)
  const readBranch = () =>
    post(branches + 'readSubbranches', {
      page: 1,
      rows: 10,
      searchcondition: 'subbranch_id',
      searchcontent: sid,
      sort: 'add_time',
      order: 'desc',
    })
  assert.equal((await readBranch()).rows[0].subbranch_name, sn)
  await check('门店图片上传、保存和回读', async () => {
    const { data } = await request(branches + 'subImgUpload', {}, 'image')
    assert.ok(data.uploadpath)
    assert.equal(
      (
        await request(
          branches + 'editSubbranchConfirm',
          { sid, sn, lop: data.uploadpath, sip: data.uploadpath },
          'json',
        )
      ).status,
      1,
    )
    const row = (await readBranch()).rows[0]
    assert.equal(row.image_path, data.uploadpath)
    assert.equal(row.signs_path, data.uploadpath)
  })
  await check('导购档案编辑、订单查询、停用和回读', () => seller(sid))
  await check('会员等级设置、会员编辑、归属调整、清理和回读', () => membership(sid))
  await check('临时门店删除和回读', async () => {
    assert.equal((await post(branches + 'delSubbranch', { sid })).errCode, 0)
    assert.equal((await readBranch()).total, 0)
  })
  assert.deepEqual(failures, [])
} finally {
  await browser.close()
}
