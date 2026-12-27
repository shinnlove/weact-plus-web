// 逐个打开后台本次登录实际可见的入口，并检查每个页面发出的请求和返回类型。
import { launch, login } from './live-browser.mjs'
import assert from 'node:assert/strict'

const browser=await launch()
const issues=[]
const seen=new Set()
const checked=[]
try{
 for(const site of ['admin','subbranch']){
    const page=await login(browser,site,site==='admin'?'merchant':'branch')
    const entries=await page.locator('.entries a').evaluateAll(links=>links.map(a=>[a.innerText,a.href]))
    assert.ok(entries.length>0)
    page.on('pageerror',e=>issues.push(e.message))
    page.on('response',res=>{
      const request=res.request(), path=new URL(res.url()).pathname
      const key=site+' '+request.method()+' '+path
      if(res.status()>=400 || path.startsWith('/api/') || res.fromServiceWorker()) issues.push(key+' '+res.status())
      if(!['xhr','fetch'].includes(request.resourceType())) return
      seen.add(key)
      if(res.status()===200 && res.headers()['content-type']?.includes('text/html')) issues.push(key+' 返回网页')
    })
    for (const [label,href] of entries) {
      await page.goto('about:blank')
      const response=await page.goto(href,{waitUntil:'networkidle',timeout:60000})
      if(response&&!response.ok()) issues.push(label+' '+response.status())
      const body=(await page.locator('body').innerText()).trim()
      if(body.length<5||body.includes('登录已失效')||body.includes('未取得公众号绑定状态')||body.includes('没有权限')) issues.push(label+' 页面不可用')
      const errors=await page.locator('.el-alert--error:visible,.el-message--error:visible').allTextContents()
      if(errors.length) issues.push(label+' '+errors.join(' ').slice(0,100))
      checked.push(label)
      console.log(site, label, '请求累计',seen.size)
    }
    await page.context().close()
 }
 console.log(checked.length,'个菜单入口',seen.size,'组请求')
 assert.deepEqual(issues,[])
}finally{ await browser.close() }
