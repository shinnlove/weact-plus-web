import QRCode from 'qrcode'

export function qrData(text: string): Promise<string> {
  if (!text.trim()) throw new Error('请先填写二维码内容')
  return QRCode.toDataURL(text, { width: 320, margin: 3, errorCorrectionLevel: 'M' })
}
