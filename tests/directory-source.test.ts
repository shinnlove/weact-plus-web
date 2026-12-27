import test from 'node:test'
import assert from 'node:assert/strict'
import type { GuideDraft, MerchantApi, Profile } from '@weact/api'
import { guideDirectory } from '../packages/ui/src/guideDirectory'
import { memberDirectory } from '../packages/ui/src/memberDirectory'
import { bindMemberCard, readProfile, updateProfile } from '../apps/wemall/src/live/member'

const merchant: Profile = {
  scope: 'admin',
  name: '测试商户',
  username: 'merchant',
  brand: 'test',
  storeId: '',
  storeName: '总部',
  plan: '',
  role: '',
  menus: [],
  permissions: ['members', 'guides', 'member:points'],
}
const noMock = new Proxy({} as MerchantApi, { get: () => assert.fail('不应访问演示数据') })

test('实体卡绑定只写 memberCard，以原本人档案回读为准，拒绝格式错误和跨账号回执', async () => {
  let status = 2
  let original = 'SC-002'
  let writes = 0
  async function request<T>(path: string, payload?: object): Promise<T> {
    if (path === '/Home/MemberHandle/customerInfo')
      return { customer_id: 'user', original_membercard: original } as T
    assert.equal(path, '/Home/MemberHandle/bindMemberCard')
    assert.deepEqual(Object.fromEntries(payload as URLSearchParams), { memberCard: 'SC-002' })
    writes++
    return { status } as T
  }
  const context = { request }
  await assert.rejects(bindMemberCard(context, 'user', 'bad card'), /卡号限/)
  await assert.rejects(bindMemberCard(context, 'user', 'X'.repeat(33)), /卡号限/)
  assert.equal(writes, 0)
  assert.equal(await bindMemberCard(context, 'user', ' SC-002 '), original)
  await assert.rejects(bindMemberCard(context, 'other', original), /登录账号已变更/)
  status = 1
  assert.equal(await bindMemberCard(context, 'user', original), original)
  original = 'SC-001'
  await assert.rejects(bindMemberCard(context, 'user', 'SC-002'), /未确认实体卡号/)
  status = 0
  await assert.rejects(bindMemberCard(context, 'user', 'SC-002'), /绑卡结果未知/)
})

test('目录只开放本角色的数据源，不把积分商品规则权限用于调整会员积分', () => {
  assert.equal(memberDirectory(noMock, merchant, true).points, false)
  const branch: Profile = { ...merchant, scope: 'subbranch' }
  assert.equal(guideDirectory(noMock, branch, true).read, false)
  assert.equal(memberDirectory(noMock, branch, true).read, false)
  const reader = { ...merchant, permissions: ['member:read', 'guide:read'] }
  assert.equal(guideDirectory(noMock, reader, false).write, false)
  assert.equal(memberDirectory(noMock, reader, false).write, false)
  assert.equal(memberDirectory(noMock, reader, false).accounts, undefined)
})

