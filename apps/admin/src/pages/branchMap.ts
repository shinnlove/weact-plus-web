/** WGS84 经纬度与 256 像素 XYZ 瓦片的换算。 */
export function tileAt(longitude: number, latitude: number, zoom: number) {
  const world = 256 * 2 ** zoom
  const rad = (Math.max(-85.05112878, Math.min(85.05112878, latitude)) * Math.PI) / 180
  return {
    x: (longitude / 360 + 0.5) * world,
    y: ((1 - Math.asinh(Math.tan(rad)) / Math.PI) * world) / 2,
  }
}
export function pointAt(x: number, y: number, zoom: number) {
  const world = 256 * 2 ** zoom
  return {
    longitude: (((((x / world) * 360) % 360) + 360) % 360) - 180,
    latitude:
      (Math.atan(Math.sinh((1 - 2 * Math.max(0, Math.min(1, y / world))) * Math.PI)) * 180) / Math.PI,
  }
}
