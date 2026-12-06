// Заголовки безопасности SPA (client/nginx/default.conf.template) и отсутствие inline-скриптов в index.html
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', 'client')
const template = fs.readFileSync(path.join(root, 'nginx', 'default.conf.template'), 'utf8')
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')

const variable = (name) => {
  const m = template.match(new RegExp(`set \\$${name} "([^"]*)";`))
  return m && m[1]
}
const block = (start) => {
  const i = template.indexOf(start)
  return template.slice(i, template.indexOf('\n    }', i))
}

describe('Заголовки безопасности SPA', () => {
  const csp = variable('csp')
  const directive = (name) => (csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) || '')

  it('CSP: строгие значения по умолчанию, Plausible, запрет встраивания', () => {
    expect(csp).toBeTruthy()
    expect(directive('default-src')).toBe("default-src 'self'")
    expect(directive('script-src')).toBe("script-src 'self' https://plausible.io")
    expect(directive('connect-src')).toBe("connect-src 'self' wss: https://plausible.io")
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'")
    expect(directive('base-uri')).toBe("base-uri 'self'")
    expect(directive('form-action')).toBe("form-action 'self'")
    expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/)
  })

  it('SPA и статика отдают все заголовки, камера разрешена только своему origin', () => {
    expect(variable('permissions')).toContain('camera=(self)')
    for (const loc of ['location /assets/', 'location / {']) {
      const b = block(loc)
      expect(b).toMatch(/add_header Content-Security-Policy \$csp always;/)
      expect(b).toMatch(/add_header X-Content-Type-Options "nosniff" always;/)
      expect(b).toMatch(/add_header Referrer-Policy "strict-origin-when-cross-origin" always;/)
      expect(b).toMatch(/add_header Permissions-Policy \$permissions always;/)
    }
  })

  it('проксируемые ответы backend (API, Swagger) своих CSP от SPA не получают', () => {
    expect(block('location /api/')).not.toContain('Content-Security-Policy')
    expect(block('location /socket.io/')).not.toContain('Content-Security-Policy')
  })

  it('index.html без встроенных скриптов', () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
    expect(scripts.length).toBeGreaterThan(0)
    for (const [, attrs, body] of scripts) {
      expect(attrs).toMatch(/\bsrc=/)
      expect(body.trim()).toBe('')
    }
    expect(html).not.toMatch(/\son[a-z]+=/i)
  })
})
