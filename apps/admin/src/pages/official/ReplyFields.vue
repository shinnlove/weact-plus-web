<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { types, answer, type State, type Answer, type Kind } from './model'
const props = defineProps<{ state: State; media?: boolean; customer?: boolean }>()
const item = defineModel<Answer>({ required: true })
function file(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f) return
  input.value = ''
  const { kind } = item.value
  const image = kind === 'image'
  const format = image
    ? /\.(jpg|jpeg|png|gif)$/i
    : kind === 'voice'
      ? /\.(amr|mp3|wav|wma)$/i
      : /\.mp4$/i
  const limit = kind === 'video' ? 10 : 2
  if (!format.test(f.name) || f.size > limit * 1024 * 1024)
    return ElMessage.warning('请检查文件格式和大小')
  item.value.value = f.name
}
</script>
<template>
  <label class="oa-field"
    >回复类型<select
      :value="item.kind"
      @change="item = answer(($event.target as HTMLSelectElement).value as Kind)"
    >
      <option
        v-for="kind in (Object.keys(types) as Kind[]).filter((k) =>
          props.customer
            ? ['text', 'news'].includes(k)
            : props.media || ['text', 'news', 'link'].includes(k),
        )"
        :key="kind"
        :value="kind"
      >
        {{ types[kind] }}
      </option>
    </select></label
  >
  <label v-if="item.kind === 'text'" class="oa-field"
    >回复内容<textarea
      v-model="item.value"
      maxlength="2048"
      rows="4"
      placeholder="输入回复给顾客的文字"
    ></textarea>
  </label>
  <label v-else-if="item.kind === 'link'" class="oa-field"
    >链接地址<input v-model.trim="item.value" maxlength="255" placeholder="https://"
  /></label>
  <template v-else-if="item.kind === 'news'">
    <label class="oa-field"
      >图文素材<select v-model="item.value">
        <option value="">选择已保存的图文</option>
        <option v-for="m in state.materials" :key="m.id" :value="m.id">
          {{ m.articles[0].title }}（{{ m.articles.length }} 篇）
        </option>
      </select></label
    >
    <div v-if="item.value" class="oa-shade">
      <p v-for="(a, i) in state.materials.find((r) => r.id === item.value)?.articles" :key="i">
        {{ i + 1 }}　{{ a.title }}
      </p>
    </div>
  </template>
  <template v-else
    ><label :key="item.kind" class="oa-field"
      >选择{{ types[item.kind]
      }}<input
        type="file"
        :accept="
          item.kind === 'voice'
            ? '.amr,.mp3,.wav,.wma'
            : item.kind === 'image'
              ? '.png,.jpg,.jpeg,.gif'
              : '.mp4'
        "
        @change="file"
      />
      <small
        >{{
          item.kind === 'image'
            ? 'JPG、PNG、GIF，最多 2 MB'
            : item.kind === 'voice'
              ? 'AMR、MP3、WAV、WMA，最多 2 MB'
              : 'MP4，最多 10 MB'
        }}。仅模拟上传，保存文件名。</small
      ></label
    >
    <div class="oa-line">
      已选 {{ item.value || '无' }}
      <el-button
        size="small"
        @click="
          item.value =
            '示例' +
            types[item.kind] +
            (item.kind === 'voice' ? '.mp3' : item.kind === 'video' ? '.mp4' : '.jpg')
        "
        >使用示例文件</el-button
      >
    </div></template
  >
</template>
