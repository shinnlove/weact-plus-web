<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef } from 'vue'
import { ScanLine, ShieldCheck, CircleCheck } from '@lucide/vue'
import { ElMessage } from 'element-plus'
import type { DemoPermission, DemoScan } from '@weact/mocks'
import type { State } from './model'

const props = defineProps<{
  data: State
  busy: boolean
  error: string
  save: (modify: (draft: State) => void) => Promise<boolean>
}>()
const mock = shallowRef<typeof import('@weact/mocks')>()
const catalog = computed(() => mock.value?.demoOpenPermissions ?? [])
const granted = computed(() => {
  const record = props.data.authorization
  const target = props.data.binding
  if (record?.appId !== target.appId || record.original !== target.original) return []
  return catalog.value.filter((p) => record.permissions.includes(p.id)).map((p) => p.id)
})
const dialog = ref(false)
const scan = shallowRef<DemoScan>()
const warning = ref('')
const selected = ref<DemoPermission[]>([])
const change = computed(() => {
  const added = selected.value.filter((id) => !granted.value.includes(id)).length
  const removed = granted.value.filter((id) => !selected.value.includes(id)).length
  return [added ? '新增 ' + added + ' 项' : '', removed ? '移除 ' + removed + ' 项' : '']
    .filter(Boolean)
    .join('，')
})
onMounted(async () => {
  if (__WEACT_BACKEND__ !== 'api') mock.value = await import('@weact/mocks')
})
function discard() {
  if (scan.value) mock.value?.cancelOpenScan(scan.value)
  scan.value = undefined
  selected.value = []
  warning.value = ''
}
onBeforeUnmount(discard)
function identify(admin: boolean) {
  try {
    scan.value = mock.value?.simulateOpenScan(props.data.binding, admin)
    selected.value = [...granted.value]
    warning.value = ''
  } catch (error) {
    warning.value = error instanceof Error ? error.message : '身份核对失败，请重新扫码。'
  }
}
async function confirm() {
  const current = scan.value
  if (!current || props.busy || !selected.value.length) return
  const permissions = [...selected.value]
  if (
    await props.save((s) => {
      s.pendingAuthorization = { scan: current, permissions }
    })
  ) {
    dialog.value = false
    ElMessage.success('模拟授权结果已更新')
  } else {
    discard()
    warning.value = props.error || '未能保存，请取消后重新读取资料。'
  }
}
</script>
<template>
  <section class="open-auth">
    <div class="grant-head">
      <div>
        <strong>{{ data.info.wechatName }}</strong> → 微动平台
        <small>公众号原始 ID · {{ data.binding.original }}</small>
      </div>
      <el-button type="primary" :disabled="busy || !mock" @click="dialog = true">{{
        data.authTime ? '重新模拟授权' : '开始模拟授权'
      }}</el-button>
    </div>
    <p class="fine-print">
      每个微动账号仅授权一个公众号。实际授权页由微信提供，以下权限仅为演示样例，授权与手动绑定分别记录。
    </p>
    <div class="grant-head" aria-live="polite">
      <h3>
        {{
          granted.length
            ? '已授权 ' + granted.length + ' / ' + catalog.length + ' 项'
            : data.authTime
              ? '原记录未包含权限明细，请重新模拟授权'
              : '可授权的权限集'
        }}
      </h3>
      <small v-if="data.authTime">上次模拟授权 {{ data.authTime }}</small>
    </div>
    <ul class="scope-list">
      <li v-for="permission in catalog" :key="permission.id" class="grant-row">
        <div>
          <strong>{{ permission.name }}</strong><small>{{ permission.detail }}</small>
        </div>
        <el-tag v-if="granted.includes(permission.id)" type="success">已授权</el-tag>
        <el-tag v-else type="info">{{ data.authTime && !granted.length ? '待核实' : '未授权' }}</el-tag>
      </li>
    </ul>
    <el-dialog
      title="模拟微信授权页"
      v-model="dialog"
      width="540px"
      top="6vh"
      :close-on-click-modal="!busy"
      :close-on-press-escape="!busy"
      :show-close="!busy"
      @closed="discard"
      destroy-on-close
    >
      <div class="auth-body">
        <template v-if="!scan">
          <div class="scan">
            <ScanLine :size="50" aria-hidden="true" />
            <h3>请由公众号管理员扫码</h3>
            <p>当前为离线演示，无需使用微信。<br />请点击下方按钮模拟扫码。</p>
          </div>
          <div class="identity">
            <div>
              待授权公众号 <strong>{{ data.info.wechatName }}</strong>
              <small>{{ data.binding.original }}</small>
            </div>
            <el-button link @click="identify(false)" :disabled="busy">模拟非管理员扫码</el-button>
          </div>
        </template>
        <template v-else>
          <div class="identity">
            <div>
              <strong>{{ data.info.wechatName }}</strong> · {{ scan.original }}
              <small>被授权方 · 微动平台</small>
            </div>
            <span class="verified"><ShieldCheck :size="16" aria-hidden="true" />公众号管理员已核对</span>
          </div>
          <div class="grant-head">
            <h3>选择授权权限集</h3>
            <span>已选 {{ selected.length }} / {{ catalog.length }} 项</span>
          </div>
          <div class="scope-list">
            <label
              v-for="permission in catalog"
              :key="permission.id"
              class="grant-row"
              :class="{ chosen: selected.includes(permission.id) }"
            >
              <input
                v-model="selected"
                type="checkbox"
                :value="permission.id"
                :aria-label="permission.name"
                :disabled="busy"
              />
              <span
                ><strong>{{ permission.name }}</strong
                ><small>{{ permission.detail }}</small></span
              >
              <span v-if="granted.includes(permission.id)" class="previous">
                <CircleCheck v-if="selected.includes(permission.id)" :size="14" aria-hidden="true" />
                {{ selected.includes(permission.id) ? '原已授权' : '将移除' }}
              </span>
            </label>
          </div>
          <p class="fine-print" role="status">
            {{
              !selected.length
                ? '请至少选择一项演示权限，或取消并保留原状。'
                : granted.length
                  ? (change || '与上次授权一致') + '。确认后以本次勾选为准。'
                  : '以上为模拟权限，确认后仅记录勾选项。'
            }}
          </p>
        </template>
        <p v-if="warning" class="oa-error" role="alert">{{ warning }}</p>
      </div>
      <template #footer>
        <el-button :disabled="busy" @click="dialog = false">取消</el-button>
        <el-button v-if="!scan" type="primary" :disabled="busy" @click="identify(true)"
          >模拟管理员扫码</el-button
        >
        <el-button v-else type="primary" :loading="busy" :disabled="!selected.length" @click="confirm"
          >确认模拟授权</el-button
        >
      </template>
    </el-dialog>
  </section>
