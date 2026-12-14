import type { FeedbackReply, FeedbackQuestion, Profile } from '@weact/api'
import type { Ledger } from './fixtures'
import { requireActiveMember } from './members'
import { fail } from './productRules'

export type FeedbackRecord = { root: FeedbackQuestion; messages: FeedbackReply[] }
const key = () => crypto.randomUUID().replaceAll('-', '')
const fields = [
  'question_time',
  'question_id',
  'question_author',
  'question_author_id',
  'question_content',
  'question_title',
  'question_type',
  'keyword',
  'is_solved',
  'urgency_degree',
  'browse_count',
  'praise_count',
]
const replyFields = ['reply_time', 'reply_id', 'replier_name', 'reply_content', 'reply_level']
function root(tenant: string, customer: string, name: string, text: string): FeedbackQuestion {
  return {
    question_id: key(),
    e_id: tenant,
    question_author_id: customer,
    question_author: name,
    question_content: text,
    question_time: Math.floor(Date.now() / 1000),
    question_title: null,
    keyword: null,
    question_type: -1,
    urgency_degree: 0,
    browse_count: 0,
    praise_count: 0,
    remark: null,
    is_solved: 0,
    is_del: 0,
  }
}
function page<T extends object>(data: T[], p: URLSearchParams, allowed: string[]) {
  const size = Number(p.get('rows') ?? '10'),
    number = Number(p.get('page') ?? '1'),
    sort = p.get('sort') ?? allowed[0],
    order = (p.get('order') ?? 'asc').toLowerCase()
  if (!Number.isInteger(size) || size < 1 || size > 100 || !Number.isInteger(number) || number < 1)
    fail(400, '分页参数无效')
  if (!allowed.includes(sort)) fail(400, '不支持的查询字段')
  if (!['asc', 'desc'].includes(order)) fail(400, '排序方向无效')
  const get = (t: T) => String(t[sort as keyof T] ?? '')
  const rows = [...data].sort(
    (a, b) => get(a).localeCompare(get(b), 'zh-CN', { numeric: true }) * (order === 'asc' ? 1 : -1),
  )
  return { total: rows.length, rows: rows.slice((number - 1) * size, number * size) }
}
function text(p: URLSearchParams, field: string) {
  const v = p.get(field)
  if (!v?.trim() || v.length > 511)
    fail(400, (field === 'feedback' ? '反馈' : '回复内容') + '应为 1 至 511 字')
  return v
}
const read = <T extends object>(body: T) => ({ body, changed: false })
const changed = <T extends object>(body: T) => ({ body, changed: true })
const missing = () => fail(404, '问题或回复不存在')
const homeReads = ['myQuestions', 'questionDetail']
const adminReads = [
  'getOnlineQuestion',
  'searchOnlineQuestion',
  'getQuestionDetail',
  'questionTraceDetail',
]
const adminChanges = ['replyQuestionConfirm', 'delQuestionReply', 'delOnlineQuestion']

