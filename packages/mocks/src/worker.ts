import type { Scope } from '@weact/api'
import { dispatch } from './index'
export async function startWorker(scope: Scope) {
  const [{ http, HttpResponse }, { setupWorker }] = await Promise.all([
    import('msw'),
    import('msw/browser'),
  ])
  const prefix = '/api/' + scope
  const worker = setupWorker(
    http.all(location.origin + prefix + '/*', async ({ request }) => {
      const reply = await dispatch(
        scope,
        {
          method: request.method,
          path: new URL(request.url).pathname.slice(prefix.length),
          authorization: request.headers.get('authorization'),
          body: await request.text(),
        },
        localStorage,
      )
      if (reply.status === 204) return new HttpResponse(null, { status: 204 })
      return HttpResponse.json(reply.data ?? null, { status: reply.status })
    }),
  )
  await worker.start({
    serviceWorker: { url: new URL('./mockServiceWorker.js', document.baseURI).href },
    onUnhandledRequest: 'bypass',
    quiet: true,
  })
}
