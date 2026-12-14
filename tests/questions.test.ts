import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { parse } from 'yaml'
import { AxiosError, type AxiosAdapter } from 'axios'
import { feedbackDesk, feedbackMember } from '@weact/api'
import { dispatch } from '../packages/mocks/src'
import { createMockApi } from '../packages/mocks/src/engine'
import { MemoryStorage } from './memory'

const contract = parse(readFileSync('contracts/questions.yaml', 'utf8'))
const ajv = new Ajv({ strict: false, coerceTypes: true })
function verify(schema: object, body: unknown) {
  const validate = ajv.compile({ ...schema, components: contract.components })
  assert.ok(validate(structuredClone(body)), ajv.errorsText(validate.errors))
}
async function setup() {
  const storage = new MemoryStorage()
  const login = async (user: string) =>
    (await createMockApi('admin', () => '', storage).login(user, 'weact123')).token
  const admin = await login('suchuan.ops'),
    customer = 'wemall-demo'
  const seen = new Set<string>()
  function wire(scope: 'admin' | 'wemall', token: string) {
    const adapter: AxiosAdapter = async (config) => {
      const method = (config.method || 'get').toUpperCase(),
        path = config.url!,
        body = config.data
      const csrf = config.headers.get('X-CSRF-Token')?.toString()
      const contentType = config.headers.get('Content-Type')?.toString()
      if (method === 'POST') {
        assert.equal(csrf, 'mock-csrf-' + scope)
        assert.match(contentType!, /^application\/x-www-form-urlencoded/)
        const fields = new URLSearchParams(body)
        if (path.endsWith('onlineQuestionSubmit')) assert.deepEqual([...fields.keys()], ['feedback'])
        if (path.endsWith('replyQuestionConfirm')) assert.deepEqual([...fields.keys()], ['rqid', 'rc'])
        if (path.endsWith('followQuestion')) assert.deepEqual([...fields.keys()], ['qid', 'rc'])
      }
      const url = new URL(path, 'http://mock.invalid')
      const operation = contract.paths[url.pathname]?.[method.toLowerCase()]
      if (path !== '/auth/status') {
        assert.ok(operation, path)
        seen.add(url.pathname)
        if (method === 'GET')
          for (const p of operation.parameters) {
            const value = url.searchParams.get(p.name)
            if (p.required || value !== null) verify(p.schema, value)
          }
      }
      const packet = await dispatch(
        scope,
        {
          path,
          method,
          body,
          csrf,
          contentType,
          authorization: config.headers.Authorization?.toString(),
        },
        storage,
      )
      const response = { config, headers: {}, statusText: '', ...packet }
      if (packet.status >= 400)
        throw new AxiosError<unknown>('失败', undefined, config, undefined, response)
      if (operation && method === 'POST')
        verify(
          operation.requestBody.content['application/x-www-form-urlencoded'].schema,
          Object.fromEntries(new URLSearchParams(body)),
        )
      if (operation) verify(operation.responses[200].content['application/json'].schema, packet.data)
      return response
    }
    return { token: () => token, adapter }
  }
  return {
    storage,
    admin,
    seen,
    desk: feedbackDesk(wire('admin', admin)),
    member: feedbackMember(wire('wemall', customer)),
    read: feedbackDesk(wire('admin', await login('suchuan.read'))),
  }
}

test('OnlineQuestionMysqlTest 顾客首问、客服答复、追问回到待解决，软删后按最后发言重算', async () => {
  const { desk, member, seen } = await setup()
  const ask = await member.ask('下摆可以改短 5% 吗？')
  assert.equal(ask.status, 1)
  const id = ask.question_id!
  assert.equal((await member.list(1)).total, 1)
  assert.equal((await desk.list(1, 'question_content', '5%')).rows[0].question_id, id)
  await assert.rejects(member.follow(id, '还没回复'), { status: 409 })
  const first = await desk.reply(id, '可以')
  assert.equal(first.is_solved, 1)
  const follow = await member.follow(id, '需要几天？')
  assert.equal(follow.is_solved, 0)
  const last = await desk.reply(id, '三天')
  const detail = await member.detail(id)
  assert.equal(detail.question.is_solved, 1)
  assert.equal(detail.total, 3)
  assert.equal(detail.rows[2].reply_question_id, follow.reply_id)
  assert.equal(detail.rows[0].reply_level, 0)
  assert.equal(detail.rows[2].reply_level, 1)
  assert.equal((await desk.trace(id, 1)).rows[2].reply_content, '三天')
  assert.equal((await desk.replies(id))[0].reply_id, first.reply_id)
  await desk.removeReply(last.reply_id)
  assert.equal((await member.detail(id)).question.is_solved, 0)
  await desk.removeReply(first.reply_id)
  await assert.rejects(member.follow(id, '没有可追问的答复'), { status: 409 })
  await desk.reply(id, '再次回复')
  const entries = await desk.replies(id)
  assert.equal(entries[1].reply_group_id, detail.rows[0].reply_group_id)
  await desk.removeQuestion(id)
  await assert.rejects(member.detail(id), { status: 404 })
  assert.equal((await desk.list(1, 'question_content', '')).total, 1)
  assert.deepEqual([...seen].sort(), Object.keys(contract.paths).sort())
})
test('客服访问受会话、归属、权限、CSRF、字数和查询白名单限制', async () => {
  const { member, desk, read, storage, admin } = await setup()
  await assert.rejects(member.detail('demo_guest_feedback'), { status: 404 })
  await assert.rejects(member.ask('   '), { status: 400 })
  await assert.rejects(member.ask('字'.repeat(512)), { status: 400 })
  const id = (await member.ask('字'.repeat(511))).question_id!
  await assert.rejects(desk.list(1, '任意字段', '查找'), { status: 400 })
  await assert.rejects(read.reply(id, '只读'), { status: 403 })
  await assert.rejects(desk.reply(id, '字'.repeat(512)), { status: 400 })
  const path = '/Admin/CustomerServiceRequest/replyQuestionConfirm'
  assert.equal(
    (await dispatch('admin', { path, method: 'POST', authorization: 'Bearer ' + admin }, storage))
      .status,
    403,
  )
  assert.equal(
    (await dispatch('wemall', { path, method: 'GET', authorization: 'Bearer wemall-demo' }, storage))
      .status,
    403,
  )
  const result = await Promise.all([desk.reply(id, '一'), desk.reply(id, '二')])
  const trace = await desk.replies(id)
  assert.equal(result.length, 2)
  assert.deepEqual(
    trace.map((x) => x.reply_level),
    [0, 1],
  )
  assert.equal(trace[0].reply_group_id, trace[1].reply_group_id)
})
