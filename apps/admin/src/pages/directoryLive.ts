import { officeRequest } from '@weact/ui/liveOffice'
import { ElMessage } from 'element-plus'
import { ref } from 'vue'

export interface DirectoryBranch {
  subbranch_id: string
  subbranch_name: string
}
export function branchChoices() {
  return officeRequest<DirectoryBranch[]>('/Admin/GuideManage/addGuideInfo')
}
export function useDirectoryTask() {
  const busy = ref(false)
  async function run(work: () => Promise<void>) {
    if (busy.value) return
    busy.value = true
    try {
      await work()
    } catch (e) {
      ElMessage.error(e instanceof Error ? e.message : '未能确认结果，请刷新核对')
    } finally {
      busy.value = false
    }
  }
  return { busy, run }
}
