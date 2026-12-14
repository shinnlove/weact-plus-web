import { dispatch, type MockScope } from './index'
export async function startWorker(scope: MockScope) {
  const [{ http, HttpResponse }, { setupWorker }] = await Promise.all([
    import('msw'),
    import('msw/browser'),
  ])
  const prefix = '/api/' + scope
  const worker = setupWorker(
    ...[
      prefix + '/*',
      '/auth/status',
      ...(scope === 'wemall'
        ? ['/WeMall/*', '/Home/*']
        : scope === 'cateindustry'
          ? ['/CateIndustry/*', '/wechat/cate/pay/*']
          : scope === 'subbranch'
            ? [
                '/Subbranch/CateMenu/*',
                '/Subbranch/CateOrder/*',
                '/Subbranch/CateBill/*',
                '/Subbranch/CouponEnroll/*',
              ]
            : scope === 'admin'
              ? [
                  '/Admin/CateManageRequest/*',
                  '/Admin/CustomerServiceRequest/*',
                  '/Admin/OrderManageRequest/*',
                  '/Admin/ProductManageRequest/getAllCategory',
                  '/Admin/ScoreExchangeRequest/*',
                  '/Admin/ScoreProductManageRequest/*',
                  '/Admin/ScoreProductManage/*',
                  '/Admin/SubbranchProduct/*',
                  '/Admin/SubbranchProductRequest/*',
                  '/Admin/SubbranchRequest/*',
                  '/Admin/SubbranchAuthorizeRequest/*',
                  '/Admin/Enterprise/main',
                ]
              : []),
    ].map((pattern) =>
      // MSW 的字符串路径忽略大小写，不能把 /wemall/assets 当成 /WeMall 接口。
      http.all(
        new RegExp(
          '^' +
            location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
            pattern.replace('*', '.*') +
            '$',
        ),
        async ({ request }) => {
          const url = new URL(request.url)
          const reply = await dispatch(
            scope,
            {
              method: request.method,
              path: url.pathname.startsWith(prefix + '/')
                ? url.pathname.slice(prefix.length)
                : url.pathname + url.search,
              idempotencyKey: request.headers.get('Idempotency-Key') || '',
              csrf: request.headers.get('X-CSRF-Token') || '',
              contentType: request.headers.get('Content-Type') || '',
              authorization: request.headers.get('authorization'),
              ...(request.headers.get('Content-Type')?.startsWith('multipart/form-data')
                ? { form: await request.formData() }
                : { body: await request.text() }),
            },
            localStorage,
          )
          if (reply.status === 204) return new HttpResponse(null, { status: 204 })
          return HttpResponse.json(reply.data ?? null, { status: reply.status })
        },
      ),
    ),
  )
  await worker.start({
    serviceWorker: { url: new URL('./mockServiceWorker.js', document.baseURI).href },
    onUnhandledRequest: 'bypass',
    quiet: true,
  })
}
