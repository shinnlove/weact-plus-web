<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MerchantApi, Profile } from '@weact/api'
import { lengthOf, stamp, useOfficial, type State } from './model'
const props = defineProps<{ api: MerchantApi; profile: Profile }>()
const { data, save, busy, ready, error, reload } = useOfficial(props.api, props.profile)
type Group = State['groups'][number]
type Fan = State['followers'][number]
const fields = { name: '昵称', id: 'OpenID', country: '国家', province: '省份', city: '城市' }
const columns = { ...fields, sex: '性别', language: '语言', follow: '关注时间', joined: '入库时间' }
const field = ref<keyof typeof fields>('name'),
  query = ref(''),
  page = ref(1),
  size = ref(10)
const sort = ref<keyof typeof columns>('follow'),
  asc = ref(false),
  groupId = ref(-1)
const group = computed(() => data.value.groups.find((g) => g.id === groupId.value))
const rows = computed(() =>
  data.value.followers
    .filter(
      (f) =>
        (groupId.value === -1 || f.group === groupId.value) &&
        f[field.value].toLowerCase().includes(query.value.trim().toLowerCase()),
    )
    .sort((a, b) => a[sort.value].localeCompare(b[sort.value], 'zh-CN') * (asc.value ? 1 : -1)),
)
const shown = computed(() => rows.value.slice((page.value - 1) * size.value, page.value * size.value))
const selected = ref<string[]>([])
watch([query, field, size, groupId], () => {
  page.value = 1
  selected.value = []
})
watch(rows, (rows) => {
  page.value = Math.min(page.value, Math.ceil(rows.length / size.value) || 1)
})
function sortBy(key: keyof typeof columns) {
  asc.value = sort.value === key ? !asc.value : true
  sort.value = key
}
const draft = ref<Group>(),
  warning = ref('')
