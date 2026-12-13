// A separate self-contained file per app for local design reviews without Node.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
const pages = {}
for (const app of ['admin', 'subbranch', 'wemall']) {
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
  pages[app] = page
  await writeFile(new URL('index.html', dir), page)
}

// An offline three-app review does not need a server. Keep the standalone exports too.
const template = await readFile(new URL('./review.html', import.meta.url), 'utf8')
const escaped = JSON.stringify(pages).replaceAll('<', '\\u003c')
const output = new URL('../dist-demo/', import.meta.url)
await mkdir(output, { recursive: true })
await writeFile(
  new URL('WeAct.html', output),
  template.replace('__WEACT_PAGES__', () => escaped),
)
