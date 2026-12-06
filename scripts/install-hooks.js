// Устанавливает pre-commit хук (simple-git-hooks), если это рабочая копия с dev-зависимостями.
// В Docker (npm ci --omit=dev) и вне git ничего не делает и не падает
let hooks
try {
  hooks = require('simple-git-hooks')
} catch {
  process.exit(0)
}
hooks.setHooksFromConfig(process.cwd()).catch(() => {})
