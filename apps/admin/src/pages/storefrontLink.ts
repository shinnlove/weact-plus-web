/** 名片只携带业务编号，门店和在职导购由目标站点复核。 */
export function storefrontLink(origin: string, eid: string, sid: string, gid?: string) {
  if (!eid || !sid || ['online', 'cloud', '-1'].includes(sid)) throw Error('请选择实体门店')
  const url = new URL('/shop/', origin)
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw Error('请核对商城地址')
  url.search = new URLSearchParams({ eid, sid, ...(gid ? { gid } : {}) }).toString()
  url.hash = gid ? '/guides' : '/stores/' + encodeURIComponent(sid)
  return url.href
}
