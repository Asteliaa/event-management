// Pre-commit: проверяются только изменённые файлы. Сервер и клиент линтятся своими конфигами
import path from 'node:path'

const clientDir = path.resolve('client')
const q = (files) => files.map((f) => `"${f}"`).join(' ')

export default {
  '*.{js,mjs}': (files) => {
    const own = files.filter((f) => !f.startsWith(clientDir + path.sep))
    return own.length ? [`eslint --max-warnings 0 --fix ${q(own)}`] : []
  },
  'client/**/*.{js,jsx}': (files) => [`eslint --config client/eslint.config.js --max-warnings 0 --fix ${q(files)}`]
}
