// Same origin allows two independent bundles to share just the mock inventory.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
}
const port = Number(process.env.PORT || 4173)
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (['/', '/admin', '/subbranch'].includes(path)) {
    res.writeHead(302, { Location: path === '/' ? '/admin/' : path + '/' }).end()
    return
  }
  const match = path.match(/^\/(admin|subbranch)\/(index\.html|mockServiceWorker\.js|assets\/[\w.-]+)?$/)
  if (match) {
    const [, app, file = 'index.html'] = match
    try {
      const bytes = await readFile(new URL('../apps/' + app + '/dist/' + file, import.meta.url))
      res
        .writeHead(200, {
          'Content-Type': mime[extname(file)] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        })
        .end(bytes)
      return
    } catch {
      /* Return a plain 404 for missing builds. */
    }
  }
  res.writeHead(404).end('Missing preview file. Run pnpm build first.')
}).listen(port, '127.0.0.1', () => {
  for (const app of ['admin', 'subbranch']) console.log('http://127.0.0.1:' + port + '/' + app + '/')
})