function edit(g?: Group) {
  warning.value = ''
  draft.value = g ? { ...g } : { id: -1, name: '' }
}
async function confirm() {
  if (!draft.value) return
  const name = draft.value.name.trim()
  let id = draft.value.id
  if (!name || lengthOf(name) > 30) {
    warning.value = '分组名须为 1 至 15 个汉字或 30 个半角字符'
    return
  }
  if (
    await save((s) => {
      if (s.groups.some((g) => g.id !== id && g.name === name)) throw Error('已存在同名分组')
      if (id < 0) {
        id = Math.max(100, ...s.groups.map((g) => g.id)) + 1
        s.groups.push({ id, name })
      } else {
        const row = s.groups.find((g) => g.id === id)
        if (!row || row.id <= 100) throw Error('不能编辑该分组')
        row.name = name
      }
    })
  ) {
    draft.value = undefined
    groupId.value = id
    ElMessage.success('分组已保存')
  } else warning.value = error.value
}
async function remove(g: Group) {
  if (
    !(await ElMessageBox.confirm(
      '删除「' + g.name + '」后，组内粉丝将显示在未分组中，粉丝资料仍保留。',
      '删除分组',
      { confirmButtonText: '确认删除', cancelButtonText: '取消', type: 'warning' },
    )
      .then(() => true)
      .catch(() => false))
  )
    return
  if (
    await save((s) => {
      if (g.id <= 100 || !s.groups.some((item) => item.id === g.id)) throw Error('不能删除该分组')
      s.groups = s.groups.filter((item) => item.id !== g.id)
      s.followers.forEach((f) => {
        if (f.group === g.id) f.group = 0
      })
    })
  ) {
    groupId.value = -1
    ElMessage.success('分组已删除')
  }
}
async function sync() {
  const local: Fan = {
    id: 'demo_fan_016',
    name: '金竹',
    sex: '女',
    province: '浙江',
    city: '杭州',
    language: '简体中文',
    country: '中国',
    group: 0,
    follow: '2026/12/10',
    joined: stamp(),
  }
  let count = 0
  if (
    await save((s) => {
      if (!s.followers.some((f) => f.id === local.id)) {
        s.followers.push(local)
        count++
      }
      s.synced = stamp()
    })
  ) {
    groupId.value = -1
    page.value = 1
    query.value = ''
    sort.value = 'follow'
    asc.value = false
    ElMessage.success('模拟同步完成，新增 ' + count + ' 人')
  }
}
</script>
<template>
  <section class="oa">
    <div class="page-head">
      <div>
        <h1>公众号粉丝</h1>
        <small>最近同步 {{ data.synced || '尚未同步' }} · 数据仅来自本地模拟账号</small>
      </div>
      <div class="oa-line">
        <el-button @click="reload()" :disabled="busy">刷新</el-button
        ><el-button :loading="busy" :disabled="!ready" type="primary" @click="sync"
          >模拟同步粉丝</el-button
        >
      </div>
    </div>
    <p class="oa-error" role="alert" v-if="error">{{ error }}</p>
    <div class="oa-split" v-if="ready">
      <aside class="oa-panel">
        <div class="oa-bar">
          <h2>粉丝分组</h2>
          <el-button type="primary" link @click="edit()">新建分组</el-button>
        </div>
        <button class="fan-group" :class="{ active: groupId === -1 }" @click="groupId = -1">
          全部粉丝 <b>{{ data.followers.length }}</b>
        </button>
        <button
          class="fan-group"
          v-for="g in data.groups"
          :key="g.id"
          :class="{ active: groupId === g.id }"
          @click="groupId = g.id"
        >
          {{ g.name }} <b>{{ data.followers.filter((f) => f.group === g.id).length }}</b>
        </button>
        <div class="oa-buttons" v-if="group && group.id > 100">
          <el-button link @click="edit(group)">编辑分组</el-button
          ><el-button link type="danger" @click="remove(group)">删除分组</el-button>
        </div>
        <p class="oa-muted" v-else>系统分组保留原名称，选择自建分组后可编辑或删除。</p>
      </aside>
      <main class="oa-panel">
        <div class="oa-bar">
          <h2>{{ group?.name || '全部粉丝' }} · {{ rows.length }}</h2>
          <div class="oa-line">
            <select v-model="field" aria-label="查找字段">
              <option v-for="(label, key) in fields" :key="key" :value="key">{{ label }}</option>
            </select>
            <input
              type="search"
              class="oa-input"
              v-model="query"
              :placeholder="'按' + fields[field] + '查找'"
            />
          </div>
        </div>
        <div class="oa-list">
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="全选本页"
                    :checked="shown.length > 0 && shown.every((f) => selected.includes(f.id))"
                    @change="
                      selected = shown.every((f) => selected.includes(f.id))
                        ? selected.filter((id) => !shown.some((f) => f.id === id))
                        : Array.from(new Set([...selected, ...shown.map((f) => f.id)]))
                    "
                  />
                </th>
                <th v-for="(label, key) in columns" :key="key">
                  <button class="sort" @click="sortBy(key)">
                    {{ label }} {{ sort === key ? (asc ? '↑' : '↓') : '' }}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="f in shown" :key="f.id">
                <td>
                  <input
                    type="checkbox"
                    v-model="selected"
                    :value="f.id"
                    :aria-label="'选择' + f.name"
                  />
                </td>
                <td v-for="(_, key) in columns" :key="key">
                  <i v-if="key === 'name'">{{ f.name[0] }}</i>{{ f[key] }}
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="!shown.length" class="oa-empty">没有匹配的粉丝</p>
        </div>
        <div class="oa-bar" style="margin-top: 16px">
          <el-button v-if="selected.length" link type="primary" @click="selected = []"
            >取消选择（{{ selected.length }}）</el-button
          >
          <el-pagination
            small
            layout="prev, pager, next, sizes"
            :page-sizes="[10, 20, 30]"
            :total="rows.length"
            v-model:current-page="page"
            v-model:page-size="size"
          />
        </div>
      </main>
    </div>
    <el-dialog
      :model-value="!!draft"
      :title="draft?.id === -1 ? '新建分组' : '编辑分组'"
      width="420px"
      @close="draft = undefined"
    >
      <label class="oa-field" v-if="draft"
        >分组名称<input v-model="draft.name" placeholder="最多 15 个汉字" @keyup.enter="confirm"
      /></label>
      <p class="oa-error" v-if="warning">{{ warning }}</p>
      <template #footer
        ><el-button @click="draft = undefined">取消</el-button
        ><el-button type="primary" :loading="busy" @click="confirm">保存分组</el-button></template
      >
    </el-dialog>
  </section>
</template>
<style scoped>
.fan-group {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font: inherit;
  padding: 12px 14px;
  cursor: pointer;
  border-radius: 8px;
  background: transparent;
  border: 0;
  color: inherit;
  width: 100%;
  margin: 3px auto;
}
.fan-group.active,
.fan-group:hover,
.oa-list i {
  background: var(--soft);
  color: var(--shade);
}
.oa-list i {
  display: inline-grid;
  place-items: center;
  width: 31px;
  height: 31px;
  border-radius: 50%;
  font-style: normal;
  margin-right: 8px;
}
.sort {
  font: inherit;
  color: inherit;
  border: 0;
  background: transparent;
  cursor: pointer;
  padding: 0;
}
</style>
