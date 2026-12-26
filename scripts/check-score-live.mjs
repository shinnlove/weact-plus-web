// 使用本机合成会员的总部积分。先在演示库导入 05-score.sql。
import { expect as base } from '@playwright/test'
import { launch, login } from './live-browser.mjs'
const expect = base.configure({timeout:30000})
const browser = await launch()
const button = (p,name) => p.getByRole('button',{name,exact:true})
const errors = []
let page
try {
  page=await login(browser,'home','buyer')
  page.on('response', r=>{
    const uri = new URL(r.url()).pathname
    if (uri.startsWith('/api/') || r.status()>=400) errors.push(r.status()+' '+uri)
  })
  const entry = 'https://home.weact.test:8443/shop/?eid=demo-shop#/points?tab=offers'
  const points = () => page.evaluate(async ()=>(await (await fetch('/Home/MemberHandle/summary')).json()).customer.total_score)
  const before = await points()
  expect(before).toBeGreaterThanOrEqual(160)
  await page.goto(entry)
  await page.getByRole('link',{name:'去兑换',exact:true}).first().click()
  await button(page,'米白').click()
  await button(page,'M').click()
  await button(page,'增加兑换数量').click()
  await button(page,'到店自提').click()
  await page.getByPlaceholder('联系人姓名').fill('本地验收')
  await page.getByPlaceholder('手机号码').fill('13900000011')
  await button(page,'提交兑换').click()
  await button(page,'确认兑换').click()
  await expect(button(page,'取消兑换')).toBeVisible()
  expect(await points()).toBe(before-160)
  await button(page,'取消兑换').click()
  await page.getByPlaceholder(/请填写取消原因/).fill('恢复积分和规格库存')
  await button(page,'确认取消').click()
  await expect(page.locator('.reason')).toContainText('恢复积分和规格库存')
  await page.reload()
  await expect(page.locator('.reason')).toContainText('已退回 160 积分')
  expect(await points()).toBe(before)
  expect(errors).toEqual([])
  console.log('总部积分明细、分级选品、兑换两件、取消和刷新回读通过')
} catch(e) {
  console.error((await page?.locator('body').innerText())?.slice(-400),errors)
  throw e
} finally {await browser.close()}
