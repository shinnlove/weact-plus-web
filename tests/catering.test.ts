import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { parse } from 'yaml'
import { AxiosError, type AxiosAdapter } from 'axios'
import { cateringClient } from '@weact/api'
import { dispatch, type MockScope } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { sharedLedger } from '../packages/mocks/src/ledger'
import { MemoryStorage } from './memory'

const contract = parse(readFileSync('contracts/catering.yaml', 'utf8'), {
  merge: true,
  maxAliasCount: 2000,
})
const branchRoot = '/Subbranch/CateMenu/'
const menu = '/CateIndustry/MenuView/menu'
const detail = '/CateIndustry/CateView/cateShow2'
const eid = 'demo-cafe',
  sid = 'cafe-jinhua'
const form = 'application/x-www-form-urlencoded'
const ok = { errCode: 0, errMsg: 'ok' }
const schemas = new Ajv({ strict: false, coerceTypes: true })
schemas.addFormat('int32', {
  type: 'number',
  validate: (n: number) => Number.isInteger(n) && n >= -2147483648 && n <= 2147483647,
})
function verify(schema: object, value: unknown) {
  const check = schemas.compile({ ...schema, components: contract.components })
  assert.ok(check(structuredClone(value)), schemas.errorsText(check.errors))
}
async function setup() {
  const storage = new MemoryStorage()
  const ledger = sharedLedger(storage)
  const login = (scope: 'admin' | 'subbranch', name: string) =>
    createMockApi(scope, () => '', storage).login(name, 'weact123')
  const { token } = await login('subbranch', 'cafe.chen')
  const seen = new Set<string>()
  function adapter(scope: MockScope): AxiosAdapter {
    return async (config) => {
      assert.ok(config.withCredentials)
      const method = config.method!,
        path = config.url!
      const [url, qs] = path.split('?')
      const action = contract.paths[url]?.[method]
      assert.ok(action, method + ' ' + path)
      const csrf = config.headers.get('X-CSRF-Token')?.toString()
      const contentType = config.headers.get('Content-Type')?.toString().split(';')[0]
      if (method === 'post') {
        assert.equal(csrf, 'mock-csrf-subbranch')
        assert.equal(contentType, form)
        const fields = Object.fromEntries(new URLSearchParams(config.data))
        assert.ok(!('subbranch_id' in fields || 'e_id' in fields))
        if (url === branchRoot + 'dish') assert.ok(!('soldOut' in fields || 'onShelf' in fields))
        verify(action.requestBody.content[form].schema, fields)
      } else if (url === menu || url === detail) {
        const query = new URLSearchParams(qs)
        assert.equal(query.get('e_id'), eid)
        assert.ok(query.has('subbranch_id'))
        if (url === detail) assert.ok(query.has('cate_id'))
      }
      const packet = await dispatch(
        scope,
        {
          method,
          path,
          csrf,
          contentType,
          body: config.data,
          authorization: config.headers.Authorization?.toString(),
        },
        storage,
      )
      const response = { ...packet, config, headers: {}, statusText: String(packet.status) }
      assert.ok(action.responses[packet.status], method + ' ' + url + ' ' + packet.status)
      if (packet.status !== 200)
        throw new AxiosError<unknown>('Mock HTTP error', undefined, config, undefined, response)
      verify(action.responses[200].content['application/json'].schema, packet.data)
      if (url !== '/auth/status') seen.add(method + ' ' + url)
      else
        assert.deepEqual(packet.data, {
          authenticated: true,
          role: 'BRANCH',
          tenantId: eid,
          branchId: sid,
          userId: 'cafe.chen',
          csrfToken: 'mock-csrf-subbranch',
        })
      return response
    }
  }
  const shop = cateringClient({ token: () => token, adapter: adapter('subbranch') })
  const customer = cateringClient({ token: () => '', adapter: adapter('cateindustry') })
  const get = (path: string) => dispatch('cateindustry', { method: 'GET', path }, storage)
  function post(
    op: string,
    body: string,
    headers: { csrf?: string; contentType?: string; authorization?: string } = {},
  ) {
    return dispatch(
      'subbranch',
      {
        method: 'POST',
        path: branchRoot + op,
        body,
        contentType: form,
        csrf: 'mock-csrf-subbranch',
        authorization: 'Bearer ' + token,
        ...headers,
      },
      storage,
    )
  }
  return { login, ledger, storage, shop, customer, get, post, seen }
}

