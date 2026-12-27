import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStorage } from './memory'
import { createMockApi } from '../packages/mocks/src/engine'
import { dispatch, officeTransaction, changePassword } from '../packages/mocks/src'
const root = '/Admin/CateManageRequest/'
test('商家菜品限对应商家，创建默认下架，批量拒绝异店，编辑保留独立上架状态，移除后不可更新', async () => {
  const storage = new MemoryStorage()
  async function connection(scope: 'admin' | 'subbranch', user: string) {
    const { token } = await createMockApi(scope, () => '', storage).login(user, 'weact123')
    return async (op: string, values?: Record<string, string>, csrf = true) =>
      dispatch(
        scope,
        {
          path: root + op,
          method: values ? 'POST' : 'GET',
          authorization: 'Bearer ' + token,
          csrf: csrf ? 'mock-csrf-' + scope : '',
          contentType: 'application/x-www-form-urlencoded',
          body: values ? new URLSearchParams(values).toString() : undefined,
        },
        storage,
      )
  }
  const shop = await connection('admin', 'cafe.owner')
  const branch = await connection('subbranch', 'cafe.chen')
  const fabric = await connection('admin', 'suchuan.ops')
  for (const other of [branch, fabric]) assert.equal((await other('read')).status, 403)
  const base = { cid: 'tea-1', cun: 'tea', cna: '茉莉春茶', cpr: '18', mpr: '17.50', una: '杯' }
  assert.equal((await shop('addCateConfirm', base, false)).status, 403)
  assert.equal((await shop('addCateConfirm', { ...base, cun: 'foreign' })).status, 404)
  assert.equal((await shop('addCateConfirm', { ...base, cun: 'root' })).status, 409)
  assert.equal((await shop('read?page=100001&rows=20')).status, 400)
  assert.equal((await shop('read?page=1&rows=101')).status, 400)
  for (const bad of [
    { cpr: '-1' },
    { mpr: '9.990' },
    { mip: '//outside.invalid' },
    { mii: '/../../x' },
  ] as Record<string, string>[])
    assert.equal((await shop('addCateConfirm', { ...base, ...bad })).status, 400)
  assert.deepEqual((await shop('addCateConfirm', base)).data, { errCode: 0, cate_id: base.cid })
  const search = async () =>
    (await shop('searchCate?page=1&rows=20&searchcontent=' + encodeURIComponent('茉莉'))).data
  assert.equal((await shop('cateFromShelf', { rowdata: 'tea-1,missing', type: 'on' })).status, 404)
  const categories = [
    { nav_id: 'coffee', nav_name: '咖啡' },
    { nav_id: 'bakery', nav_name: '烘焙' },
    { nav_id: 'tea', nav_name: '茶饮' },
  ]
  assert.deepEqual(await search(), {
    total: 1,
    categories,
    rows: [
      {
        cate_id: 'tea-1',
        cate_name: '茉莉春茶',
        nav_id: 'tea',
        price: 18,
        member_price: 17.5,
        unit_name: '杯',
        off_shell: 1,
        hot_level: 0,
        cate_type: 0,
        unit: 0,
        brief_description: '',
        description: '',
        recommend_level: 0,
        is_new: 0,
        is_popular: 0,
        macro_path: '',
        micro_path: '',
      },
    ],
  })
  assert.equal((await shop('cateFromShelf', { rowdata: base.cid, type: 'on' })).status, 200)
  assert.equal((await shop('editCateConfirm', { ...base, mpr: '12' })).status, 200)
  assert.equal(((await search()) as { rows: { off_shell: number }[] }).rows[0].off_shell, 0)
  assert.equal((await shop('cateMarkPop', { rowdata: base.cid, label: 'ok' })).status, 400)
  assert.equal((await shop('cateMarkPop', { rowdata: base.cid, lable: 'ok' })).status, 200)
  assert.equal((await shop('delCate', { rowdata: base.cid })).status, 200)
  assert.deepEqual(await search(), { total: 0, categories, rows: [] })
  assert.equal((await shop('editCateConfirm', base)).status, 404)
})
test('演示空间按账号重验权限，旧页写入冲突，密码修改撤销其他窗口的写权限', async () => {
  const storage = new MemoryStorage(),
    api = createMockApi('admin', () => '', storage)
  const user = async (name: string) => (await api.login(name, 'weact123')).token
  const [a, b, limited, other] = await Promise.all(
    ['suchuan.ops', 'suchuan.ops', 'suchuan.plus', 'cafe.owner'].map(user),
  )
  const run = (token: string, revision?: string) =>
    officeTransaction(
      storage,
      token,
      'sites',
      () => ({ title: '原陈列' }),
      revision
        ? {
            revision,
            apply: (data) => {
              data.title = '新陈列'
            },
          }
        : undefined,
    )
  const first = await run(a)
  await run(b, first.revision)
  await assert.rejects(run(a, first.revision), /其他窗口/)
  for (const token of [limited, other]) await assert.rejects(run(token), /权限/)
  await changePassword(storage, a, 'weact123', 'abc_4567')
  await assert.rejects(run(b), /已更新/)
  await assert.rejects(user('suchuan.ops'), /不正确/)
  assert.equal((await run((await api.login('suchuan.ops', 'abc_4567')).token)).data.title, '新陈列')
})
