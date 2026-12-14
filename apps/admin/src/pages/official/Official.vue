<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile } from '@weact/api'
import {
  useOfficial,
  duplicate,
  answer,
  validateAnswer,
  validateMenu,
  types,
  describe,
  stamp,
  type Button,
  type Rule,
  type Answer,
  type State,
} from './model'
import ReplyFields from './ReplyFields.vue'
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, save, busy, ready, error, reload } = useOfficial(props.api, props.profile)
const tabs = { menu: '自定义菜单', focus: '首次关注回复', keywords: '关键字回复', text: '自动文本回复' }
type Tab = keyof typeof tabs
const route = useRoute()
const tab = ref<Tab>('menu')
const term = ref('')
const errorLine = ref('')
const menu = ref<Button>()
const rule = ref<Rule>()
const focus = ref<Answer>(answer())
const preview = ref<'menu' | 'reply' | 'online'>()
const current = ref('')
const shown = ref<Answer>()
const selected = ref('')
const roots = computed(() => data.value.menus.filter((m) => !m.parent))
const children = (id: string, rows = data.value.menus) => rows.filter((r) => r.parent === id)
const selection = computed(
  () =>
    data.value.menus.find((r) => r.id === selected.value) ??
    data.value.menus.find((r) => r.reply.kind === 'news') ??
    roots.value[0],
)
const newsPreview = computed(() =>
  selection.value?.reply.kind === 'news'
    ? data.value.materials.find((group) => group.id === selection.value?.reply.value)?.articles[0]
    : undefined,
)
const previewRows = computed(() =>
  preview.value === 'online' ? data.value.published : data.value.menus,
)
const flat = computed(() => roots.value.flatMap((r) => [r, ...children(r.id)]))
const rules = computed(() =>
  data.value.rules.filter(
    (r) =>
      (tab.value !== 'text' || ['text', 'news'].includes(r.reply.kind)) &&
      (!term.value ||
        r.keyword.includes(term.value) ||
        describe(data.value, r.reply).includes(term.value)),
  ),
)
const dirty = computed(() => JSON.stringify(data.value.menus) !== JSON.stringify(data.value.published))
watch(
  () => route.query.tab,
  (v) => {
    if (typeof v === 'string' && Object.hasOwn(tabs, v)) tab.value = v as Tab
  },
  { immediate: true },
)
watch(
  [ready, tab, () => data.value.focus],
  () => {
    if (ready.value) focus.value = duplicate(data.value.focus)
    term.value = ''
    errorLine.value = ''
  },
  { immediate: true },
)
function editMenu(parent: string, r?: Button) {
  menu.value = r ? duplicate(r) : { id: '', name: '', reply: answer(), parent }
  errorLine.value = ''
}
function editRule(r?: Rule) {
  rule.value = r ? duplicate(r) : { id: '', keyword: '', reply: answer(), use: '被动响应', time: '' }
  errorLine.value = ''
}
async function persist(fn: (d: State) => void, message: string) {
  errorLine.value = ''
  const yes = await save(fn)
  if (!yes) {
    errorLine.value = error.value || '保存失败，请检查填写内容'
    return false
  }
  ElMessage.success(message)
  return true
}
async function confirmChange(message: string) {
  return ElMessageBox.confirm(message, '确认操作', {
    confirmButtonText: '确认',
    cancelButtonText: '取消',
    type: 'warning',
  }).then(
    () => true,
    () => false,
  )
}
async function commitMenu() {
  if (!menu.value) return
  const item = duplicate(menu.value)
  item.name = item.name.trim()
  const creating = !item.id
  if (creating) item.id = crypto.randomUUID()
  const parent = data.value.menus.find((r) => r.id === item.parent)
  if (
    parent?.reply.value &&
    !children(parent.id).length &&
    !(await confirmChange('添加子菜单后，父菜单将仅展开子菜单。确认清除父菜单原有响应？'))
  )
    return
  const ok = await persist((d) => {
    const k = d.menus.findIndex((r) => r.id === item.id)
    if (item.parent) {
      const parent = d.menus.find((r) => r.id === item.parent)
      if (!parent || parent.parent) throw Error('上级菜单已变动，请刷新')
      parent.reply = answer()
    }
    if (creating) d.menus.push(item)
    else {
      if (k === -1) throw Error('菜单已删除，请刷新')
      if (!children(item.id, d.menus).length) validateAnswer(d, item.reply)
      d.menus[k] = item
    }
    validateMenu(d, d.menus)
  }, '菜单已保存，模拟发布后生效')
  if (ok) {
    selected.value = item.id
    menu.value = undefined
  }
}
async function removeMenu(item: Button) {
  if (children(item.id).length) {
    ElMessage.warning('请先逐个删除子菜单')
    return
  }
  if (!(await confirmChange('删除菜单「' + item.name + '」？'))) return
  if (
    await persist((d) => {
      if (children(item.id, d.menus).length) throw Error('该菜单仍有子菜单')
      d.menus = d.menus.filter((r) => r.id !== item.id)
    }, '菜单已删除')
  )
    selected.value = ''
}
function move(r: Button, offset: number) {
  return persist((d) => {
    const peers = children(r.parent, d.menus),
      a = peers.findIndex((b) => b.id === r.id),
      next = peers[a + offset]
    if (!next || a < 0) throw Error('无法继续移动')
    const ix = d.menus.indexOf(peers[a]),
      iy = d.menus.indexOf(next)
    ;[d.menus[ix], d.menus[iy]] = [d.menus[iy], d.menus[ix]]
  }, '排序已保存')
}
async function sync(publish: boolean) {
  if (
    !(await confirmChange(
      publish ? '将当前草稿保存为本地发布版本？不会调用微信。' : '用上次模拟发布的菜单覆盖当前草稿？',
    ))
  )
    return
  await persist(
    (d) => {
      if (publish) {
        validateMenu(d, d.menus, true)
        d.published = duplicate(d.menus)
        d.publishingTime = stamp()
      } else d.menus = duplicate(d.published)
    },
    publish ? '已模拟发布' : '已还原菜单',
  )
}
function showReply(a: Answer) {
  preview.value = 'reply'
  shown.value = a
}
function touch(m: Button) {
  current.value = current.value === m.id ? '' : m.id
  shown.value = children(m.id, previewRows.value).length ? undefined : m.reply
}
async function commitRule() {
  if (!rule.value) return
  const r = duplicate(rule.value)
  r.keyword = r.keyword.trim()
  r.time = stamp()
  const ok = await persist((d) => {
    if (r.reply.kind !== 'text') r.use = '被动响应'
    if (!r.keyword || r.keyword.length > 30) throw Error('关键字为 1 至 30 字')
    if (d.rules.some((x) => x.keyword === r.keyword && x.id !== r.id))
      throw Error('该关键字已存在，请使用其他关键字')
    validateAnswer(d, r.reply)
    if (!r.id) d.rules.unshift({ ...r, id: crypto.randomUUID() })
    else {
      const index = d.rules.findIndex((x) => x.id === r.id)
      if (index < 0) throw Error('原回复已被删除')
      d.rules[index] = r
    }
  }, '回复已保存')
  if (ok) {
    term.value = ''
    rule.value = undefined
  }
}
async function removeRule(item: Rule) {
  if (await confirmChange('删除「' + item.keyword + '」的自动回复？'))
    await persist((d) => {
      d.rules = d.rules.filter((x) => x.id !== item.id)
    }, '自动回复已删除')
}
function saveFocus() {
  return persist((d) => {
    validateAnswer(d, focus.value)
    d.focus = duplicate(focus.value)
  }, '首次关注回复已保存')
}
function openPreview(type: 'online' | 'menu') {
  preview.value = type
  shown.value = undefined
  current.value = ''
}
</script>
<template>
  <div class="oa">
    <header class="page-head">
      <div>
        <h1>公众号运营</h1>
        <p>{{ profile.brand }} · 仅使用模拟公众号，消息不会对外发送。</p>
      </div>
      <el-button :loading="busy" @click="reload()">刷新设置</el-button>
    </header>
    <div class="oa-launch">
      <button v-for="(name, k) in tabs" :key="k" :class="{ active: k === tab }" @click="tab = k">
        {{ name }}
      </button>
    </div>
    <div v-if="error && !menu && !rule" role="alert" class="oa-error">{{ error }}</div>
    <template v-if="ready">
      <template v-if="tab === 'menu'">
        <div class="oa-panel">
          <div class="oa-bar">
            <div>
              <h2>
                菜单管理　<span class="oa-chip">{{ dirty ? '有未发布修改' : '与模拟发布版一致' }}</span>
              </h2>
              <small>上次模拟发布 {{ data.publishingTime }}</small>
            </div>
            <div class="oa-line">
              <el-button @click="openPreview('online')">查看已发布</el-button>
              <el-button @click="sync(false)" :disabled="busy">还原菜单</el-button>
              <el-button @click="openPreview('menu')">预览草稿</el-button>
              <el-button type="primary" @click="sync(true)" :disabled="busy">模拟发布</el-button>
            </div>
          </div>
          <div class="oa-split">
            <div class="oa-shade">
              <div class="oa-bar">
                <b>一级菜单 {{ roots.length }} / 3</b
                ><el-button link type="primary" :disabled="roots.length >= 3" @click="editMenu('')"
                  >添加一级</el-button
                >
              </div>
              <button
                v-for="b in flat"
                :key="b.id"
                class="oa-item"
                :class="{ active: selection?.id === b.id }"
                @click="selected = b.id"
              >
                <span>{{ b.parent ? '　└ ' : '' }}{{ b.name }}</span
                ><small>{{
                  children(b.id).length
                    ? children(b.id).length + ' 项'
                    : b.reply.value
                      ? types[b.reply.kind]
                      : '待配置'
                }}</small>
              </button>
            </div>
            <section v-if="selection">
              <div class="oa-bar">
                <div>
                  <h2>{{ selection.name }}</h2>
                  <small>{{ selection.parent ? '二级菜单' : '一级菜单' }}</small>
                </div>
                <div class="oa-line">
                  <el-button
                    :disabled="children(selection.parent)[0]?.id === selection.id || busy"
                    @click="move(selection, -1)"
                    >上移</el-button
                  >
                  <el-button
                    :disabled="children(selection.parent).at(-1)?.id === selection.id || busy"
                    @click="move(selection, 1)"
                    >下移</el-button
                  >
                </div>
              </div>
              <template v-if="newsPreview">
                <div class="oa-cover" :class="{ clay: newsPreview.cover === 'clay' }">
                  <img
                    v-if="newsPreview.cover.startsWith('data:image/')"
                    :src="newsPreview.cover"
                    alt="图文封面"
                  />
                  <strong>{{ newsPreview.title }}</strong>
                </div>
                <div class="oa-bar" style="margin-top: 8px">
                  <small>{{ (newsPreview.summary || newsPreview.content).slice(0, 90) }}</small>
                  <el-button type="primary" link @click="showReply(selection.reply)">查看图文</el-button>
                </div>
              </template>
              <p v-else class="oa-preview">
                {{
                  children(selection.id).length
                    ? '点击展开子菜单，父菜单不配置回复。'
                    : selection.reply.value
                      ? types[selection.reply.kind] + ' · ' + describe(data, selection.reply)
                      : '还未设置响应，编辑菜单后可配置。'
                }}
              </p>
              <div class="oa-buttons">
                <el-button
                  v-if="!selection.parent"
                  :disabled="children(selection.id).length >= 5"
                  @click="editMenu(selection.id)"
                  >添加子菜单</el-button
                >
                <el-button @click="editMenu(selection.parent, selection)">编辑菜单</el-button
                ><el-button type="danger" plain @click="removeMenu(selection)">删除菜单</el-button>
              </div>
            </section>
            <div v-else class="oa-empty">选中菜单，查看内容、编辑响应或调整顺序。</div>
          </div>
        </div>
      </template>
      <section v-else-if="tab === 'focus'" class="oa-panel">
        <div class="oa-bar">
          <h2>首次关注回复</h2>
          <span class="oa-chip">新关注用户</span>
        </div>
        <div class="oa-twocol">
          <div><ReplyFields v-model="focus" :state="data" /></div>
          <div class="oa-shade">
            <b>回复预览</b>
            <p class="oa-preview">{{ describe(data, focus) }}</p>
          </div>
        </div>
        <div class="oa-buttons">
          <el-button @click="focus = duplicate(data.focus)">重置</el-button
          ><el-button type="primary" :disabled="busy" @click="saveFocus">保存关注回复</el-button>
        </div>
      </section>
      <section v-else class="oa-panel">
        <div class="oa-bar">
          <input
            class="oa-input"
            v-model.trim="term"
            type="search"
            placeholder="搜索关键字或内容"
          /><el-button type="primary" @click="editRule()">{{
            tab === 'text' ? '添加文本回复' : '添加关键字'
          }}</el-button>
        </div>
        <p v-if="tab === 'text'" class="oa-tip">
          本页与关键字回复共用文字、图文记录。用途仅作标记，不会定时推送或群发。
        </p>
        <div class="oa-list">
          <table>
            <thead>
              <tr>
                <th>关键字</th>
                <th>{{ tab === 'text' ? '消息用途' : '回复类型' }}</th>
                <th>回复内容</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rules" :key="r.id">
                <td>{{ r.keyword }}</td>
                <td>{{ tab === 'text' ? r.use : types[r.reply.kind] }}</td>
                <td class="oa-copy">{{ describe(data, r.reply) }}</td>
                <td>{{ r.time }}</td>
                <td>
                  <el-button link type="primary" @click="showReply(r.reply)">查看回复</el-button
                  ><el-button link type="primary" @click="editRule(r)">编辑</el-button
                  ><el-button link type="danger" @click="removeRule(r)">删除</el-button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!rules.length" class="oa-empty">没有匹配的回复</p>
      </section>
      <el-dialog
        :model-value="!!menu"
        :title="menu?.id ? '编辑菜单' : '添加菜单'"
        width="510px"
        @close="menu = undefined"
      >
        <template v-if="menu"
          ><label class="oa-field"
            >菜单名称<input
              v-model="menu.name"
              :placeholder="menu.parent ? '最多 7 个汉字' : '最多 4 个汉字'"
          /></label>
          <ReplyFields v-if="!menu.id || !children(menu.id).length" v-model="menu.reply" :state="data" />
          <small v-if="!menu.id">新建时可先保存名称，发布前需补齐末级菜单响应。</small>
          <p v-if="errorLine" role="alert" class="oa-error">{{ errorLine }}</p></template
        >
        <template #footer
          ><el-button @click="menu = undefined">取消</el-button
          ><el-button type="primary" :disabled="busy" @click="commitMenu">保存菜单</el-button></template
        >
      </el-dialog>
      <el-dialog
        :model-value="!!rule"
        :title="(rule?.id ? '编辑' : '添加') + (tab === 'text' ? '文本回复' : '关键字')"
        width="530px"
        @close="rule = undefined"
      >
        <template v-if="rule"
          ><label class="oa-field"
            >关键字<input v-model="rule.keyword" maxlength="30" placeholder="输入关键字"
          /></label>
          <label v-if="tab === 'text' && rule.reply.kind === 'text'" class="oa-field"
            >消息用途<select v-model="rule.use">
              <option v-for="name in ['定时推送', '被动响应', '准备群发', '其他']" :key="name">
                {{ name }}
              </option>
            </select></label
          >
          <ReplyFields v-model="rule.reply" :state="data" media :customer="tab === 'text'" />
          <p v-if="errorLine" role="alert" class="oa-error">{{ errorLine }}</p></template
        >
        <template #footer
          ><el-button @click="rule = undefined">取消</el-button
          ><el-button type="primary" :disabled="busy" @click="commitRule">保存回复</el-button></template
        ></el-dialog
      >
      <el-dialog
        :model-value="!!preview"
        :title="preview === 'online' ? '已发布菜单' : preview === 'reply' ? '查看回复' : '菜单预览'"
        width="420px"
        @close="preview = undefined"
      >
        <div class="oa-shade" style="min-height: 180px">
          <b>{{ data.info.wechatName }}</b>
          <div v-if="shown" class="oa-preview">
            {{ types[shown.kind] }} · {{ describe(data, shown) || '待配置' }}
            <p
              v-if="shown.kind === 'news'"
              v-for="(a, i) in data.materials.find((r) => r.id === shown?.value)?.articles"
              :key="i"
            >
              {{ i + 1 }}　{{ a.title }}<br /><small>{{ a.summary || a.content }}</small>
            </p>
          </div>
          <template v-if="preview !== 'reply'"
            ><p v-if="!shown && !current" class="oa-empty">点击下方菜单体验响应</p>
            <div v-if="current" class="oa-line">
              <el-button v-for="b in children(current, previewRows)" :key="b.id" @click="touch(b)">{{
                b.name
              }}</el-button>
            </div></template
          >
        </div>
        <div v-if="preview !== 'reply'" class="oa-line" style="margin-top: 12px">
          <el-button v-for="b in children('', previewRows)" :key="b.id" @click="touch(b)">{{
            b.name
          }}</el-button>
        </div>
      </el-dialog>
    </template>
  </div>
</template>
