<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { RefreshCw, Check } from '@lucide/vue'
import LocalPhoto from '@weact/ui/LocalPhoto.vue'
import { failureText } from '@weact/ui/OrderList'
import type { MemberProgram, MerchantApi, Profile } from '@weact/api'
const { api, profile } = defineProps<{ api: MerchantApi; profile: Profile }>()
const demo = __WEACT_BACKEND__ !== 'api'
const allowed = computed(
  () => profile.scope === 'admin' && profile.permissions.includes('member:program'),
)
const busy = ref(false),
  error = ref(''),
  preview = ref(0)
const program = ref<MemberProgram>()
const snapshot = ref('')
const changed = computed(() => JSON.stringify(program.value) !== snapshot.value)
const themes = { ink: '墨黑', gold: '暖金', jade: '松绿' }
const tier = computed(() => program.value?.tiers[preview.value])
async function changeLevel(index: number) {
  const row = program.value?.tiers[index]
  if (!row || busy.value) return
  if (!row.removed) {
    try {
      await ElMessageBox.confirm(
        '仅可删除未被会员使用的等级。保存时再次校验，原有换购规则将保留。',
        '删除' + row.name,
        { confirmButtonText: '确认删除', cancelButtonText: '取消', type: 'warning' },
      )
    } catch {
      return
    }
  }
  row.removed = !row.removed
  preview.value = row.removed ? 0 : index
}
function restore() {
  apply(JSON.parse(snapshot.value))
  error.value = ''
}
function apply(value: MemberProgram) {
  program.value = value
  snapshot.value = JSON.stringify(value)
}
async function act(save = false) {
  if (!allowed.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (save && program.value) {
      const next: MemberProgram = JSON.parse(JSON.stringify(program.value))
      if (!next.cardName.trim() || !next.benefits.trim()) throw new Error('请填写卡名与会员权益')
      if (
        next.tiers.some(
          (row, i) =>
            !row.name.trim() ||
            !row.benefit.trim() ||
            !Number.isInteger(row.minPoints) ||
            (i > 0 && row.minPoints <= next.tiers[i - 1].minPoints),
        )
      )
        throw new Error('请填全各等级名称和权益，最低积分须逐级递增')
      apply(await api.updateMemberProgram(next))
      ElMessage.success('会员卡、等级与权益已保存')
    } else apply(await api.memberProgram())
  } catch (e) {
    error.value = failureText(e)
  } finally {
    busy.value = false
  }
}
onMounted(() => act())
</script>
<template>
  <section class="privileges">
    <header>
      <div>
        <h2>会员卡与权益</h2>
        <p>设置品牌卡面和三级会员门槛，预览不同等级的顾客所见内容。</p>
      </div>
      <el-button v-if="allowed" :icon="RefreshCw" :disabled="busy" @click="act()">重新读取</el-button>
    </header>
    <el-alert v-if="!allowed" type="warning" title="仅云总店会员设置管理员可操作" :closable="false" />
    <el-alert v-if="error" type="error" show-icon :title="error" @close="error = ''" />
    <div v-if="program" class="layout">
      <el-form label-position="top" class="panel" :disabled="busy" @submit.prevent="act(true)">
        <h3>会员卡</h3>
        <el-form-item label="卡面名称"
          ><el-input v-model="program.cardName" aria-label="卡面名称" maxlength="30" show-word-limit
        /></el-form-item>
        <el-form-item label="内置卡面"
          ><el-radio-group v-model="program.theme" @change="program.cover = ''"
            ><el-radio-button v-for="(label, key) in themes" :key="key" :value="key">{{
              label
            }}</el-radio-button></el-radio-group
          ></el-form-item
        >
        <el-form-item v-if="demo" label="自定义卡面"
          ><LocalPhoto label="选择卡面图片" v-model="program.cover"
        /></el-form-item>
        <h3>等级设置</h3>
        <div v-for="(row, i) in program.tiers" :key="row.level" class="level" @focusin="preview = i">
          <b
            >Lv.{{ row.level }}
            <el-button
              v-if="demo && row.level > 1"
              link
              :type="row.removed ? 'primary' : 'danger'"
              :aria-label="(row.removed ? '恢复' : '删除') + row.name"
              @click="changeLevel(i)"
              >{{ row.removed ? '恢复' : '删除' }}</el-button
            >
          </b>
          <el-form-item label="等级名称"
            ><el-input
              :disabled="row.removed"
              v-model.trim="row.name"
              :aria-label="'等级' + row.level + '名称'"
              maxlength="50"
          /></el-form-item>
          <el-form-item label="最低积分"
            ><el-input-number
              :aria-label="'等级' + row.level + '最低积分'"
              v-model="row.minPoints"
              :min="0"
              :max="999999"
              :disabled="i === 0 || row.removed"
              :precision="0"
              :controls="false"
          /></el-form-item>
          <el-form-item class="benefit" label="专属权益"
            ><el-input
              :aria-label="'等级' + row.level + '权益'"
              :disabled="row.removed"
              v-model="row.benefit"
              maxlength="5000"
          /></el-form-item>
        </div>
        <h3>通用会员权益</h3>
        <el-form-item
          ><el-input
            type="textarea"
            :rows="5"
            v-model="program.benefits"
            aria-label="通用会员权益"
            maxlength="10000"
            show-word-limit
        /></el-form-item>
        <el-form-item v-if="demo"
          ><LocalPhoto label="添加权益说明图" v-model="program.privilegeImage"
        /></el-form-item>
        <footer>
          <el-button :disabled="!changed" @click="restore">撤销修改</el-button>
          <el-button
            type="primary"
            :icon="Check"
            :loading="busy"
            :disabled="!changed"
            native-type="submit"
            >保存会员设置</el-button
          >
        </footer>
      </el-form>
      <aside class="panel">
        <h3>个人中心预览</h3>
        <div
          class="card"
          :class="program.theme"
          :style="
            program.cover
              ? {
                  backgroundImage: 'linear-gradient(90deg,#0009,#0003),url(' + program.cover + ')',
                  backgroundSize: 'cover',
                }
              : {}
          "
        >
          <small>MEMBER　 /　{{ tier?.name }}</small
          ><strong>{{ program.cardName }}</strong
          ><span>••••　••••　1001</span>
        </div>
        <div class="tabs">
          <button
            v-for="(row, i) in program.tiers"
            :key="row.level"
            type="button"
            v-show="!row.removed"
            :aria-pressed="i === preview"
            @click="preview = i"
          >
            {{ row.name }}
          </button>
        </div>
        <strong>{{ tier?.minPoints }} 积分起</strong>
        <p>{{ tier?.benefit }}</p>
        <hr />
        <p>{{ program.benefits }}</p>
        <img v-if="program.privilegeImage" :src="program.privilegeImage" alt="会员权益说明" />
      </aside>
    </div>
  </section>