export function feedbackRequest(
  db: Ledger,
  scope: string,
  actor: Profile | undefined,
  memberId: string,
  method: string,
  req: { path: string; body?: string; contentType?: string },
) {
  const { pathname, searchParams: p } = new URL(req.path, 'https://weact.invalid')
  const home = pathname.startsWith('/Home/')
  const op = pathname.split('/').slice(3).join('/')
  if (home ? scope !== 'wemall' : scope !== 'admin' || !actor?.permissions.includes('support:read'))
    fail(403, '无权访问此咨询')
  const write = (home ? ['onlineQuestionSubmit', 'followQuestion'] : adminChanges).includes(op)
  if (!write && !(home ? homeReads : adminReads).includes(op)) fail(404, '未知咨询操作')
  if ((write && method !== 'POST') || (!write && !(home ? ['GET'] : ['POST', 'GET']).includes(method)))
    fail(405, '请求方法不匹配')
  if (!home && write && !actor?.permissions.includes('support:reply')) fail(403, '客服账号没有处理权限')
  if (method === 'POST' && req.body) {
    if (!req.contentType?.toLowerCase().startsWith('application/x-www-form-urlencoded'))
      fail(415, '请使用表单提交')
    new URLSearchParams(req.body).forEach((v, k) => p.set(k, v))
  }
  const tenant = actor?.storeId === 'cafe-cloud' ? 'demo-cafe' : 'demo'
  const member = home ? requireActiveMember(db, memberId) : undefined
  if (!db.feedback) {
    const example = root('demo', 'demo-guest', '江禾', '金华门店能试穿新款吗？')
    example.question_id = 'demo_guest_feedback'
    example.question_time = 1796083200
    db.feedback = [{ root: example, messages: [] }]
  }
  const records = db.feedback.filter(
    ({ root: r }) => !r.is_del && r.e_id === tenant && (!home || r.question_author_id === memberId),
  )
  if (op === 'onlineQuestionSubmit') {
    const row = root(tenant, memberId, member!.name, text(p, 'feedback'))
    db.feedback.unshift({ root: row, messages: [] })
    return changed({ status: 1, msg: '提交成功！', question_id: row.question_id })
  }
  if (['getOnlineQuestion', 'searchOnlineQuestion', 'myQuestions'].includes(op)) {
    const term = p.get('searchcontent') ?? '',
      field = p.get('searchcondition') ?? 'question_content'
    if (term.trim() && !fields.includes(field)) fail(400, '不支持的查询字段')
    return read(
      page(
        records
          .map((r) => r.root)
          .filter(
            (r) =>
              !term.trim() ||
              String(r[field as keyof FeedbackQuestion] ?? '')
                .toLowerCase()
                .includes(term.toLowerCase()),
          ),
        p,
        fields,
      ),
    )
  }
  const param = op === 'delQuestionReply' ? 'rid' : op === 'replyQuestionConfirm' ? 'rqid' : 'qid'
  const id = p.get(param)
  if (id === null) fail(400, '缺少 ' + param)
  const record =
    records.find((r) =>
      param === 'rid'
        ? r.messages.some((msg) => msg.reply_id === id && !msg.is_del)
        : r.root.question_id === id,
    ) ?? missing()
  const { root: q, messages } = record
  const rows = messages.filter((m) => !m.is_del)
  if (op === 'getQuestionDetail') return read(rows)
  if (op === 'questionDetail') return read({ total: rows.length, rows, question: q })
  if (op === 'questionTraceDetail') return read(page(rows, p, replyFields))
  if (op === 'delOnlineQuestion') {
    q.is_del = 1
    return changed({ status: 1 })
  }
  if (op === 'delQuestionReply') {
    const item = rows.find((m) => m.reply_id === id) ?? missing()
    item.is_del = 1
    q.is_solved = rows.filter((m) => !m.is_del).at(-1)?.replier_id === tenant ? 1 : 0
    return changed({ status: 1 })
  }
  const rc = text(p, 'rc')
  if (!messages.length && home) fail(409, '请等待客服首次答复')
  const target = home ? tenant : q.question_author_id
  const prior = [...rows].reverse().find((r) => r.replier_id === target)
  if (home && !prior) fail(409, '该问题暂没有可追问的客服答复')
  const rid = key(),
    brand = actor?.brand || '素川服饰'
  messages.push({
    reply_id: rid,
    reply_question_id: prior?.reply_id ?? q.question_id,
    reply_group_id: messages[0]?.reply_group_id ?? key(),
    reply_level: messages.length ? 1 : 0,
    replier_id: home ? memberId : tenant,
    replier_name: home ? q.question_author : brand,
    be_replied_person_id: target,
    be_replied_person_name: home ? brand : q.question_author,
    reply_time: new Date().toISOString(),
    reply_content: rc,
    remark: null,
    is_del: 0,
  })
  q.is_solved = home ? 0 : 1
  return changed({ status: 1, reply_id: rid, is_solved: q.is_solved })
}
