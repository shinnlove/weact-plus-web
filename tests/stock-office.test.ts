import test from 'node:test'
import assert from 'node:assert/strict'
import type { MerchantApi, Movement, Profile } from '@weact/api'
import { createMockApi } from '../packages/mocks/src/engine'
import { stockOffice } from '../packages/ui/src/stockOffice'
import { MemoryStorage } from './memory'

const profile = {
  scope: 'admin',
  storeId: '',
  permissions: ['inventory:dispatch', 'inventory:settle'],
} as Profile
const receipt = {
  id: 'd',
  source: '',
  target: 'a',
  sourceName: '云库',
  targetName: '分店',
  sku: 's',
  productId: 'p',
  quantity: 2,
  state: 'PENDING',
  created: 1700000000,
}
const move = { productId: 'p', targetId: 'a', note: '', lines: [{ skuId: 's', quantity: 2 }] }

test('仓库查询丢弃翻页预读行，只允许把有货的规格发到有货位的门店', async () => {
  const calls: string[] = []
  const office = stockOffice({} as MerchantApi, profile, async <T>(url: string) => {
    calls.push(url)
    if (url.includes('options?'))
      return Array.from({ length: 21 }, (_, i) => ({
        sku: String(i),
        productId: 'p',
        available: i < 2 ? 1 : 0,
      })) as T
    return [{ id: url.endsWith('0') ? 'a' : 'b', name: '门店' }] as T
  })
  const page = await office.catalog('外套', 1)
  assert.equal(page.more, true)
  assert.equal(page.items[0].skus.length, 20)
  const targets = await office.destinations(page.items[0])
  assert.deepEqual(
    targets.map((t) => t.accepts),
    [['0'], ['1']],
  )
  assert.equal(calls.length, 3)
})
test('出库响应中断后同数量重试复用原键，回执与规格不匹配时不报成功', async () => {
  const keys: string[] = []
  const office = stockOffice(
    {} as MerchantApi,
    profile,
    async <T>(url: string, body?: URLSearchParams) => {
      assert.equal(url, '/Admin/Inventory/dispatch')
      keys.push(body!.get('key')!)
      if (keys.length === 1) throw Error('连接中断')
      return (keys.length === 2 ? receipt : { ...receipt, sku: 'wrong' }) as T
    },
  )
  const rows: Movement[] = []
  const send = () => office.dispatch(move, (m) => rows.push(m))
  await assert.rejects(send(), /连接中断/)
  await send()
  await assert.rejects(send(), /回执不匹配/)
  assert.ok(keys[0])
  assert.equal(keys[0], keys[1])
  assert.notEqual(keys[1], keys[2])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].canReceive, false)
  assert.equal(rows[0].canCancel, true)
})
test('Java 门店只处理入库单，拒收后核验结案状态', async () => {
  const office = stockOffice(
    {} as MerchantApi,
    { ...profile, scope: 'subbranch', storeId: 'a' },
    async <T>(url: string, body?: URLSearchParams) => {
      if (!body) return [receipt] as T
      assert.equal(url, '/Subbranch/Inventory/settle')
      assert.deepEqual(Object.fromEntries(body), { id: 'd', state: 'REJECTED' })
      return { ...receipt, state: 'REJECTED' } as T
    },
  )
  const {
    rows: [doc],
  } = await office.ledger(1, true)
  await assert.rejects(office.settle(doc, 'cancelled'), /无权/)
  const final = await office.settle(doc, 'rejected')
  assert.equal(final.status, 'rejected')
  assert.equal(final.canReceive, false)
})
test('分店退回云库，拒收恢复原库存，签收只入账一次', async () => {
  const store = new MemoryStorage()
  async function signIn(scope: 'admin' | 'subbranch', user: string) {
    let token = ''
    const api = createMockApi(scope, () => token, store)
    token = (await api.login(user, 'weact123')).token
    return api
  }
  const admin = await signIn('admin', 'suchuan.ops')
  const branch = await signIn('subbranch', 'jinhua.chen')
  const productId = 'SC-26103'
  const skuId = productId + '-OT-M'
  const send = () =>
    branch.move({ productId, targetId: 'cloud', lines: [{ skuId, quantity: 2 }], note: '' })
  async function amounts(api: Pick<MerchantApi, 'products'>) {
    const sku = (await api.products()).find((p) => p.id === productId)!.skus.find((s) => s.id === skuId)!
    return [sku.stock, sku.transit]
  }
  const doc = await send()
  assert.deepEqual(await amounts(admin), [96, 2])
  await assert.rejects(branch.reject(doc.id), { status: 403 })
  assert.equal((await admin.reject(doc.id)).status, 'rejected')
  assert.deepEqual(await amounts(admin), [96, 0])
  assert.deepEqual(await amounts(branch), [8, 0])
  const next = await send()
  await admin.receive(next.id)
  await assert.rejects(admin.receive(next.id), { status: 409 })
  assert.deepEqual(await amounts(admin), [98, 0])
  assert.deepEqual(await amounts(branch), [6, 0])
})

