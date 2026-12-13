<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { Popup as VanPopup, showToast } from 'vant'
import { Check, X, UserRoundCheck } from '@lucide/vue'
import type { MallGuide, Store } from '@weact/api'
import { api, useShop } from './shop'
import { errorText } from './format'
import Notice from './Notice.vue'

const { store } = defineProps<{ store: Store }>()
const emit = defineEmits<{ close: []; saved: [rows: MallGuide[]] }>()
const shop = useShop()
const rows = ref<MallGuide[]>([])
const current = computed(() => rows.value.find((g) => g.selected)?.id || '')
const old = computed(() => shop.previousGuide(store.id, rows.value))
const pending = ref(false)
const saving = ref(false)
const error = ref('')
const failure = ref('')
async function load() {
  if (pending.value) return
  pending.value = true
  failure.value = ''
  try {
    rows.value = (await api.guides(store.id)).filter((g) => g.storeId === store.id)
  } catch (e) {
    failure.value = errorText(e)
  } finally {
    pending.value = false
  }
}
onMounted(load)
async function choose(guideId: string) {
  if (saving.value || pending.value) return
  saving.value = true
  try {
    // 全店导购均停用时列表为空，服务端已解绑，无需再提交一次解绑。
    const unchanged =
      !rows.value.length || (guideId === current.value && rows.value.some((g) => g.hasPreference))
    const result = unchanged
      ? rows.value
      : await api.selectGuide(store.id, {
          guideId,
          previousGuideId: current.value,
        })
    shop.syncGuides(store.id, result)
    emit('saved', result)
    emit('close')
    if (!unchanged) showToast(guideId ? '已更新本店专属导购' : '本店暂不选择导购')
  } catch (e) {
    error.value = errorText(e)
    await load()
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <VanPopup
    :show="true"
    position="bottom"
    class="sheet"
    :close-on-click-overlay="!saving"
    @update:show="emit('close')"
  >
    <header class="sheet-head split">
      <h2>选择导购</h2>
      <button aria-label="关闭" class="icon" :disabled="saving" @click="emit('close')">
        <X :size="21" />
      </button>
    </header>
    <p class="muted">{{ store.name }} · 更换仅影响本店后续订单</p>
    <Notice v-if="pending || failure" :busy="pending" :hint="failure" title="导购暂时无法加载">
      <button class="button outline" @click="load">重试</button>
    </Notice>
    <template v-else>
      <p v-if="error" role="alert" class="failure">{{ error }}</p>
      <p v-else-if="old" class="hint accent">你上次选择了{{ old.name }}，再次点选即可沿用。</p>
      <p v-else-if="store.id === shop.storeId && shop.guideId !== current" class="hint accent">
        本店导购已变动，请重新确认。
      </p>
      <p v-if="!rows.length" class="hint muted">本店暂无在职导购</p>
      <button
        v-for="person in rows"
        :key="person.id"
        class="pick row"
        :disabled="saving"
        :aria-label="person.name"
        :aria-pressed="person.selected"
        @click="choose(person.id)"
      >
        <UserRoundCheck :size="20" />
        <span class="stretch">
          {{ person.name }} <small>{{ person.level }} · {{ person.role }}</small>
          <span class="muted" v-if="person.introduction">{{ person.introduction }}</span>
        </span>
        <Check v-if="person.selected" :size="19" />
      </button>
      <button class="pick row" :disabled="saving" @click="choose('')">
        <span class="stretch">暂不选择</span><Check v-if="!current" :size="19" />
      </button>
    </template>
  </VanPopup>
</template>
<style scoped>
.pick {
  width: 100%;
  text-align: left;
  padding: 17px 0;
  font-size: 15px;
  border-bottom: 1px solid var(--rule);
  overflow-wrap: anywhere;
}
.hint,
.failure {
  margin-top: 13px;
}
small {
  color: var(--accent);
  margin-left: 6px;
  font-size: 12px;
}
.pick .muted {
  display: block;
  margin-top: 5px;
}
</style>
