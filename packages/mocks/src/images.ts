/** Local catalog illustrations keep the demo usable without a CDN. */
export function productImage(index = 0) {
  const [bg, fabric, stitch] = [
    ['#f2ede5', '#b1906e', '#78593f'],
    ['#e6ecf4', '#415578', '#283c5a'],
    ['#f7efe7', '#d9bb98', '#af9272'],
    ['#e4eee9', '#638372', '#395749'],
    ['#f9eeec', '#b57569', '#8e463a'],
    ['#efefed', '#545864', '#363944'],
  ][index % 6]
  const garment =
    index % 3 === 1
      ? '<path d="M29 11h42l10 77-25 2-6-53-6 53-25-2Z"/><path d="M29 19h42M50 19v13M33 23l-5 8m39-8 5 8M36 35l-5 51m33-51 5 51" fill="none"/>'
      : '<path d="m39 12-20 9-14 47 12 6 10-29-2 43h50l-2-43 10 29 12-6-14-47-20-9Z"/><path d="m39 12 11 15 11-15" fill="' +
        stitch +
        '"/>' +
        (index % 3 === 0
          ? '<path d="M39 12 30 26h7l-5 6 18 20 18-20-5-6h7l-9-14-11 36Z" fill="' +
            stitch +
            '"/><path d="M50 50v38m-20-21 13-3m14 0 13 3" fill="none"/>'
          : '<path d="M27 81h46M35 34v41m7-41v41m8-41v41m8-41v41m7-41v41" fill="none"/>')
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="12" fill="' +
    bg +
    '"/><g stroke-linejoin="round" stroke="' +
    stitch +
    '" stroke-width="1" fill="' +
    fabric +
    '">' +
    garment +
    '</g></svg>'
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg)
}

// Vite 仅在浏览器演示中打包本地摄影素材。纯 Node 单测保持原来的无资源依赖。
const files =
  typeof window === 'undefined'
    ? {}
    : import.meta.glob<string>('./photos/*.webp', { import: 'default', eager: true, query: '?inline' })
const photos = new Map(
  Object.entries(files).map(([path, src]) => [path.slice('./photos/'.length, -5), src]),
)
const references = new Map([...photos].map(([id, src]) => [src, id]))
export const demoPhoto = (code: string) => photos.get(code)

// 同一张照片会出现在封面、图集和多条历史订单里。只压缩内置图的副本，上传图按原值保存。
export function photoReference(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith('data:image/webp;')) return value
  const id = references.get(value)
  return id ? { demoPhoto: id } : value
}
export function resolvePhoto(_key: string, value: unknown) {
  if (value && typeof value === 'object' && 'demoPhoto' in value && typeof value.demoPhoto === 'string')
    return demoPhoto(value.demoPhoto) ?? productImage()
  return value
}
