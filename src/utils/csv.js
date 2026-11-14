// Простейший CSV (разделитель «;», понятный Excel в русской локали) с BOM для UTF-8.
// Защита от формул (CSV injection): значение, которое начинается с =, +, -, @, табуляции или перевода строки,
// Excel и другие табличные программы могут выполнить как формулу – перед ним ставится апостроф.
// Применяется ко всем ячейкам, включая заголовки (формулировки вопросов задает организатор)
const FORMULA_START = /^[=+\-@\t\r\n]/;

const cell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (FORMULA_START.test(s)) s = `'${s}`;
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const toCsv = (columns, rows) =>
    '\uFEFF' + [columns.map((c) => cell(c.title)).join(';'),
        ...rows.map((r) => columns.map((c) => cell(c.value(r))).join(';'))].join('\r\n');

module.exports = { toCsv, cell };
