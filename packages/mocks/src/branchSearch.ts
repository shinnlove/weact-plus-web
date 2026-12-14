// SubbranchDaoMapper 的 visual_number、coupon_name LIKE '%...%'。保留 % 和 _，不把输入当作正则表达式。
export function matchesBranchSearch(value: string, search: string) {
  const text = value.toLowerCase()
  if (!/[%_\\]/.test(search)) return text.includes(search.toLowerCase())
  const pattern = '%' + search.toLowerCase() + '%'
  const matches = Array<boolean>(text.length + 1).fill(false)
  matches[0] = true
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '%') {
      for (let j = 1; j <= text.length; j++) matches[j] ||= matches[j - 1]
    } else {
      const wildcard = pattern[i] === '_'
      if (pattern[i] === '\\') i++
      for (let j = text.length; j > 0; j--)
        matches[j] = matches[j - 1] && (wildcard || text[j - 1] === pattern[i])
      matches[0] = false
    }
  }
  return matches[text.length]
}
