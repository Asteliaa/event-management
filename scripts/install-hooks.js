let hooks
try {
  hooks = require('simple-git-hooks')
} catch {
  process.exit(0)
}
hooks.setHooksFromConfig(process.cwd()).catch(() => {})
