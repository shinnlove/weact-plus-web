// 演示的静态资源键与服务端图片路径同形。插画内嵌，断网演示不依赖图片站。
const cache = new Map<string, string>()
function drawing(name: string) {
  const definition = (id: string, colors: string[], vertical = false) =>
    `<linearGradient id="${id}" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${colors.map((c, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="#${c}"/>`).join('')}</linearGradient>`
  const solid = (id: string) => 'url(#' + id + ')'
  const ellipse = (cx: number, cy: number, rx: number, ry: number, fill: string) =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"/>`
  const gradients =
    definition(
      'cup',
      name === 'cappuccino'
        ? ['1d3a35', '3d7266', '44776c', '2b534c', '152f2d']
        : ['c3ab8a', 'fff7df', 'fffcf1', 'dfc9ab', 'ad9069'],
    ) +
    definition('coffee', ['623516', 'ac6330', 'd48d4a', 'af5c24', '743315']) +
    definition('pastry', ['ac4817', 'fbb754', 'c96720', 'f3aa47', '9d3c0f']) +
    definition('baked', ['ffe598', 'd77527', '974110'], true) +
    definition('cake', ['f1be78', 'fff4cf', 'f6d79f', 'dfa65a']) +
    definition('glass', ['bfc5b7', 'f8f5e9', 'baaf94', 'f6faf6', 'b8beb5']) +
    definition(
      'iced',
      name === 'orange'
        ? ['432116', '894114', 'f08719', 'ffe07c']
        : name === 'matcha'
          ? ['315139', '749053', 'b4c58c', 'f8f1d3', 'fff7e0']
          : ['442117', '542615', '894014', 'bf6322'],
      true,
    )
  const shade = ellipse(116, 176, 83, 15, '#67380719') + ellipse(113, 175, 58, 10, '#48201221')
  const saucer =
    ellipse(107, 153, 95, 36, '#b2a688') +
    ellipse(107, 149, 96, 35, solid('cup')) +
    ellipse(107, 148, 80, 28, '#6b4a2c21') +
    ellipse(107, 148, 78, 26, solid('cup')) +
    ellipse(108, 149, 62, 20, '#40200e24')
  const foam =
    name === 'cappuccino'
      ? `<path fill="#fff3cd" d="M99 111C80 98 42 84 63 70Q80 60 99 75Q117 59 135 70C157 84 116 100 99 111Z"/><path d="M70 78Q87 69 99 83Q113 69 129 78" fill="none" stroke="#db9457" stroke-width="4"/>`
      : `<g fill="#fff2d5" transform="rotate(-8 100 85)">${[0, 1, 2, 3].map((i) => `<path d="M${53 + i * 9} ${81 - i * 4} Q${70 + i * 8} ${119 - i * 8} 100 ${110 - i * 9} Q${134 - i * 7} ${114 - i * 8} ${148 - i * 9} ${80 - i * 4} Q112 ${104 - i * 8} 100 ${92 - i * 6} Q90 ${105 - i * 8} ${53 + i * 9} ${81 - i * 4}"/>`).join('')}<path d="M99 82C57 62 89 57 99 67C113 55 142 64 99 82L102 112L97 112Z"/></g>`
  const hot = `${saucer}<path d="M160 91C220 59 218 128 146 135" fill="none" stroke="#957253" stroke-width="17"/><path d="M160 87C219 59 218 125 146 132" fill="none" stroke="${solid('cup')}" stroke-width="15"/><path d="M31 83C32 140 59 164 100 165S167 140 170 83Z" fill="${solid('cup')}"/>${ellipse(100, 82, 70, 38, '#fff9e9')}${ellipse(100, 82, 64, 33, '#92532c')}${ellipse(100, 85, 61, 30, solid('coffee'))}${foam}<path d="M52 37Q41 30 55 21M87 34Q77 27 91 14" fill="none" stroke="#b98b5d" opacity=".44" stroke-width="4" stroke-linecap="round"/>`
  const glass = `${shade}<path d="M49 48L63 171Q112 195 158 171L171 48Z" fill="${solid('glass')}"/><path d="M54 49L67 163Q110 184 154 163L166 49Z" fill="${solid('iced')}"/>${ellipse(110, 49, 61, 19, '#eee4d0')}${ellipse(110, 50, 56, 16, name === 'matcha' ? '#536538' : '#753419')}<g fill="#fff1ca" opacity=".42" stroke="#fff9ea" stroke-width="2">${[
    [70, 42, -8],
    [105, 34, 9],
    [129, 48, -12],
    [94, 52, 7],
    [75, 73, 12],
    [123, 77, -16],
  ]
    .map(
      ([x, y, r]) =>
        `<rect x="${x}" y="${y}" width="25" height="18" rx="5" transform="rotate(${r} ${x} ${y})"/>`,
    )
    .join(
      '',
    )}</g><path d="M64 66L73 151 M155 64L151 96" opacity=".51" stroke="#fff" stroke-width="5" fill="none"/><path d="M100 118l14-16 17 21-25-11-17 12 11-14" stroke="#fffaed" stroke-width="3" fill="none"/>${name === 'orange' ? `<g transform="rotate(25 162 49)">${ellipse(162, 49, 28, 28, '#d96a0c')}${ellipse(162, 49, 25, 25, '#fff0a8')}${ellipse(162, 49, 22, 22, '#fa9a17')}<path d="M162 27V71M140 49H184M146 33L178 65M146 65L178 33" stroke="#ffe893" stroke-width="2"/></g>` : ''}`
  const pastry = `${saucer}<g transform="rotate(-14 110 107)"><path d="M20 147C14 22 190 14 199 143Q193 169 157 141Q110 100 65 144Q12 179 20 147" fill="${solid('baked')}"/>${[0, 1, 2, 3, 4].map((i) => `<g transform="rotate(${(i - 2) * 28} 110 153)"><path d="M80 77Q80 53 110 55Q144 52 139 79L120 125Q108 134 98 123Z" fill="${solid('pastry')}" stroke="#974311" stroke-width="2"/><path d="M86 69Q110 49 135 70 M88 85Q109 68 131 87 M96 110Q109 98 123 109" stroke="#ffdc83" stroke-width="3" fill="none"/></g>`).join('')}</g>`
  const cake = `${saucer}<path d="M39 101L179 74V134Q171 150 151 157L38 139Z" fill="${solid('cake')}"/><path d="M39 95L145 54Q181 63 182 87L177 135L149 156L151 107L39 106Z" fill="#913a10"/><path d="M39 95L143 51Q180 58 182 83L149 110L39 103Z" fill="${solid('baked')}"/><path d="M40 135L150 151L177 131V138L150 158L40 141Z" fill="#b46225"/><g fill="#dabc86"><circle cx="112" cy="134" r="3"/><circle cx="127" cy="121" r="2"/><circle cx="80" cy="120" r="2"/></g><path d="M126 74Q100 50 119 39Q141 48 126 74Q131 47 153 51Q149 70 126 74" fill="#56824a"/>`
  const body =
    name === 'cake'
      ? cake
      : name === 'croissant'
        ? pastry
        : ['latte', 'cappuccino'].includes(name)
          ? hot
          : glass
  return (
    'data:image/svg+xml;charset=UTF-8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 210"><defs>${gradients}</defs>${body}</svg>`,
    )
  )
}
export function artwork(path?: string | null) {
  if (!path) return ''
  if (__WEACT_BACKEND__ === 'api') {
    if (/^\/media\/merchant\/[a-f0-9]{32}(?:\?thumb=true)?$/.test(path)) return path
    return /^\/(?:[\w-]+\/)*[\w-]+\.(?:jpg|jpeg|png|gif|webp)$/i.test(path) ? path : ''
  }
  const name = /^\/cafe\/(latte|americano|cappuccino|matcha|orange|cake|croissant)\.webp$/.exec(
    path,
  )?.[1]
  if (!name) return ''
  if (!cache.has(name)) cache.set(name, drawing(name))
  return cache.get(name)!
}