</template>
<style scoped>
.grant-head,
.grant-row,
.identity,
.verified,
.previous {
  display: flex;
  gap: 10px;
  align-items: center;
}
.grant-head,
.identity {
  flex-wrap: wrap;
  justify-content: space-between;
}
.identity,
.scan {
  padding: 14px;
  border-radius: 10px;
  margin-bottom: 12px;
  background: #f2f8f7;
  color: #1c4640;
}
.scan {
  text-align: center;
  padding: 26px 12px;
  color: #157065;
}
.scan p {
  margin: 6px 0 0;
}
.verified,
.previous {
  gap: 4px;
  font-size: 12px;
  white-space: nowrap;
  color: #12665b;
}
.previous:not(.chosen .previous) {
  color: #a04b18;
}
.open-auth small {
  display: block;
}
.fine-print {
  margin: 12px 0 18px;
  font-size: 13px;
  color: #596b82;
}
.scope-list {
  margin: 10px 0 0;
  padding: 0;
  border: 1px solid var(--oa-edge);
  border-radius: 10px;
  overflow: hidden;
}
.grant-row {
  padding: 11px 14px;
  justify-content: space-between;
}
.grant-row + .grant-row {
  border-top: 1px solid var(--oa-edge);
}
label.grant-row {
  cursor: pointer;
  justify-content: flex-start;
}
label .previous {
  margin-left: auto;
}
label.grant-row:hover {
  background-color: #f7f9fc;
}
label.chosen,
label.chosen:hover {
  background-color: #f1faf7;
}
.grant-row input {
  margin: 0 2px 0 0;
  width: 17px;
  height: 17px;
  flex-shrink: 0;
  accent-color: #137965;
}
.auth-body {
  max-height: calc(88dvh - 124px);
  overflow-y: auto;
  padding: 0 3px;
}
.auth-body .fine-print {
  margin-bottom: 0;
}
</style>
