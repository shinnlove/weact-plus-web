// A separate self-contained file per app for local design reviews without Node.
import { readFile, writeFile } from 'node:fs/promises'
for (const app of ['admin', 'subbranch']) {
  const dir = new URL('../apps/' + app + '/dist-demo/', import.meta.url)
  const read = (file) => readFile(new URL(file, dir), 'utf8')
  const html = await read('index.html')
  const script = html.match(/<script [^>]*src="([^"]+)"[^>]*><\/script>/)
  const css = html.match(/<link [^>]*href="([^"]+\.css)"[^>]*>/)
  if (!script || !css) throw new Error('Unexpected Vite output')
  const js = (await read(script[1])).replace(/<\/script/gi, '<\\/script')
  const style = await read(css[1])
  const notices = (await read('third-party-licenses.md'))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
  const page = html
    .replace(script[0], () => '<script type="module">' + js + '</script>')
    .replace(css[0], () => '<style>' + style + '</style>')
    .replace('</body>', () => '<pre hidden id="third-party-notices">' + notices + '</pre></body>')
  await writeFile(new URL('index.html', dir), page)
}
