import { defineConfig, type Plugin } from 'vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import vue from '@vitejs/plugin-vue'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { basename } from 'node:path'

function mockWorker(): Plugin {
  const source = readFileSync(
    fileURLToPath(new URL('./node_modules/msw/lib/mockServiceWorker.js', import.meta.url)),
    'utf8',
  )
  return {
    name: 'weact-mock-worker',
    configureServer(server) {
      server.middlewares.use('/mockServiceWorker.js', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript')
        res.end(source)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'mockServiceWorker.js', source })
    },
  }
}

export default defineConfig(({ mode }) => {
  const offline = mode === 'demo'
  const live = mode === 'api'
  const port = basename(process.cwd()) === 'admin' ? 5173 : 5174
  return {
    base: './',
    server: { port, host: '127.0.0.1', strictPort: true },
    plugins: [
      vue(),
      Components({ dirs: [], dts: false, resolvers: [ElementPlusResolver()] }),
      !offline && !live && mockWorker(),
    ],
    // The UI resolver injects style entries after Vite scans the Vue source.
    optimizeDeps: {
      noDiscovery: true,
      include: [
        'vue',
        'pinia',
        'axios',
        'vue-router',
        'element-plus',
        'element-plus/es',
        'element-plus/es/locale/lang/zh-cn',
        '@lucide/vue',
        'msw',
        'msw/browser',
      ],
    },
    resolve: { dedupe: ['vue', 'vue-router', 'pinia'] },
    define: { __WEACT_BACKEND__: JSON.stringify(live ? 'api' : offline ? 'offline' : 'msw') },
    build: {
      target: 'es2022',
      license: { fileName: 'third-party-licenses.md' },
      outDir: offline ? 'dist-demo' : live ? 'dist-api' : 'dist',
      cssCodeSplit: false,
      modulePreload: !offline,
      rollupOptions: offline ? { output: { inlineDynamicImports: true } } : {},
    },
  }
})
