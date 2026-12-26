<script setup lang="ts">
import { ref, computed } from 'vue'
import { tileAt, pointAt } from './branchMap'
const lng = defineModel<string>('lng', { required: true })
const lat = defineModel<string>('lat', { required: true })
const zoom = ref(15),
  locating = ref(false),
  warning = ref(''),
  showMap = ref(false)
const tiles = computed(() => {
  const list: { src: string; x: number; y: number }[] = []
  const p = center.value
  if (!p || !showMap.value) return list
  const grid = 2 ** zoom.value
  for (let x = Math.floor((p.x - 380) / 256); x <= Math.floor((p.x + 380) / 256); x++)
    for (
      let y = Math.max(0, Math.floor((p.y - 100) / 256));
      y <= Math.min(grid - 1, Math.floor((p.y + 100) / 256));
      y++
    ) {
      const col = (x + grid) % grid
      list.push({
        src: 'https://tile.openstreetmap.org/' + zoom.value + '/' + col + '/' + y + '.png',
        x: x * 256 - p.x,
        y: y * 256 - p.y,
      })
    }
  return list
})
const center = computed(() => {
  if (
    !lng.value?.trim() ||
    !lat.value?.trim() ||
    !(Math.abs(Number(lng.value)) <= 180 && Math.abs(Number(lat.value)) <= 90)
  )
    return
  return tileAt(Number(lng.value), Number(lat.value), zoom.value)
})
function setPosition(longitude: number, latitude: number) {
  lng.value = longitude.toFixed(6)
  lat.value = latitude.toFixed(6)
}
function locate() {
  if (!navigator.geolocation) {
    warning.value = '此设备无法定位，请手工填写坐标。'
    return
  }
  locating.value = true
  warning.value = ''
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      setPosition(coords.longitude, coords.latitude)
      locating.value = false
    },
    () => {
      warning.value = '未能取得位置，请手工填写坐标。'
      locating.value = false
    },
    { timeout: 8000, enableHighAccuracy: true },
  )
}
function pick(e: MouseEvent) {
  if (!center.value) return
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const p = pointAt(
    center.value.x + e.clientX - rect.left - rect.width / 2,
    center.value.y + e.clientY - rect.top - rect.height / 2,
    zoom.value,
  )
  setPosition(p.longitude, p.latitude)
}
</script>
<template>
  <div class="picker">
    <el-button size="small" :loading="locating" @click="locate">使用当前位置</el-button>
    <el-button size="small" :disabled="!center" @click="showMap = !showMap">{{
      showMap ? '关闭底图' : '载入 OpenStreetMap 底图'
    }}</el-button>
    <template v-if="center"
      ><el-button size="small" :disabled="zoom >= 18" @click="zoom++">放大</el-button
      ><el-button size="small" :disabled="zoom <= 3" @click="zoom--">缩小</el-button></template
    >
    <p>先定位或输入经纬度，再点击地图微调。仅载入底图后才向 OpenStreetMap 请求附近的地图瓦片。</p>
    <div v-if="center" class="map" aria-label="选择门店位置" @click="pick">
      <img
        v-for="t in tiles"
        :key="t.src"
        alt=""
        width="256"
        height="256"
        :src="t.src"
        :style="{ left: 'calc(50% + ' + t.x + 'px)', top: 'calc(50% + ' + t.y + 'px)' }"
        @error="warning = '底图加载失败，可以通过坐标继续编辑。'"
      />
      <span v-if="!showMap">北 ↑　{{ lng }}，{{ lat }}</span>
    </div>
    <a
      v-if="center && showMap"
      target="_blank"
      href="https://www.openstreetmap.org/copyright"
      rel="noopener noreferrer"
      >© OpenStreetMap contributors</a
    >
    <p v-if="warning" role="alert">{{ warning }}</p>
  </div>
</template>
<style scoped>
.picker {
  grid-column: 1/-1;
  margin-bottom: 18px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.map {
  cursor: crosshair;
  position: relative;
  overflow: hidden;
  height: 200px;
  background-color: #eff6f4;
  background-image:
    linear-gradient(#799b9830 1px, transparent 1px),
    linear-gradient(90deg, #799b9830 1px, transparent 1px);
  background-size: 32px 32px;
  background-position: center;
}
.map img {
  position: absolute;
  max-width: none;
  pointer-events: none;
}
.map::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  border: 3px solid white;
  box-shadow: 0 0 0 1px #155546;
  background: #007958;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  transform: translate(-50%, -50%);
}
.map span {
  position: absolute;
  top: 10px;
  left: 14px;
  color: #155546;
}
</style>
