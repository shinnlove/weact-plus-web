/** 对齐 ProductResourceService.qrArchive 的单文件 ZIP。PNG 已压缩，使用 ZIP 原样存储。 */
export function productArchive(id: string, png: string): Blob {
  const image = Uint8Array.from(atob(png.split(',')[1]), (v) => v.charCodeAt(0))
  const name = new TextEncoder().encode(
    'productqrcode/product_logoqrcode_' + id.replace(/[^a-zA-Z0-9_-]/g, '_') + '.png',
  )
  const central = 30 + name.length + image.length
  const end = central + 46 + name.length
  const bytes = new Uint8Array(end + 22)
  const header = new DataView(bytes.buffer)
  const u16 = (i: number, v: number) => header.setUint16(i, v, true)
  const u32 = (i: number, v: number) => header.setUint32(i, v, true)
  let crc = 0xffffffff
  for (const byte of image) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  u32(0, 0x04034b50)
  u16(4, 20)
  u16(12, 33)
  u32(14, ~crc)
  u32(18, image.length)
  u32(22, image.length)
  u16(26, name.length)
  bytes.set(name, 30)
  bytes.set(image, 30 + name.length)
  u32(central, 0x02014b50)
  u16(central + 4, 20)
  bytes.set(bytes.subarray(4, 30), central + 6)
  bytes.set(name, central + 46)
  u32(end, 0x06054b50)
  u16(end + 8, 1)
  u16(end + 10, 1)
  u32(end + 12, end - central)
  u32(end + 16, central)
  return new Blob([bytes], { type: 'application/zip' })
}
