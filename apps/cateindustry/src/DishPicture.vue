<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Utensils } from '@lucide/vue'
import { artwork } from './art'
import type { CateDish } from '@weact/api'

const props = defineProps<{ dish: CateDish; large?: boolean }>()
const src = computed(
  () =>
    artwork(props.large ? props.dish.dPictureBig : props.dish.dPicture) ||
    artwork(props.large ? props.dish.dPicture : props.dish.dPictureBig),
)
const failed = ref(false)
watch(src, () => {
  failed.value = false
})
</script>
<template>
  <span class="dish-picture" :class="{ 'dish-portrait': large }" aria-hidden="true">
    <img v-if="src && !failed" alt="" :src="src" loading="lazy" @error="failed = true" />
    <Utensils v-else :size="large ? 60 : 26" :stroke-width="1.4" />
  </span>
</template>
