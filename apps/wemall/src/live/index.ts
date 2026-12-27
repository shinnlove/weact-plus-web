import { bindMemberCard, memberCenter, updateProfile } from './member'
import { scoreMember, createMallClient, type MallApi } from '@weact/api'
import { createCustomerBenefits } from '../../../../packages/api/src/liveRefunds'
import { liveCatalog } from './catalog'
import { liveOrders } from './orders'
import { liveTrade } from './trade'
import type { ShopContext } from './context'

export type ShopApi = MallApi & {
  bindMemberCard?: (customerId: string, input: string) => Promise<string>
}

export function liveMall(context: ShopContext): ShopApi {
  const { opts, mall, eid } = context
  const orders = liveOrders(context)
  return {
    ...createMallClient(opts),
    score: scoreMember(opts, context.checkSession),
    memberCenter: () => memberCenter(context),
    updateProfile: (data) => updateProfile(context, data),
    bindMemberCard: (id, input) => bindMemberCard(context, id, input),
    ...liveCatalog(context),
    ...liveTrade(context),
    ...orders,
    ...createCustomerBenefits(opts, mall, eid, orders.order, context.checkSession),
  }
}
