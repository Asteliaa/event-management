const FORMULA_START = /^[=+\-@\t\r\n]/

const cell = (v) => {
  let s = v === null || v === undefined ? '' : String(v)
  if (FORMULA_START.test(s)) s = `'${s}`
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const toCsv = (columns, rows) =>
  '\uFEFF' + [columns.map((c) => cell(c.title)).join(';'),
    ...rows.map((r) => columns.map((c) => cell(c.value(r))).join(';'))].join('\r\n')

module.exports = { toCsv, cell }
