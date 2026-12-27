<script setup lang="ts">
import { reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { MemberProgram, MerchantApi } from '@weact/api'
import { failureText } from '@weact/ui/OrderList'

import type { MemberDirectory, MemberTierRow, Program } from '@weact/ui/memberDirectory'
const { api, program, directory } = defineProps<{
  api: MerchantApi
  program: Program
  directory: MemberDirectory
}>()
const emit = defineEmits<{ close: []; saved: []; refresh: []; changed: [] }>()
const editable = 'mode' in program ? undefined : program
const levels = ref('mode' in program ? program.tiers : [])
const tier = ref<MemberTierRow>()
const form =
  editable &&
  reactive({
    ...editable,
    tiers: editable.tiers.map((t) => ({ ...t, minPoints: String(t.minPoints) })),
  })
const themes = { ink: '墨黑', gold: '暖金', jade: '松绿' }
const saving = ref(false)
const stale = ref(false)
const error = ref('')

function validate(): MemberProgram {
  if (!form || !editable) throw Error('请重新读取会员卡')
  const cardName = form.cardName.trim()
  const benefits = form.benefits.trim()
  if (!cardName || !benefits) throw new Error('请填写会员卡名称和通用权益')
  const tiers = form.tiers.map((t) => ({
    ...t,
    name: t.name.trim(),
    benefit: t.benefit.trim(),
    minPoints: Number(t.minPoints),
  }))
  if (tiers.some((t) => !t.name || !t.benefit)) throw new Error('请填写各等级的名称和专属权益')
  if (new Set(tiers.map((t) => t.name)).size !== tiers.length) throw new Error('各等级名称不能重复')
  if (
    tiers.some(
      (t, i) =>
        !/^\d{1,6}$/.test(form.tiers[i].minPoints) || (i > 0 && t.minPoints <= tiers[i - 1].minPoints),
    )
  )
    throw new Error('等级门槛须为递增的整数，最高 999999 分')
  return { ...editable, version: editable.version, theme: form.theme, cardName, benefits, tiers }
}
async function save() {
  if (saving.value || stale.value) return
  saving.value = true
  error.value = ''
  try {
    await api.updateMemberProgram(validate())
    ElMessage.success('会员卡与等级权益已更新')
    emit('saved')
  } catch (e) {
    error.value = failureText(e)
    stale.value = /刷新|版本|已更新/.test(error.value)
  } finally {
    saving.value = false
  }
}
async function persist(remove?: string) {
  if (saving.value || !directory.accounts) return
  saving.value = true
  error.value = ''
  try {
    if (remove) {
      const ok = await ElMessageBox.confirm('仅允许删除未被使用的等级。', '删除等级', {
        confirmButtonText: '删除',
      }).then(
        () => true,
        () => false,
      )
      if (!ok) return
      await directory.accounts.removeTier(remove)
    } else if (tier.value) await directory.accounts.saveTier(tier.value)
    else return
    tier.value = undefined
    emit('changed')
    const result = await directory.program()
    if ('mode' in result) levels.value = result.tiers
  } catch (e) {
    error.value = failureText(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <el-drawer
    :title="form ? '会员卡设置' : '会员等级'"
    :model-value="true"
    size="min(730px, 96vw)"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    @close="emit('close')"
  >
    <el-form v-if="form" label-position="top" :disabled="saving || stale" @submit.prevent="save">
      <div class="appearance">
        <section
          class="preview"
          :class="form.theme"
          :style="
            form.cover
              ? {
                  backgroundImage: 'linear-gradient(90deg,#0009,#0003),url(' + form.cover + ')',
                  backgroundSize: 'cover',
                }
              : {}
          "
          aria-label="会员卡预览"
        >
          <svg viewBox="0 0 380 185" preserveAspectRatio="none" aria-hidden="true">
            <path
              v-for="i in 17"
              :key="i"
              :d="
                'M 10 ' +
                (215 + i * 2) +
                ' Q 232 ' +
                (83 + i * 7) +
                ' 282 ' +
                (38 + i * 4) +
                ' T 405 ' +
                (-28 + i * 5)
              "
            />
          </svg>
          <header>
            SUCHUAN <span>{{ form.tiers[0].name }}</span>
          </header>
          <h2>{{ form.cardName }}</h2>
          <p>•••• 1001</p>
          <div><b>0</b> 积分</div>
        </section>
        <div>
          <el-form-item label="会员卡名称" required
            ><el-input v-model="form.cardName" placeholder="请输入会员卡名称" maxlength="30"
          /></el-form-item>
          <el-form-item label="卡面主题">
            <el-radio-group v-model="form.theme"
              ><el-radio-button v-for="(label, key) in themes" :key="key" :value="key">{{
                label
              }}</el-radio-button></el-radio-group
            >
          </el-form-item>
        </div>
      </div>
      <h3>等级与权益</h3>
      <p class="note">
        品牌积分在各门店通用。保存后会按积分余额重新计算自动定级会员的等级，手动指定的等级保持不变。
      </p>
      <section v-for="t in form.tiers.filter((t) => !t.removed)" :key="t.level" class="tier">
        <span>LV.{{ t.level }}</span>
        <el-form-item label="等级名称" required
          ><el-input v-model="t.name" :aria-label="'等级 ' + t.level + ' 名称'" maxlength="50"
        /></el-form-item>
        <el-form-item label="最低积分" required
          ><el-input
            v-model="t.minPoints"
            inputmode="numeric"
            :aria-label="'等级 ' + t.level + ' 最低积分'"
            :disabled="t.level === 1"
            maxlength="6"
        /></el-form-item>
        <el-form-item label="专属权益" required
          ><el-input
            v-model="t.benefit"
            :aria-label="'等级 ' + t.level + ' 专属权益'"
            type="textarea"
            :autosize="{ minRows: 1, maxRows: 4 }"
            maxlength="5000"
        /></el-form-item>
      </section>
      <el-form-item label="通用权益" required>
        <el-input
          v-model="form.benefits"
          aria-label="通用权益"
          type="textarea"
          :rows="4"
          maxlength="10000"
          show-word-limit
          placeholder="说明品牌会员的通用权益和使用方式"
        />
      </el-form-item>
    </el-form>
    <template v-else>
      <h3>等级与权益</h3>
      <p class="note">按消费门槛维护等级。已被会员使用的等级不可删除。</p>
      <el-table :data="levels" row-key="id" empty-text="暂无自定义会员等级">
        <el-table-column prop="level" label="级别" width="78" />
        <el-table-column prop="name" label="等级名称" />
        <el-table-column prop="minConsumption" label="消费门槛" />
        <el-table-column prop="benefit" label="权益" show-overflow-tooltip />
        <el-table-column label="操作" width="114"
          ><template #default="{ row }">
            <el-button link type="primary" :disabled="saving" @click="tier = { ...row }">编辑</el-button>
            <el-button link type="danger" :disabled="saving" @click="persist(row.id)">删除</el-button>
          </template></el-table-column
        >
      </el-table>
      <el-form
        v-if="tier"
        class="tier tier-form"
        label-position="top"
        :disabled="saving"
        @submit.prevent="persist()"
      >
        <el-form-item label="级别"
          ><el-input-number v-model="tier.level" :min="0" :precision="0" :controls="false"
        /></el-form-item>
        <el-form-item label="等级名称"><el-input v-model="tier.name" maxlength="50" /></el-form-item>
        <el-form-item label="消费门槛"
          ><el-input-number v-model="tier.minConsumption" :min="0" :precision="0" :controls="false"
        /></el-form-item>
        <el-form-item label="权益说明"
          ><el-input type="textarea" v-model="tier.benefit" maxlength="5000"
        /></el-form-item>
      </el-form>
    </template>
    <template #footer>
      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />
      <el-button :disabled="saving" @click="emit('close')">取消</el-button>
      <template v-if="!form">
        <el-button
          v-if="!tier"
          type="primary"
          :disabled="saving"
          @click="tier = { id: '', level: 0, name: '', benefit: '', minConsumption: 0 }"
          >新增等级</el-button
        >
        <el-button v-else type="primary" :loading="saving" @click="persist()">保存等级</el-button>
      </template>
      <el-button v-else-if="stale" type="primary" @click="emit('refresh')">刷新列表</el-button>
      <el-button v-else type="primary" :loading="saving" @click="save">保存会员卡设置</el-button>
    </template>
  </el-drawer>
</template>
<style scoped>
.appearance,
.tier {
  display: grid;
  gap: 16px;
  align-items: center;
}
.appearance {
  grid-template-columns: 1fr 1fr;
  margin-bottom: 22px;
}
.preview {
  color: #ffefcf;
  background: linear-gradient(128deg, #302d2a, #56514c);
  border-radius: 12px;
  position: relative;
  isolation: isolate;
  padding: 18px 22px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.preview.gold {
  color: #4e331f;
  background: linear-gradient(124deg, #f7e6ca, #d5af80);
}
.preview.jade {
  color: #f9ebd2;
  background: linear-gradient(124deg, #173c36, #44645d);
}
.preview svg {
  inset: 0;
  position: absolute;
  z-index: -1;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 0.65;
  opacity: 0.22;
}
.preview header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11px;
  letter-spacing: 0.25em;
}
.preview span {
  border: 1px solid;
  border-radius: 18px;
  padding: 2px 9px;
  letter-spacing: 0;
  font-size: 12px;
}
.preview h2 {
  font:
    500 21px/1.4 'Songti SC',
    serif;
  margin: 8px 0 3px;
  letter-spacing: 0.08em;
}
.preview p {
  font-size: 12px;
  letter-spacing: 0.15em;
  margin-bottom: 14px;
}
.preview b {
  font:
    500 26px/1.2 Georgia,
    serif;
}
h3 {
  font-size: 16px;
}
.note {
  font-size: 13px;
  line-height: 1.6;
  color: #65768e;
  margin: 8px 0 14px;
}
.tier {
  grid-template-columns: 43px 128px 100px 1fr;
  align-items: start;
  background: #f6f8fc;
  padding: 13px;
  border-radius: 10px;
  margin-bottom: 12px;
}
.tier-form {
  margin-top: 18px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.tier-form .el-input-number {
  width: 100%;
}
.tier > span {
  color: var(--shade);
  font-weight: 600;
  margin-top: 35px;
}
.tier .el-form-item {
  margin: 0;
  min-width: 0;
}
.el-alert {
  margin-bottom: 12px;
}
@media (max-width: 680px) {
  .appearance {
    grid-template-columns: 1fr;
  }
  .tier {
    grid-template-columns: 42px 1fr 1fr;
    gap: 10px;
  }
  .tier .el-form-item:last-child {
    grid-column: 1/-1;
  }
}
</style>
