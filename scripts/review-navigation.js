// 仅用于 build:demo 的联动外壳。应用仍由各自路由和会话决定允许显示的页面。
const $ = (selector, root = document) => root.querySelector(selector)
const pages = JSON.parse($('#pages').textContent)
const { version, apps, groups, journeys, legacy, walkthroughs } = JSON.parse($('#features').textContent)
const main = $('main')
const guide = $('dialog')
const directory = $('#directory')
const flow = $('#flow')
const appTabs = [...document.querySelectorAll('[data-app]')]
let active
let paired = false
let narrow = true
let selected = ''
let area = ''
let journey
let position = 0
const input = $('#query')
function node(tag, text = '', className = '') {
  const el = document.createElement(tag)
  el.textContent = text
  el.className = className
  return el
}
function button(text, click, className) {
  const el = node('button', text, className)
  el.onclick = click
  return el
}
function icon(path) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24',
    width: 16,
    height: 16,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.7,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
    'aria-hidden': 'true',
  }))
    svg.setAttribute(key, value)
  const shape = document.createElementNS(ns, 'path')
  shape.setAttribute('d', path)
  svg.append(shape)
  return svg
}
const icons = [
  'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  'M3 5h18v13H3z M9 22h6 M12 18v4 M3 9h18',
  'M4 16a9 9 0 1 1 7 4l-6 1z M8 10h8 M8 14h5',
  'M3 10l14-5v14L3 14z M6 15l2 6h3l-1-5 M21 8v8',
  'M3 4h18v16H3z M3 9h18 M7 15h5',
  'M12 2l8 4v6q0 6-8 10-8-4-8-10V6z M8 12l3 3 5-6',
  'M3 7h14v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z M17 8h2a3 3 0 0 1 0 6h-2 M3 22h15 M9 1v3',
  'M3 20h18 M5 16v-5m7 5V4m7 12V8',
  'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5M12 12v10M8 5l9 5',
  'M4 7h16l1 14H3z M8 10V6a4 4 0 0 1 8 0v4',
  'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4z M14 6v2m0 3v2m0 3v2',
  'M5 21v-2a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v2 M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  'M3 4h18v14H9l-5 4v-4H3z M8 9h8 M8 13h5',
  'M3 8h14v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z M17 9h2a3 3 0 0 1 0 6h-2 M6 3v2m4-2v2m4-2v2 M3 22h15',
]
function layout() {
  const mobile = active === 'wemall' || active === 'cateindustry'
  $('#resize').hidden = !mobile
  $('#resize').textContent = narrow ? '宽屏' : '手机宽度'
  main.classList.toggle('phone', narrow)
  $('#refresh').hidden = !active
  $('#home').setAttribute('aria-pressed', String(!active))
  for (const tab of appTabs) tab.setAttribute('aria-pressed', String(tab.dataset.app === active))
  directory.hidden = !!active
  main.hidden = !active
  $('#pair-info').hidden = !paired
  main.classList.toggle('paired', paired)
  if (paired) $('#resize').hidden = $('#refresh').hidden = true
  for (const frame of main.children)
    frame.inert = paired ? !['subbranch', 'cateindustry'].includes(frame.id) : frame.id !== active
}
// 从目录选择功能时按入口重新加载，以读取另一端刚写入的状态。普通切换保留现场。
function openApp(app, path, refresh = false) {
  if (app !== 'platform' && !Object.hasOwn(apps, app)) return
  paired = false
  if (path) sessionStorage.setItem('weact:review:route:' + app, path)
  active = app
  layout()
  const current = document.getElementById(app)
  if (current && !refresh && !path) return
  current?.remove()
  const frame = document.createElement('iframe')
  frame.title = app === 'platform' ? '平台管理' : apps[app]
  if (app === 'platform') frame.name = 'weact-platform'
  frame.id = app
  frame.srcdoc = pages[app === 'platform' ? 'admin' : app]
  main.appendChild(frame)
}
function home() {
  paired = false
  active = undefined
  journey = undefined
  flow.hidden = true
  layout()
}
function showStep(i) {
  const [title, , steps] = journey
  if (i >= steps.length) return home()
  position = i
  const [app, path, action] = steps[i]
  $('b', flow).textContent = title + ' · ' + (i + 1) + '/' + steps.length
  $('span', flow).textContent = '【' + apps[app] + '】' + action
  $('#prev').disabled = i === 0
  $('#next').textContent = i === steps.length - 1 ? '完成演练' : '下一步'
  flow.hidden = false
  openApp(app, path)
}
const scenarioIcons = { coupon: 10, meal: 13, order: 4, auth: 5, score: 8 }
const currentPaths = new Set()
for (const [id, title, detail, steps] of walkthroughs) {
  const card = button(
    '',
    () => {
      journey = [title, detail, steps]
      showStep(0)
    },
    'walkthrough',
  )
  card.dataset.scenario = id
  card.append(
    icon(icons[scenarioIcons[id]]),
    node('strong', title),
    node('span', detail),
    icon('M5 12h14m-6-6 6 6-6 6'),
  )
  $('#walkthroughs').append(card)
  for (const [app, path] of steps) currentPaths.add(app + path)
}
function isCurrent([app, path]) {
  return currentPaths.has(app + path)
}
for (const route of journeys) {
  const [name, hint, steps] = route
  const card = button(
    '',
    () => {
      guide.close()
      journey = route
      showStep(0)
    },
    'journey',
  )
  card.append(node('strong', name), node('span', hint), node('small', steps.length + ' 步 · 开始体验 →'))
  $('#journeys').append(card)
}
const all = groups.flatMap(([, items]) => items)
const sections = [['全部业务', all], ...groups]
const tabs = [['', '全部应用'], ['new', '本轮 P0'], ...Object.entries(apps)]
for (const [tab, title] of tabs) {
  const chip = button(title, () => {
    selected = tab
    area = ''
    render()
  })
  chip.dataset.tab = tab
  $('.chips').append(chip)
}
$('aside').append(node('p', '业务分类'))
for (const [index, [title]] of sections.entries()) {
  const key = index ? title : ''
  const link = button('', () => {
    area = key
    render()
    $('#found').scrollIntoView({ block: 'nearest' })
  })
  link.dataset.area = key
  link.append(icon(icons[index] || icons[0]), node('span', title), node('small'))
  $('aside').append(link)
}
$('aside').append(
  node(
    'div',
    '服装店使用预填账号。咖啡分店用 cafe.chen，餐饮商家用 cafe.owner。切换身份请先退出当前账号。',
    'note',
  ),
)
function render() {
  const words = input.value.trim().toLowerCase().split(/\s+/)
  const filtered = groups.map(([title, items]) => [
    title,
    items.filter(([app, path, name, hint, release]) => {
      if (selected && !(selected === 'new' ? isCurrent([app, path]) : app === selected)) return false
      const text = [title, app, apps[app], path, name, hint, release, isCurrent([app, path]) ? 'P0' : '']
        .join(' ')
        .toLowerCase()
      return words.every((word) => text.includes(word))
    }),
  ])
  const total = filtered.reduce((sum, [, items]) => sum + items.length, 0)
  for (const el of document.querySelectorAll('[data-tab]'))
    el.setAttribute('aria-pressed', String(el.dataset.tab === selected))
  for (const [i, el] of [...document.querySelectorAll('[data-area]')].entries()) {
    el.setAttribute('aria-pressed', String(el.dataset.area === area))
    $('small', el).textContent = i ? filtered[i - 1][1].length : total
  }
  const cards = $('#cards')
  cards.replaceChildren()
  let count = 0
  const visible = filtered.filter(([title]) => !area || area === title)
  const flat = visible.flatMap(([, items]) => items)
  const display = area
    ? visible
    : input.value.trim()
      ? [['搜索结果', flat]]
      : selected === 'new'
        ? [['本轮涉及的页面', flat]]
        : visible
  for (const [title, items] of display) {
    if (!items.length || (area && area !== title)) continue
    const heading = node('div', '', 'title')
    const h = node('h2', title)
    h.append(node('small', items.length + ' 项'))
    heading.append(h)
    const grid = node('div', '', 'grid')
    for (const [app, path, name, hint, release] of items) {
      const card = button('', () => openApp(app, path), 'feature')
      card.dataset.scope = app
      card.dataset.path = path
      const label = node('div', '', 'label')
      label.append(node('span', apps[app], app))
      if (isCurrent([app, path])) label.append(node('em', 'P0'))
      else if (release) label.append(node('em', release))
      label.append(icon('M5 19 19 5M6 5h13v13'))
      card.append(label, node('strong', name), node('span', hint, 'hint'))
      grid.append(card)
      count++
    }
    cards.append(heading, grid)
  }
  $('#empty').hidden = count !== 0
  $('#clear').hidden = !selected && !area && !input.value
  $('#found').textContent = count + ' 个功能入口 · 点击进入对应页面'
}
function clearFilters() {
  input.value = ''
  selected = area = ''
  render()
}
$('#badge').textContent = 'WeAct Plus  /  ' + version + '  ·  Mock'
$('#empty button').onclick = $('#clear').onclick = clearFilters
input.oninput = render
$('#practice').onclick = $('#help').onclick = () => guide.showModal()
$('#close').onclick = () => guide.close()
$('#reopen').onclick = () => showStep(position)
$('#prev').onclick = () => showStep(position - 1)
$('#next').onclick = () => showStep(position + 1)
$('#end').onclick = () => {
  journey = undefined
  flow.hidden = true
}
const map = $('#map')
function showLegacy() {
  const query = $('#map-term').value.toLowerCase().trim().split(/\s+/)
  const scope = $('#map-app').value
  const rows = legacy.filter(
    ([id, title, path, action]) =>
      (!scope || (scope === '样例及占位' ? !path : id.startsWith(scope + '.'))) &&
      query.every((k) => [id, title, path, action].join(' ').toLowerCase().includes(k)),
  )
  const target = $('#map-results')
  target.replaceChildren()
  target.scrollTop = 0
  $('#map-count').textContent =
    rows.length + ' 份模板 · ' + rows.filter((r) => r[2]).length + ' 份有对应入口'
  for (const [id, title, path, action] of rows) {
    const line = node('div'),
      label = node('div')
    label.append(node('strong', title), node('small', id + '.html'), node('span', action))
    if (path === '/dishes' || path === '/meal-orders')
      label.append(
        node('small', path === '/dishes' ? '餐饮商家账号 cafe.owner' : '咖啡分店账号 cafe.chen'),
      )
    const go = button('进入', () => {
      map.close()
      openApp(id.split('.')[0].toLowerCase(), path)
    })
    line.append(label, path ? go : node('em', '样例或占位'))
    target.append(line)
  }
}
$('#map-open').onclick = () => {
  showLegacy()
  map.showModal()
  $('#map-term').focus()
}
$('#map-close').onclick = () => map.close()
$('#map-term').oninput = $('#map-app').onchange = showLegacy
$('#pair').onclick = () => {
  openApp(
    'cateindustry',
    document.getElementById('cateindustry') ? undefined : '/?e_id=demo-cafe&sid=cafe-jinhua&tid=7',
  )
  openApp('subbranch', '/meal-orders')
  paired = true
  layout()
}
$('#pair-close').onclick = home
$('#home').onclick = home
for (const tab of appTabs) tab.onclick = () => openApp(tab.dataset.app)
$('#refresh').onclick = () => openApp(active, undefined, true)
$('#resize').onclick = () => {
  narrow = !narrow
  layout()
}
render()
home()

window.addEventListener('message', (e) => {
  if (e.source && e.source === $('#admin')?.contentWindow && e.data?.weactPreview === 'mall')
    openApp('wemall', '/guides')
  if (e.source && e.source === $('#platform')?.contentWindow && e.data?.weactPreview === 'home') home()
})
