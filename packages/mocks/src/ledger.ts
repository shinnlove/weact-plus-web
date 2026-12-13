import { seedMembers } from './members'
import { seedGuides } from './guides'
import { seedCoupons } from './coupons'
import { upgradeRefunds } from './refunds'
import { photoReference, resolvePhoto } from './images'
import { seedLedger, withSales, type Ledger } from './fixtures'
import { fail } from './inventory'

// 与旧页面并存时只向新版本写入，避免旧页面保存后覆盖领券、核销或售后记录。
const version = 12
const keyFor = (n: number) => 'weact:demo:stock:v' + n
export const ledgerKey = keyFor(version)

export function sharedLedger(storage: Storage) {
  function persist(db: Ledger) {
    try {
      // 已售量是订单派生值，不写进可单独修改的库存数据。
      storage.setItem(
        ledgerKey,
        JSON.stringify(db, (key, value) => (key === 'sold' ? undefined : photoReference(value))),
      )
    } catch {
      fail(400, '浏览器存储空间不足，未保存本次操作。请减少图片大小后重试')
    }
  }

  function snapshot(): Ledger {
    const stored = storage.getItem(ledgerKey)
    if (stored) return withSales(JSON.parse(stored, resolvePhoto))
    let previous: string | null = null
    // 不改写更早版本的存储。切回旧演示时，旧页面不会把本轮新增的字段覆盖掉。
    for (let i = version - 1; i >= 2 && !previous; i--) previous = storage.getItem(keyFor(i))
    const db: Ledger = previous ? JSON.parse(previous, resolvePhoto) : seedLedger()
    const v1 = !previous && storage.getItem('weact:demo:stock:v1')
    if (v1) {
      const { catalog, documents, sequence } = JSON.parse(v1) as Ledger
      Object.assign(db, { catalog, documents, sequence })
      for (const product of catalog) {
        product.byStore.online ??= product.byStore.cloud.map((s) => ({ ...s, stock: 0, transit: 0 }))
        product.tags ??= []
        product.warningThreshold ??= product.id.startsWith('SC-') ? 3 : 0
      }
      delete db.reviews
      for (const order of db.orders) delete order.reviewed
      // 旧版可能已经撤销授权，不为不存在的仓位生成订单。
      db.orders = db.orders.filter((o) =>
        o.items.every((item) =>
          catalog
            .find((p) => p.id === item.productId)
            ?.byStore[o.storeId]?.some((s) => s.id === item.skuId),
        ),
      )
    }
    // 老账本没有提成、限自提等约定，不能把新版的演示规则套在用户已修改的商品上。
    db.coupons ??= seedCoupons()
    upgradeRefunds(db.orders)
    // 只按旧订单的签收与退款记录重建积分，不向旧订单补写演示导购。
    db.members ??= seedMembers(db.orders)
    db.guides ??= seedGuides()
    persist(db)
    return withSales(db)
  }
  return { snapshot, persist }
}
