import {
  supportCategories,
  type SupportThread,
  type SupportDraft,
  type SupportAction,
  type SupportFollowup,
  type ReplyDraft,
  type SavedReply,
} from '@weact/api'
import { mallStores, type Ledger } from './fixtures'
import { memberById } from './members'
import { fail, field } from './productRules'

type Thread = SupportThread & { owner: string }
export interface SupportState {
  threads: Thread[]
  replies: SavedReply[]
}

// 兼容已有演示账本。只在首次访问客服时初始化，不回填已经删除的常用语。
function state(db: Ledger): SupportState {
  const createdAt = '2026-12-11T02:15:00.000Z'
  const updatedAt = '2026-12-11T02:28:00.000Z'
  return (db.support ??= {
    threads: [
      {
        id: 'CS1002',
        owner: 'M1002',
        customer: '叶**',
        title: '改一下配送时间',
        category: '订单物流',
        urgent: true,
        status: 'pending',
        version: 1,
        storeId: 'online',
        storeName: '线上云总店',
        createdAt: updatedAt,
        updatedAt,
        messages: [{ role: 'customer', content: '这周出差，可以周一再发货吗？', at: updatedAt }],
      },
      {
        id: 'CS1001',
        owner: 'demo-customer',
        customer: '顾**',
        title: '大衣尺码怎么选',
        category: '商品咨询',
        urgent: false,
        status: 'replied',
        version: 2,
        storeId: 'jinhua',
        storeName: '浙江金华店',
        createdAt,
        updatedAt,
        messages: [
          { role: 'customer', content: '双面羊毛大衣里想叠穿一件毛衣，需要买大一码吗？', at: createdAt },
          {
            role: 'service',
            content:
              '这款大衣版型宽松，叠穿薄毛衣按平时尺码选就好。如需搭配厚毛衣，可告诉我们平时的尺码。',
            at: updatedAt,
          },
        ],
      },
    ],
    replies: [
      {
        id: 'QR1001',
        keyword: '尺码建议',
        content: '请告诉我们您平时穿的尺码和偏好的松紧度，我们会结合版型为您推荐。',
        updatedAt,
        version: 1,
      },
      {
        id: 'QR1002',
        keyword: '物流查询',
        content: '请打开「我的订单」，在订单详情中可以查看快递公司和运单号。',
        updatedAt,
        version: 1,
      },
      {
        id: 'QR1003',
        keyword: '售后申请',
        content: '请在订单详情选择「申请退款」，填写原因后提交。您可以在原订单查看进度。',
        updatedAt,
        version: 1,
      },
    ],
  })
}
function exact(data: object, keys: string[]) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(data, k))
  )
    fail(400, '请求字段不正确')
}
function verify(version: number, current: number) {
  if (!Number.isSafeInteger(version) || version < 1) fail(400, '请确认版本号')
  if (version !== current) fail(409, '内容已更新，请刷新后核对')
}
function present(row: Thread): SupportThread {
  const { owner, ...item } = row
  return structuredClone(item)
}
export function support(db: Ledger) {
  return state(db).threads.map(present)
}
export function customerSupport(db: Ledger, customerId: string) {
  return state(db)
    .threads.filter((t) => t.owner === customerId)
    .map(present)
}
export function askSupport(db: Ledger, customerId: string, draft: SupportDraft) {
  exact(draft, ['storeId', 'category', 'urgent', 'title', 'content'])
  const store = mallStores.find((s) => s.id === draft.storeId)
  if (!store || !supportCategories.includes(draft.category) || typeof draft.urgent !== 'boolean')
    fail(400, '请核对门店、分类和紧急程度')
  const name = memberById(db, customerId).name
  const at = new Date().toISOString()
  const row: Thread = {
    id: 'CS' + crypto.randomUUID(),
    version: 1,
    owner: customerId,
    customer: (Array.from(name)[0] || '顾') + '**',
    createdAt: at,
    updatedAt: at,
    storeId: store.id,
    storeName: store.name,
    title: field(draft.title, '咨询标题', 50),
    category: draft.category,
    urgent: draft.urgent,
    status: 'pending',
    messages: [{ role: 'customer', at, content: field(draft.content, '咨询内容', 500) }],
  }
  state(db).threads.unshift(row)
  return present(row)
}
function append(row: Thread, role: Thread['messages'][number]['role'], content: string) {
  const at = new Date().toISOString()
  row.messages.push({ role, content, at })
  row.updatedAt = at
  row.status = role === 'customer' ? 'pending' : role === 'service' ? 'replied' : 'resolved'
  row.version++
  return present(row)
}
export function followSupport(db: Ledger, customerId: string, id: string, data: SupportFollowup) {
  const row =
    state(db).threads.find((t) => t.id === id && t.owner === customerId) ?? fail(404, '未找到咨询')
  exact(data, ['version', 'content'])
  verify(data.version, row.version)
  return append(row, 'customer', field(data.content, '追问内容', 500))
}
export function actOnSupport(db: Ledger, id: string, data: SupportAction) {
  const row = state(db).threads.find((t) => t.id === id) ?? fail(404, '未找到咨询')
  const resolve = data?.type === 'resolve'
  exact(data, resolve ? ['version', 'type'] : ['version', 'type', 'content'])
  if (!resolve && data.type !== 'reply') fail(400, '无效的咨询操作')
  verify(data.version, row.version)
  if (row.status === 'resolved') fail(409, '会话已解决，顾客继续追问后可再次回复')
  if (data.type === 'resolve') {
    if (row.status !== 'replied') fail(409, '请先回复顾客')
    return append(row, 'system', '商家已标记解决')
  }
  return append(row, 'service', field(data.content, '回复内容', 500))
}
export function savedReplies(db: Ledger) {
  return structuredClone(state(db).replies)
}
function replyFields(db: Ledger, data: ReplyDraft, id?: string) {
  const keyword = field(data.keyword, '关键词', 24)
  const content = field(data.content, '快捷回复内容', 500)
  if (state(db).replies.some((r) => r.id !== id && r.keyword.toLowerCase() === keyword.toLowerCase()))
    fail(409, '关键词已存在')
  return { keyword, content, updatedAt: new Date().toISOString() }
}
export function createReply(db: Ledger, data: ReplyDraft) {
  exact(data, ['keyword', 'content'])
  const row = { id: 'QR' + crypto.randomUUID(), version: 1, ...replyFields(db, data) }
  state(db).replies.unshift(row)
  return { ...row }
}
export function updateReply(db: Ledger, id: string, data: ReplyDraft & { version: number }) {
  exact(data, ['keyword', 'content', 'version'])
  const row = state(db).replies.find((r) => r.id === id) ?? fail(404, '快捷回复不存在')
  verify(data.version, row.version)
  Object.assign(row, replyFields(db, data, id), { version: row.version + 1 })
  return { ...row }
}
export function removeReply(db: Ledger, id: string, version: number) {
  const list = state(db).replies
  const index = list.findIndex((r) => r.id === id)
  if (index < 0) fail(404, '快捷回复不存在')
  verify(version, list[index].version)
  list.splice(index, 1)
}