// 对照 BranchMenuMysqlTest 的独立门店、可见性、改价换图与授权失效场景。
test('空店开菜单，创建时下架。上架、沽清和分类开关相互独立，维护档案保留状态及封面', async () => {
  const { ledger, shop, customer, seen } = await setup()
  const db = ledger.snapshot()
  db.catering = {
    open: true,
    grant: true,
    menu: {
      branchName: '山岚咖啡 · 金华店',
      rootName: null,
      rootNavId: null,
      categories: [],
      dishes: [],
    },
  }
  ledger.persist(db)
  assert.equal((await shop.read()).rootNavId, null)
  assert.deepEqual(await shop.open('金华店菜单'), ok)
  const root = (await shop.read()).rootNavId
  assert.ok(root)
  await assert.rejects(shop.open('重复开通'), { status: 409 })
  assert.deepEqual(await shop.category({ name: '手冲', sort: 20, enabled: true }), ok)
  await shop.category({ name: '意式', sort: 10, enabled: true })
  const [first, second] = (await shop.read()).categories
  assert.equal(first.name, '意式')
  const sample = {
    categoryId: first.categoryId,
    name: '金华特调',
    dishType: 1,
    price: '25.00',
    unitName: '杯',
    imagePath: '/cafe/latte.webp',
  }
  assert.deepEqual(await shop.dish({ ...sample, onShelf: true } as typeof sample), ok)
  const [dish] = (await shop.read()).dishes
  const id = dish.dishId
  assert.equal(dish.onShelf, false)
  assert.equal(dish.memberPrice, 0)
  const invisible = async () => {
    assert.deepEqual((await customer.menu(eid, sid)).dishes, [])
    await assert.rejects(customer.detail(eid, sid, id), { status: 404 })
  }
  await invisible()
  assert.deepEqual(await shop.shelf(id, true), ok)
  assert.equal((await customer.menu(eid, sid, root)).dishes[0].dishid, id)
  assert.deepEqual(await shop.supply(id, true), ok)
  await invisible()
  const edit = {
    ...sample,
    dishId: id,
    categoryId: second.categoryId,
    price: '28.50',
    memberPrice: '26.00',
    imagePath: '/cafe/orange.webp',
  }
  await shop.dish(edit)
  await shop.dish({ ...edit, imagePath: '' })
  const revised = (await shop.read()).dishes[0]
  assert.equal(revised.soldOut, true)
  assert.equal(revised.onShelf, true)
  await invisible()
  await shop.supply(id, false)
  assert.deepEqual(await customer.detail(eid, sid, id), {
    dishid: id,
    categoryId: second.categoryId,
    dName: sample.name,
    dUnitName: '杯',
    dPrice: 28.5,
    dSpecialPrice: 26,
    dDescribe: null,
    dIsHot: 0,
    dTaste: '大众',
    dPicture: edit.imagePath,
    dPictureBig: edit.imagePath,
    dIsSpecial: 1,
    dSubCount: 0,
    allShopInfo: '',
  })
  await shop.category({ ...second, enabled: false })
  await invisible()
  assert.equal((await shop.read()).dishes[0].onShelf, true)
  await shop.category(second)
  await shop.shelf(id, false)
  await shop.supply(id, false)
  await invisible()
  assert.deepEqual(
    seen,
    new Set([
      'get ' + menu,
      'get ' + detail,
      'get ' + branchRoot + 'read',
      ...['open', 'category', 'dish', 'shelf', 'supply'].map((op) => 'post ' + branchRoot + op),
    ]),
  )
})

