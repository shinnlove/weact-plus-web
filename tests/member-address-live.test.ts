import test from 'node:test'
import assert from 'node:assert/strict'
import { liveTrade } from '../apps/wemall/src/live/trade'
import type { ShopContext } from '../apps/wemall/src/live/context'

const draft = {
  receiver: '测试顾客',
  phone: '0579-12345678',
  province: '浙江省',
  city: '金华市',
  district: '婺城区',
  detail: '测试路一号',
  isDefault: true,
}

for (const mall of ['Home', 'WeMall'] as const) {
  test(mall + ' 地址新增和编辑为 JSON，删除使用表单编码，每次成功以同站回读为准', async () => {
    let records: object[] = []
    const calls: string[] = []
    const root = '/' + mall + '/'
    const request: ShopContext['request'] = async <T>(url: string, body?: object) => {
      assert.ok(url.startsWith(root))
      const path = url.slice(root.length)
      calls.push(path)
      if (path === 'CustomerCenter/deliveryInfo') return { data: records } as T
      if (path === 'CustomerRequest/deleteDeliveryInfo') {
        assert.ok(body instanceof URLSearchParams)
        assert.equal(body.get('deliveryinfo_id'), 'one')
        records = []
      } else {
        const expected = {
          deliveryinfo_id: records.length ? 'one' : undefined,
          receive_person: draft.receiver,
          contact_number: draft.phone,
          province: draft.province,
          city: draft.city,
          region: draft.district,
          receive_address: records.length ? '二号' : draft.detail,
          default_selected: true,
        }
        assert.deepEqual(body, expected)
        records = [{ ...expected, deliveryinfo_id: 'one', default_selected: 1 }]
      }
      return { data: 'one' } as T
    }
    const client = liveTrade({
      mall,
      request,
      sid: mall === 'Home' ? '' : 's1',
      eid: 'sample',
      opts: { token: () => '' },
      checkSession: () => {},
    })
    const [created] = await client.createAddress(draft)
    assert.equal(created.id, 'one')
    assert.equal(created.isDefault, true)
    const [edited] = await client.updateAddress('one', { ...draft, detail: '二号', version: 0 })
    assert.equal(edited.detail, '二号')
    assert.deepEqual(await client.deleteAddress('one', 0), [])
    assert.deepEqual(
      calls,
      ['add', 'edit', 'delete'].flatMap((op) => [
        'CustomerRequest/' + op + 'DeliveryInfo',
        'CustomerCenter/deliveryInfo',
      ]),
    )
    const stale = liveTrade({
      mall,
      sid: '',
      eid: 'sample',
      opts: { token: () => '' },
      checkSession: () => {},
      request: async <T>(url: string) => ({ data: url.endsWith('/deliveryInfo') ? [] : 'one' }) as T,
    })
    await assert.rejects(() => stale.createAddress(draft), /重新加载后核对/)
  })
}