test('会员分页保留多条件筛选，登记与编辑区分账号和口令，暂停登录只提交目标编号与状态', async (t) => {
  const api = memberDirectory(noMock, merchant, true)
  const forms: { path: string; data: Record<string, string> }[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, options: RequestInit) => {
    if (path === '/auth/status') return Response.json({ authenticated: true, csrfToken: 'token' })
    if (options.method === 'POST') {
      assert.equal(new Headers(options.headers).get('X-CSRF-Token'), 'token')
      forms.push({ path, data: Object.fromEntries(options.body as URLSearchParams) })
      return Response.json({ status: 1, data: 1 })
    }
    const url = new URL(path, 'https://sample.test')
    assert.equal(url.pathname, '/Admin/CustomerRequest/read')
    assert.equal(url.searchParams.get('page'), '3')
    assert.equal(url.searchParams.get('member_level'), '0')
    assert.equal(url.searchParams.get('original_membercard'), '123+456')
    assert.equal(url.searchParams.get('subordinate_shop'), '-1')
    return Response.json({
      total: 21,
      rows: [
        {
          customer_id: 'm',
          customer_name: '顾客',
          register_time: 1700000000,
          original_membercard: '123+456',
          member_level: 0,
          login_suspended: false,
          subordinate_shop: '-1',
          account: 'account',
        },
      ],
    })
  })
  const result = await api.list(3, {
    field: 'original_membercard',
    term: '123+456',
    level: 0,
    store: 'cloud',
    source: 'offline',
    gender: '',
    birthday: null,
    joined: null,
  })
  const row = result.rows[0]
  assert.equal(result.total, 21)
  assert.equal(row.enabled, true)
  assert.equal(row.storeId, 'cloud')
  assert.ok('nickname' in row)
  const credentials = { account: 'member-demo', password: 'test-only-credential' }
  await api.save(row, credentials)
  await api.save(row, credentials, row)
  await api.toggle(row)
  assert.equal(forms[0].path, '/Admin/CustomerRequest/addCustomerConfirm')
  assert.equal(forms[0].data.cacc, credentials.account)
  assert.equal(forms[0].data.shop, '-1')
  assert.equal(forms[1].data.cnum, 'm')
  assert.equal(forms[1].data.cpas, undefined)
  assert.equal(forms[1].data.cacc, undefined)
  assert.deepEqual(forms[2].data, { customerId: 'm', suspended: 'true' })
})
test('导购编辑保留账号，不向服务端额外提交空口令，门店列表剔除云总店', async (t) => {
  const source = guideDirectory(noMock, merchant, true)
  const forms: Record<string, string>[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, options: RequestInit) => {
    if (path === '/auth/status') return Response.json({ authenticated: true, csrfToken: 'token' })
    if (path === '/Admin/GuideManage/addGuideInfo')
      return Response.json([
        { subbranch_id: 'cloud', subbranch_name: '总店' },
        { subbranch_id: 'a', subbranch_name: '测试店' },
      ])
    if (path === '/Admin/GuideManageRequest/editGuideCfm') {
      forms.push(Object.fromEntries(options.body as URLSearchParams))
      return Response.json({ guide_id: 'g' })
    }
    assert.match(path, /searchcondition=account&searchcontent=staff/)
    return Response.json({
      total: 1,
      rows: [{ guide_id: 'g', account: 'staff', guide_name: '员工', subbranch_id: 'a', guide_type: 7 }],
    })
  })
  const page = await source.list(1, { key: 'account', term: 'staff' })
  assert.equal(page.stores.length, 1)
  const draft: GuideDraft = {
    name: '新名字',
    storeId: 'a',
    nickname: '',
    phone: '',
    number: '',
    role: '普通导购',
    level: '普通',
    sex: '未填写',
    birthday: '',
    introduction: '',
  }
  const row = page.rows[0]
  assert.ok('account' in row)
  await source.save(
    draft,
    { account: row.account, password: '', level: '3', typeCode: row.typeCode },
    row,
  )
  assert.equal(forms[0].gid, 'g')
  assert.equal(forms[0].gts, '7')
  assert.equal(forms[0].password, undefined)
})

test('顾客资料按会话回读，保存不传企业、顾客编号或邮箱，拒绝身份不一致的回读', async () => {
  let fields: Record<string, string> = {}
  let customer = 'user'
  let result = 1
  async function request<T>(path: string, payload?: object): Promise<T> {
    if (path === '/Home/MemberHandle/summary')
      return { customer: { customer_id: 'user' }, levels: [] } as T
    if (path === '/Home/MemberHandle/customerInfo')
      return {
        customer_id: customer,
        customer_name: '小叶',
        email: 'viewer@example.test',
        ...fields,
      } as T
    assert.equal(path, '/Home/MemberHandle/customerInfoModify')
    fields = Object.fromEntries(payload as URLSearchParams)
    return { status: result } as T
  }
  const { member } = await readProfile({ request })
  assert.equal(member.email, 'viewer@example.test')
  const change = { ...member, nickname: '冷杉', email: 'changed@example.test', birthday: '2000-01-01' }
  for (result of [1, 2]) {
    const saved = await updateProfile({ request }, change)
    assert.equal(saved.member.nickname, '冷杉')
    assert.equal(saved.member.email, 'viewer@example.test')
    assert.deepEqual(Object.keys(fields).sort(), [
      'birthday',
      'contact_number',
      'customer_address',
      'customer_name',
      'nick_name',
      'sex',
    ])
  }
  result = 0
  await assert.rejects(updateProfile({ request }, change), /未保存/)
  customer = 'another'
  await assert.rejects(readProfile({ request }), /登录账号已变更/)
})
