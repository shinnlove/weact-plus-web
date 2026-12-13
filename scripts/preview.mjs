// Same origin allows independent applications to share the demo ledger.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { apps } from './features.mjs'
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
}
const port = Number(process.env.PORT || 4173)
createServer(async (req, res) => {
  const { pathname: path, search } = new URL(req.url, 'http://localhost')
  if (path === '/' || Object.hasOwn(apps, path.slice(1))) {
    res.writeHead(302, { Location: (path === '/' ? '/admin/' : path + '/') + search }).end()
    return
  }
  const match = path.match(/^\/([a-z]+)\/(index\.html|mockServiceWorker\.js|assets\/[\w.-]+)?$/)
  if (match && Object.hasOwn(apps, match[1])) {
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
  for (const app of Object.keys(apps)) console.log('http://127.0.0.1:' + port + '/' + app + '/')
})