</template>
<style scoped>
.privileges {
  container-type: inline-size;
}
header,
footer,
.tabs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
header {
  margin-bottom: 20px;
}
h2,
h3 {
  margin: 0 0 12px;
}
h3 {
  font-size: 16px;
}
p {
  color: #607385;
  font-size: 14px;
  line-height: 1.8;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(285px, 1fr);
  gap: 20px;
  align-items: start;
}
.panel {
  padding: 22px;
  min-width: 0;
}
.level {
  display: grid;
  align-items: center;
  grid-template-columns: 40px minmax(94px, 1fr) 94px 1.6fr;
  gap: 10px;
}
.level b {
  font-size: 13px;
  color: var(--accent);
}
.el-input-number {
  width: 100%;
}
aside {
  position: sticky;
  top: 12px;
}
aside img {
  width: 100%;
  border-radius: 8px;
}
.card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 160px;
  gap: 14px;
  color: white;
  padding: 22px;
  border-radius: 16px;
  background: linear-gradient(125deg, #192431, #475b71);
  overflow-wrap: anywhere;
}
.card.gold {
  background: linear-gradient(125deg, #6f451a, #bb8e54);
}
.card.jade {
  background: linear-gradient(125deg, #113931, #368173);
}
.card strong {
  font-size: 24px;
}
.card span {
  letter-spacing: 0.09em;
}
.tabs {
  margin: 20px 0;
}
button[aria-pressed] {
  background: #f3f6f9;
  border: 0;
  color: #596779;
  flex: 1;
  cursor: pointer;
  min-width: 0;
  overflow-wrap: anywhere;
  padding: 10px 4px;
  border-radius: 8px;
}
button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--soft);
  font-weight: 600;
}
hr {
  border: 0;
  border-top: 1px solid #e5ebef;
}
footer {
  justify-content: flex-end;
}
@container (max-width:960px) {
  .level {
    grid-template-columns: 40px 1fr 94px;
  }
  .benefit {
    grid-column: 2/-1;
  }
}
@container (max-width:690px) {
  .layout {
    grid-template-columns: 1fr;
  }
  .level {
    grid-template-columns: 36px 1fr 78px;
  }
  .panel {
    padding: 14px;
  }
}
</style>