test('旧导航直达只读指定分类，缺少店铺和导航不泄漏门店菜单，异店或停业分店不能凭菜号访问', async () => {
  const { ledger, shop, customer, get } = await setup()
  const full = await customer.menu(eid, sid)
  const [first] = full.categories
  assert.equal(full.dishes.length, 7)
  assert.deepEqual(await customer.menu(eid, ''), { categories: [], dishes: [] })
  assert.deepEqual(await customer.menu(eid, '', first.father_nav_id), full)
  const category = await customer.menu(eid, '', first.nav_id)
  assert.deepEqual(category.categories, [first])
  assert.deepEqual(
    category.dishes,
    full.dishes.filter((d) => d.categoryId === first.nav_id),
  )
  const id = full.dishes[0].dishid
  assert.deepEqual(await customer.detail(eid, '', id), full.dishes[0])
  await assert.rejects(customer.detail(eid, 'other', id), { status: 404 })
  assert.equal((await get(menu + '?e_id=other&subbranch_id=' + sid)).status, 404)
  assert.equal((await get(menu + '?subbranch_id=' + sid)).status, 400)
  assert.equal((await get(menu + '?e_id=' + eid + '&subbranch_id=%20' + sid)).status, 400)
  await shop.supply(id, false)
  const db = ledger.snapshot()
  db.catering!.grant = false
  ledger.persist(db)
  await assert.rejects(shop.read(), { status: 403 })
  await assert.rejects(shop.supply(id, true), { status: 409 })
  assert.equal((await customer.detail(eid, sid, id)).dishid, id)
  db.catering!.open = false
  ledger.persist(db)
  await assert.rejects(customer.menu(eid, sid), { status: 404 })
  await assert.rejects(customer.detail(eid, sid, id), { status: 404 })
})

test('分店服务端验证会话、请求格式、权限及菜单归属，拒绝越界菜品与无效金额', async () => {
  const { login, storage, shop, post } = await setup()
  const original = await shop.read()
  const [dish] = original.dishes
  for (const [scope, name] of [
    ['admin', 'suchuan.ops'],
    ['subbranch', 'jinhua.chen'],
  ] as const) {
    const { token } = await login(scope, name)
    const request = { method: 'GET', path: branchRoot + 'read', authorization: 'Bearer ' + token }
    assert.equal((await dispatch(scope, request, storage)).status, 403)
    const write = {
      ...request,
      method: 'POST',
      path: branchRoot + 'supply',
      contentType: form,
      csrf: 'mock-csrf-' + scope,
      body: 'dishId=' + dish.dishId + '&soldOut=true&subbranch_id=' + sid,
    }
    assert.equal((await dispatch(scope, write, storage)).status, 403)
  }
  assert.equal(
    (await post('shelf', 'dishId=' + dish.dishId + '&onShelf=false', { csrf: '' })).status,
    403,
  )
  assert.equal((await post('dish', '{}', { contentType: 'application/json' })).status, 415)
  for (const value of ['28.506', '28.500', '10000000', '0'])
    assert.equal(
      (
        await post(
          'dish',
          'name=test&unitName=x&dishType=0&categoryId=' + dish.categoryId + '&price=' + value,
        )
      ).status,
      400,
    )
  assert.equal(
    (
      await post(
        'dish',
        'name=test&unitName=x&dishType=0&categoryId=' +
          dish.categoryId +
          '&price=2&imagePath=/../not-allowed.jpg',
      )
    ).status,
    400,
  )
  assert.equal((await post('category', 'name=A&sort=-1&enabled=true')).status, 400)
  await assert.rejects(shop.dish({ ...dish, categoryId: 'other' }), { status: 409 })
  await assert.rejects(shop.dish({ ...dish, dishId: 'foreign' }), { status: 409 })
  await assert.rejects(shop.supply('foreign', true), { status: 409 })
  await assert.rejects(shop.shelf('foreign', false), { status: 409 })
  assert.deepEqual(await shop.read(), original)
})
