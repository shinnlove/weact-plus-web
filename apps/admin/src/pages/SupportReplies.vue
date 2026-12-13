<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Search } from '@lucide/vue'
import type { MerchantApi, SavedReply } from '@weact/api'
import { failureText, orderTime } from '@weact/ui/OrderList'
const { api, editable, replies } = defineProps<{
  api: MerchantApi
  editable: boolean
  replies: SavedReply[]
}>()
const emit = defineEmits<{ change: [SavedReply[]] }>()
const term = ref('')
const draft = ref<SavedReply>()
const busy = ref(false)
const failure = ref('')
const filtered = computed(() =>
  replies.filter((r) =>
    [r.content, r.keyword].some((v) => v.toLowerCase().includes(term.value.trim().toLowerCase())),
  ),
)
function edit(row?: SavedReply) {
  if (!editable || busy.value) return
  failure.value = ''
  draft.value = row ? { ...row } : { id: '', keyword: '', content: '', version: 0, updatedAt: '' }
}
async function save() {
  const current = draft.value
  if (!current || !editable || busy.value) return
  const data = { keyword: current.keyword.trim(), content: current.content.trim() }
  if (!data.keyword || !data.content) {
    failure.value = '请填写关键词和回复内容'
    return
  }
  busy.value = true
  failure.value = ''
  try {
    const updated = current.id
      ? await api.updateReply(current.id, { ...data, version: current.version })
      : await api.createReply(data)
    emit('change', [updated, ...replies.filter((r) => r.id !== updated.id)])
    term.value = ''
    draft.value = undefined
    ElMessage.success('快捷回复已保存')
  } catch (e) {
    failure.value = failureText(e)
  } finally {
    busy.value = false
  }
}
async function remove(row: SavedReply) {
  if (!editable || busy.value) return
  busy.value = true
  try {
    try {
      await ElMessageBox.confirm('删除「' + row.keyword + '」？已发送的消息将保留。', '删除快捷回复', {
        confirmButtonText: '确认删除',
        cancelButtonText: '取消',
      })
    } catch {
      return
    }
    await api.removeReply(row.id, row.version)
    emit(
      'change',
      replies.filter((r) => r.id !== row.id),
    )
    ElMessage.success('快捷回复已删除')
  } catch (e) {
    ElMessage.error(failureText(e))
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="toolbar">
    <el-input
      v-model="term"
      aria-label="搜索快捷回复"
      placeholder="搜索关键词或回复内容"
      clearable
      :prefix-icon="Search"
    />
    <span>快捷回复只填入草稿，由客服确认后发送。</span>
    <el-button v-if="editable" type="primary" :disabled="busy" :icon="Plus" @click="edit()"
      >新增快捷回复</el-button
    >
  </div>
  <el-table :data="filtered" empty-text="暂无符合条件的快捷回复" row-key="id">
    <el-table-column prop="keyword" label="关键词" width="150" />
    <el-table-column label="回复内容" min-width="270"
      ><template #default="{ row }"
        ><div class="content">{{ row.content }}</div></template
      ></el-table-column
    >
    <el-table-column label="更新时间" width="172"
      ><template #default="{ row }">{{ orderTime(row.updatedAt) }}</template></el-table-column
    >
    <el-table-column v-if="editable" label="操作" width="128" fixed="right"
      ><template #default="{ row }">
        <el-button link type="primary" :disabled="busy" @click="edit(row)">编辑</el-button>
        <el-button link type="danger" :disabled="busy" @click="remove(row)">删除</el-button>
      </template></el-table-column
    >
  </el-table>
  <p>共 {{ filtered.length }} 条快捷回复</p>
  <el-dialog
    v-if="draft"
    :model-value="true"
    width="min(525px, 96vw)"
    :title="draft.id ? '编辑快捷回复' : '新增快捷回复'"
    :close-on-click-modal="false"
    :show-close="!busy"
    :close-on-press-escape="!busy"
    @close="draft = undefined"
  >
    <label for="keyword">关键词</label>
    <el-input
      v-model="draft.keyword"
      id="keyword"
      :disabled="busy"
      maxlength="24"
      show-word-limit
      placeholder="例如 面料保养"
    />
    <label for="snippet">回复内容</label>
    <el-input
      v-model="draft.content"
      id="snippet"
      :disabled="busy"
      type="textarea"
      :rows="6"
      maxlength="500"
      show-word-limit
      placeholder="输入可重复使用的客服回复"
    />
    <p role="alert" v-if="failure">{{ failure }}</p>
    <template #footer>
      <el-button :disabled="busy" @click="draft = undefined">取消</el-button>
      <el-button type="primary" :loading="busy" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>
<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 16px 0;
}
.toolbar .el-input {
  width: 245px;
}
.toolbar span,
p {
  color: #65768e;
  font-size: 13px;
}
.toolbar .el-button {
  margin-left: auto;
}
label {
  display: block;
  margin: 12px 0 6px;
}
.content {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
[role='alert'] {
  color: var(--el-color-danger);
}
</style>