test('ERP 并发读取只拉一份库存，区分总库、线上与门店，入库回读异常要求人工核对', async (t) => {
  const { default: axios } = await import('axios')
  const previous = axios.defaults.adapter
  t.after(() => {
    axios.defaults.adapter = previous
  })
  const write: Record<string, string>[] = []
  let balanceReads = 0
  let online = 19
  const pending = Array.from({ length: 21 }, (_, i) => ({
    id: String(i),
    sku: 's',
    state: 'PENDING',
    target: 'a',
    quantity: 1,
  }))
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url === '/Admin/Console/actions') return Response.json(['allocate', 'inventory:grant'])
    if (url.startsWith('/Admin/Inventory/ledger?'))
      return Response.json(url.endsWith('page=1') ? pending : pending.slice(20))
    assert.equal(url, '/Admin/SubbranchProduct/distributeProduct?pid=p')
    return Response.json({
      branches: [
        { subbranch_id: 'a', distribution_enabled: 1 },
        { subbranch_id: 'b', distribution_enabled: 0 },
      ],
      branch_sku: [{ subbranch_id: 'a', sizecolor_id: 's', available: 3 }],
    })
  })
  axios.defaults.adapter = async (config) => {
    const response = (data: unknown) => ({ config, data, status: 200, statusText: 'OK', headers: {} })
    switch (config.url) {
      case '/auth/status':
        return response({ authenticated: true, csrfToken: 'test' })
      case '/Admin/ProductManageRequest/getAllProduct':
        return response({ rows: [{ product_id: 'p', product_name: '外套' }], total: 1 })
      case '/Admin/ProductManageRequest/getProductStorage':
        balanceReads++
        return response({
          data: {
            detaillist: [
              {
                sizecolor_id: 's',
                central_total_left: 5,
                central_total_sell: 2,
                sku_storage_left: online,
                sell_amount: 0,
              },
            ],
          },
        })
      case '/Admin/ProductManageRequest/setNewStorage': {
        const fields = Object.fromEntries(new URLSearchParams(config.data))
        write.push(fields)
        online += Number(fields.nosa)
        return response({ data: fields.scid })
      }
      default:
        throw Error('未预期的请求 ' + config.url)
    }
  }
  const { erpProducts, receiveStock } = await import('../apps/admin/src/pages/catalog/erpSource')
  const [cloud, web, a, b] = await Promise.all(['cloud', 'online', 'a', 'b'].map(erpProducts))
  assert.equal(balanceReads, 1)
  assert.deepEqual(
    [cloud, web, a].map((rows) => rows[0].skus[0].stock),
    [5, 19, 3],
  )
  assert.equal(a[0].skus[0].transit, 21)
  assert.equal(a[0].skus[0].sold, undefined)
  assert.deepEqual(b, [])
  const input = { storeId: 'online' as const, skuId: 's', quantity: 2, reason: '', expectedStock: 19 }
  assert.equal((await receiveStock('p', input)).skus[0].stock, 21)
  await assert.rejects(receiveStock('p', input), /库存已变更/)
  assert.deepEqual(write, [{ scid: 's', nosa: '2', ncsa: '0' }])
  await assert.rejects(receiveStock('p', { ...input, storeId: 'cloud', expectedStock: 5 }), {
    requiresRefresh: true,
  })
  assert.deepEqual(write[1], { scid: 's', nosa: '0', ncsa: '2' })
})
