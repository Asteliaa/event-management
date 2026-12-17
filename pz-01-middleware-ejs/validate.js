const limits = require('./limits.json')

// Проверка формы: пробельные значения считаются пустыми, длины и числа ограничены
function validateEvent (body) {
  const text = (v) => (typeof v === 'string' ? v.trim() : '')
  const values = {
    title: text(body.title),
    type: text(body.type),
    city: text(body.city),
    description: text(body.description),
    capacity: text(body.capacity),
    price: text(body.price)
  }
  const errors = {}
  for (const key of ['title', 'city', 'description']) {
    const { min, max } = limits[key]
    if (values[key].length < min) errors[key] = 'Поле не может быть пустым'
    else if (values[key].length > max) errors[key] = `Не более ${max} знаков`
  }
  if (!limits.types.includes(values.type)) errors.type = 'Выберите тип из списка'
  for (const key of ['capacity', 'price']) {
    const { min, max } = limits[key]
    const n = Number(values[key])
    if (values[key] === '' || !Number.isInteger(n)) errors[key] = 'Нужно целое число'
    else if (n < min || n > max) errors[key] = `Число от ${min} до ${max}`
  }
  return { values, errors, ok: Object.keys(errors).length === 0 }
}

module.exports = { validateEvent }
