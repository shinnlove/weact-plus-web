// 使用本地接口清单验证部署站点的 Spring 方法映射。OPTIONS 不提交业务表单。
// 本脚本单独检查路由可达性，表单、权限、回读与数据库副作用由其他 live 用例覆盖。
import { readFileSync } from 'node:fs'
import { launch, login, demoPassword } from './live-browser.mjs'
import assert from 'node:assert/strict'
const matrix = readFileSync(process.env.WEACT_ROUTE_MATRIX || '../weact-plus/scripts/web-routes.tsv','utf8')
  .trim().split('\n').map(line=>line.split('\t'))
const roles={home:'buyer',wemall:'buyer',cateindustry:'buyer',admin:'merchant',subbranch:'branch',superadmin:'platform'}
const sites=process.argv.length>2?process.argv.slice(2):Object.keys(roles)
const browser=await launch()
const errors=[]
try{
 for(const site of sites){
  assert.ok(Object.hasOwn(roles,site))
  let page
  if(site==='superadmin'){
    page=await browser.newPage({ignoreHTTPSErrors:true})
    await page.goto('https://superadmin.weact.test:8443/platform/?e_id=demo-shop')
    await page.getByRole('button',{name:'前往统一登录'}).click()
    await page.locator('#password input[name=account]').waitFor()
    assert.equal(new URL(page.url()).origin,'https://auth.weact.test:8443')
    await page.locator('#password input[name=account]').fill(roles[site])
    await page.locator('#login-password').fill(demoPassword())
    await page.locator('#password button[type=submit]').click()
    await page.getByRole('button',{name:'开通企业',exact:true}).waitFor()
  }else page=await login(browser,site,roles[site])
  const origin='https://'+site+'.weact.test:8443'
  assert.equal(new URL(page.url()).origin, origin)
  const rows=matrix.filter(([s])=>s===site)
  assert.ok(rows.length>0)
  let passed=0
  for (const [,method,template] of rows){
    const path=template.replace('{id:[a-f0-9]{32}}','0'.repeat(32)).replace('{mediaId:[a-f0-9]{32}}','0'.repeat(32)).replace('{orderId}','p0-home-shipped').replace('{action}','OPTIONS')
    assert.ok(/^\/[a-z0-9][a-z0-9_./-]*$/i.test(path) && !path.includes('..'))
    const {status, allow}=await page.evaluate(async path=>{
      const response=await fetch(path,{method:'OPTIONS',redirect:'manual',credentials:'same-origin'})
      return {status:response.status,allow:response.headers.get('allow')||''}
    },path)
    if(status===200 && allow.split(/,\s*/).includes(method)) passed++
    else errors.push([site,method,template,status,allow])
  }
  console.log(site,passed,'/',rows.length)
  await page.context().close()
 }
 if(errors.length) console.error(errors.slice(0,10))
 assert.equal(errors.length,0)
} finally {await browser.close()}
