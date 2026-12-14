import { fail } from './productRules'

// 仅离线 / MSW 模式接受本地压缩预览，禁止外链、HTML、SVG 及超出缩略图大小的内容。
export function validatePreview(value?: string) {
  if (value === undefined || value === '') return
  if (
    typeof value !== 'string' ||
    value.length > 350000 ||
    !/^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(value)
  )
    fail(400, '请重新选择 JPG、PNG 或 WebP 图片')
}
