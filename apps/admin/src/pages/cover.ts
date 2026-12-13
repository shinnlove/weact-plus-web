/** Keep the original file on the user's device. Only a small preview enters mock storage. */
export async function previewCover(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8.5 * 1024 * 1024) {
    throw new Error('请选择 8.5 MB 以内的 JPG、PNG 或 WebP 图片')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const maxBytes = 256 * 1024
    const longest = Math.max(image.naturalWidth, image.naturalHeight)
    let thumbnail: Blob = file
    if (file.size > maxBytes || longest > 1600) {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('当前环境不支持生成封面预览')
      // Downscale large images, retaining transparency where the browser supports WebP.
      for (const limit of [1600, 1200, 960, 720, 480, 240]) {
        const scale = Math.min(1, limit / longest)
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
        thumbnail = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (value) => (value ? resolve(value) : reject(new Error('无法压缩图片'))),
            file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp',
            0.85,
          ),
        )
        if (thumbnail.size <= maxBytes) break
      }
      if (thumbnail.size > maxBytes) throw new Error('图片仍然过大，请更换封面')
    }
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('读取图片失败'))
      reader.readAsDataURL(thumbnail)
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}
