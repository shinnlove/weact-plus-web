export function encodeCsv(rows: (string | number)[][]) {
  function cell(value: string | number) {
    const text = String(value)
    // Quoting alone does not prevent spreadsheet formula evaluation.
    const unsafe = /^[\s\u200b]*[=+@-]|^[\t\r\n]/u.test(text.normalize('NFKC'))
    return '"' + (unsafe ? "'" : '') + text.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n')
}

export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([encodeCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
