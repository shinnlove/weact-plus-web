import { memberCenter } from './member'
import { scoreMember, createMallClient, type MallApi } from '@weact/api'
import { createCustomerBenefits } from '../../../../packages/api/src/liveRefunds'
import { liveCatalog } from './catalog'
import { liveOrders } from './orders'
import { liveTrade } from './trade'
import type { ShopContext } from './context'

export function liveMall(context: ShopContext): MallApi {
  const { opts, mall, eid } = context
  const orders = liveOrders(context)
  return {
    ...createMallClient(opts),
    score: scoreMember(opts, context.checkSession),
    memberCenter: () => memberCenter(context),
    ...liveCatalog(context),
    ...liveTrade(context),
    ...orders,
    ...createCustomerBenefits(opts, mall, eid, orders.order, context.checkSession),
  }
}
