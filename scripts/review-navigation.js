// 仅用于 build:demo 的联动外壳。应用仍由各自路由和会话决定允许显示的页面。
const $ = (selector, root = document) => root.querySelector(selector)
const pages = JSON.parse($('#pages').textContent)
const { version, apps, groups, journeys } = JSON.parse($('#features').textContent)
const main = $('main')
const guide = $('dialog')
const directory = $('#directory')
const flow = $('#flow')
const appTabs = [...document.querySelectorAll('[data-app]')]
let active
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
  main.classList.toggle('phone', mobile && narrow)
  $('#refresh').hidden = !active
  $('#home').setAttribute('aria-pressed', String(!active))
  for (const tab of appTabs) tab.setAttribute('aria-pressed', String(tab.dataset.app === active))
  directory.hidden = !!active
  main.hidden = !active
  for (const frame of main.children) frame.hidden = frame.id !== active
}
// 从目录选择功能时按入口重新加载，以读取另一端刚写入的状态。普通切换保留现场。
function openApp(app, path, refresh = false) {
  if (!Object.hasOwn(apps, app)) return
  if (path) sessionStorage.setItem('weact:review:route:' + app, path)
  active = app
  layout()
  const current = document.getElementById(app)
  if (current && !refresh && !path) return
  current?.remove()
  const frame = document.createElement('iframe')
  frame.title = apps[app]
  frame.id = app
  frame.srcdoc = pages[app]
  main.appendChild(frame)
}
function home() {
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
const tabs = [['', '全部应用'], ['new', '本批新增'], ...Object.entries(apps)]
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
  link.append(icon(icons[index]), node('span', title), node('small'))
  $('aside').append(link)
}
$('aside').append(
  node(
    'div',
    '服装店使用预填账号。咖啡店请用 cafe.chen 登录分店后台。切换门店身份时请先退出当前账号。',
    'note',
  ),
)
function render() {
  const words = input.value.trim().toLowerCase().split(/\s+/)
  const filtered = groups.map(([title, items]) => [
    title,
    items.filter(([app, path, name, hint, release]) => {
      if (selected && !(selected === 'new' ? release : app === selected)) return false
      const text = [title, app, apps[app], path, name, hint, release].join(' ').toLowerCase()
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
  // 首页优先展示本批新增入口。检索结果连续排列，避免稀疏分组。
  const flat = visible.flatMap(([, items]) => items)
  const fresh = flat.filter((row) => row[4]).sort((a, b) => b[4].localeCompare(a[4]))
  const display = area
    ? visible
    : input.value.trim()
      ? [['搜索结果', flat]]
      : selected === 'new'
        ? [['本批新增', fresh]]
        : selected
          ? visible
          : [
              ['本批新增', fresh],
              ...visible.map(([title, items]) => [title, items.filter((row) => !row[4])]),
            ]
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
      if (release) label.append(node('em', release))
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
$('#prev').onclick = () => showStep(position - 1)
$('#next').onclick = () => showStep(position + 1)
$('#end').onclick = () => {
  journey = undefined
  flow.hidden = true
}
$('#home').onclick = home
for (const tab of appTabs) tab.onclick = () => openApp(tab.dataset.app)
$('#refresh').onclick = () => openApp(active, undefined, true)
$('#resize').onclick = () => {
  narrow = !narrow
  layout()
}
render()
home()
