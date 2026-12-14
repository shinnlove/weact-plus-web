import { readdir, readFile } from 'node:fs/promises'
import { apps } from './features.mjs'
for (const app of Object.keys(apps)) {
  const dir = new URL('../apps/' + app + '/dist-api/', import.meta.url)
  for (const file of await readdir(dir, { recursive: true })) {
    if (file.endsWith('mockServiceWorker.js')) throw Error(app + ' 联调构建含 MSW')
    if (!file.endsWith('.js')) continue
    const text = await readFile(new URL(file, dir), 'utf8')
    if (/weact123|suchuan\.ops|weact:demo:credential|weact:demo:session:|mock-csrf-/.test(text))
      throw Error(app + ' 联调构建含模拟账号或演示会话 ' + file)
  }
}
console.log('四个联调构建均未发现演示账号、模拟会话标记或 MSW Worker。')
