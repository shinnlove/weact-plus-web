import { spring, type Category, type CategoryDraft, type MerchantApi } from '@weact/api'
import { ledger } from './productSource'

type Navigation = {
  nav_id: string
  father_nav_id: string
  nav_type: number
  nav_name: string
  nav_order: number
  temporary_stop: number
  nav_level: number
}
const request = spring({ token: () => '' })
async function send<T>(method: string, data?: object) {
  const r = await request<{ data: T }>('/Admin/NavigationMenuRequest/' + method, data)
  return r.data
}

const read = (parent = '-1') => send<Navigation[]>('allNavInit?id=' + encodeURIComponent(parent))
const goods = (n: Navigation) => n.nav_type === 2 || n.nav_type === 5
function asCategory(n: Navigation, refs = 0): Category {
  const isRoot = n.nav_level === 1
  return {
    id: n.nav_id,
    isRoot,
    parentId: isRoot ? undefined : n.father_nav_id,
    kind: n.nav_type === 2 ? 'apparel' : 'general',
    name: n.nav_name,
    sortOrder: n.nav_order,
    paused: !!n.temporary_stop,
    description: '',
    references: refs,
    recycled: 0,
    version: 0,
  }
}

// 旧接口只有父节点查询，避免把微站及跳转栏目混入商品分类。
export function navigationApi(): Partial<MerchantApi> {
  const before = new Map<string, Navigation>()
  async function categories() {
    const [parents, products] = await Promise.all([read(), ledger()])
    const roots = parents.filter(goods)
    const list = [...roots]
    for (let i = 0; i < roots.length; i += 4) {
      const children = await Promise.all(roots.slice(i, i + 4).map((p) => read(p.nav_id)))
      list.push(...children.flat().filter(goods))
    }
    const counts = new Map<string, number>()
    for (const p of products) counts.set(p.nav_id, (counts.get(p.nav_id) || 0) + 1)
    before.clear()
    return list.map((n) => {
      before.set(n.nav_id, n)
      return asCategory(n, counts.get(n.nav_id))
    })
  }
  async function unchanged(id: string) {
    const old = before.get(id)
    const row = old && (await read(old.father_nav_id)).find((n) => n.nav_id === id)
    if (
      !row ||
      !old ||
      row.nav_name !== old.nav_name ||
      row.nav_order !== old.nav_order ||
      row.temporary_stop !== old.temporary_stop
    )
      throw Error('分类资料已变化，请刷新列表后重试')
    return row
  }
  async function verify(id: string, parent: string, d: CategoryDraft) {
    const saved = (await read(parent)).find((n) => n.nav_id === id)
    if (
      !saved ||
      saved.nav_name !== d.name ||
      saved.nav_order !== d.sortOrder ||
      !!saved.temporary_stop !== !!d.paused
    )
      throw Error('未能核对最新分类，请关闭并刷新列表，避免重复提交')
    return asCategory(saved)
  }
  return {
    categories,
    async createCategory(d) {
      const parent = d.parentId || '-1'
      if (d.parentId) await unchanged(d.parentId)
      const id = await send<string>('addNavConfirm', {
        father_nav_selected: parent,
        nav_type_selected: d.kind === 'apparel' ? 2 : 5,
        nav_name: d.name,
        nav_order: d.sortOrder,
        temporary_stop: d.paused ? 1 : 0,
      })
      return verify(id, parent, d)
    },
    async updateCategory(id, d) {
      const old = await unchanged(id)
      if ((d.parentId || '-1') !== old.father_nav_id) throw Error('已有分类不能直接移动，请重新选择')
      const result = await send<string>(
        'editNavConfirm',
        new URLSearchParams({
          nav_id: id,
          nav_name: d.name,
          nav_order: String(d.sortOrder),
          temporary_stop: d.paused ? '1' : '0',
        }),
      )
      if (result !== id) throw Error('编辑回执异常，请刷新核对')
      return verify(id, old.father_nav_id, d)
    },
    async deleteCategory(id) {
      const old = await unchanged(id)
      const result = await send<string>('deleteNav', new URLSearchParams({ nav_id: id }))
      if (result !== id || (await read(old.father_nav_id)).some((n) => n.nav_id === id))
        throw Error('删除未获确认，请刷新列表核对')
    },
  }
}
