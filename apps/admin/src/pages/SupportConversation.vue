<script setup lang="ts">
import { ref, nextTick, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { RefreshCw } from '@lucide/vue'
import { supportStatuses, type SupportThread, type SavedReply, type MerchantApi } from '@weact/api'
import { orderTime, failureText } from '@weact/ui/OrderList'

const { row, api, replies, writable } = defineProps<{
  row: SupportThread
  api: MerchantApi
  replies: SavedReply[]
  writable: boolean
}>()
const emit = defineEmits<{ change: [SupportThread]; close: [] }>()
const text = ref('')
const error = ref('')
const busy = ref(false)
const log = ref<HTMLElement>()
function bottom() {
  if (log.value) log.value.scrollTop = log.value.scrollHeight
}
watch(
  () => row.version,
  () => nextTick(bottom),
)
function insert(id: string) {
  const choice = replies.find((r) => r.id === id)
  if (!choice) return
  const value = [text.value.trim(), choice.content].filter(Boolean).join('\n')
  if (value.length > 500) {
    error.value = '插入后超出 500 字，请先精简草稿'
    return
  }
  text.value = value
  error.value = ''
}
async function act(type: 'refresh' | 'reply' | 'resolve') {
  if (busy.value || (type !== 'refresh' && !writable)) return
  const content = text.value.trim()
  if (type === 'reply' && !content) {
    error.value = '请填写回复内容'
    return
  }
  busy.value = true
  error.value = ''
  try {
    if (type === 'refresh') {
      const current = (await api.support()).find((t) => t.id === row.id)
      if (!current) throw new Error('未找到该会话，请重新加载列表')
      emit('change', current)
    } else {
      const version = row.version
      const result = await api.actOnSupport(
        row.id,
        type === 'reply' ? { type, version, content } : { type, version },
      )
      emit('change', result)
      text.value = ''
      ElMessage.success(type === 'reply' ? '已发送回复' : '会话已解决')
    }
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <el-dialog
    :model-value="true"
    title="咨询会话"
    width="min(660px, 96vw)"
    top="6vh"
    :show-close="!busy"
    :close-on-press-escape="!busy"
    :close-on-click-modal="false"
    @opened="bottom"
    @close="emit('close')"
  >
    <header>
      <h3>{{ row.title }}</h3>
      <el-tag>{{ supportStatuses[row.status] }}</el-tag>
    </header>
    <p class="meta">
      {{ row.storeName }} · {{ row.category }} · {{ row.urgent ? '紧急' : '普通' }} · {{ row.id }}
    </p>
    <section class="messages" ref="log" role="log" aria-label="完整会话">
      <article v-for="(m, index) in row.messages" :key="index" :class="m.role">
        <small
          >{{ m.role === 'customer' ? row.customer : m.role === 'service' ? '品牌客服' : '系统' }}　{{
            orderTime(m.at)
          }}</small
        >
        <p>{{ m.content }}</p>
      </article>
    </section>
    <template v-if="writable && row.status !== 'resolved'">
      <div class="bar">
        <label for="answer">回复顾客</label>
        <el-select
          v-if="replies.length"
          :model-value="''"
          filterable
          aria-label="插入快捷回复"
          placeholder="插入快捷回复"
          :disabled="busy"
          @change="insert"
        >
          <el-option v-for="item in replies" :key="item.id" :value="item.id" :label="item.keyword" />
        </el-select>
      </div>
      <el-input
        id="answer"
        type="textarea"
        v-model="text"
        :disabled="busy"
        maxlength="500"
        :rows="4"
        show-word-limit
        placeholder="仅该顾客可见，快捷回复可在发送前修改"
      />
    </template>
    <p v-else class="meta">
      {{ row.status === 'resolved' ? '顾客追问后将重新进入待回复。' : '当前账号仅可查看会话。' }}
    </p>
    <p role="alert" v-if="error">{{ error }}</p>
    <template #footer>
      <el-button :disabled="busy" @click="emit('close')">关闭</el-button>
      <el-button :icon="RefreshCw" :disabled="busy" @click="act('refresh')">刷新会话</el-button>
      <el-button
        v-if="writable && row.status === 'replied'"
        :disabled="busy || !!text.trim()"
        @click="act('resolve')"
        >标记解决</el-button
      >
      <el-button
        type="primary"
        v-if="writable && row.status !== 'resolved'"
        :disabled="busy"
        @click="act('reply')"
        >发送回复</el-button
      >
    </template>
  </el-dialog>
</template>
<style scoped>
header,
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
h3 {
  margin: 0;
  overflow-wrap: anywhere;
  color: #19263b;
}
.meta,
small {
  font-size: 12px;
  color: #67768e;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.messages {
  padding: 15px 18px;
  max-height: 32vh;
  overflow: auto;
  background: #f5f7fb;
  border-radius: 10px;
}
article + article {
  margin-top: 16px;
}
article p {
  margin: 5px 0 0;
  padding: 10px 14px;
  width: fit-content;
  max-width: 85%;
  background: white;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: #243750;
  line-height: 1.7;
  border-radius: 0 10px 10px;
}
.service {
  text-align: right;
}
.service p {
  margin-left: auto;
  text-align: left;
  background: var(--soft);
  color: var(--shade);
  border-radius: 10px 0 10px 10px;
}
.system {
  text-align: center;
}
.system p {
  margin: auto;
  background: none;
  color: #53637a;
}
.bar {
  margin: 14px 0 10px;
}
.bar .el-select {
  width: 180px;
}
[role='alert'] {
  color: var(--el-color-danger);
}
</style>
