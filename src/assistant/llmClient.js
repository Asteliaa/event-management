// Клиент языковой модели, не зависящий от провайдера: только OpenAI-совместимый POST {AI_BASE_URL}/chat/completions
// с заголовком Authorization: Bearer и полем model. Без стриминга, tools и других возможностей конкретного провайдера.
// Ключ не попадает ни в сообщения ошибок, ни в журналы: наружу выходит только короткая причина (LlmError.reason).
const config = require('../config')

class LlmError extends Error {
  constructor (reason) {
    super(`LLM: ${reason}`)
    this.name = 'LlmError'
    this.reason = reason
  }
}

const isConfigured = () => Boolean(config.ai.apiKey && config.ai.model)

// Один запрос с таймаутом. Возвращает { status, json } или бросает LlmError (таймаут, сеть)
const request = async (body) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.ai.timeoutMs)
  try {
    const res = await fetch(`${config.ai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.ai.apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal
    })
    let json = null
    try {
      json = await res.json()
    } catch {
      json = null
    }
    return { status: res.status, json }
  } catch (err) {
    throw new LlmError(controller.signal.aborted || err?.name === 'AbortError' ? 'timeout' : 'network')
  } finally {
    clearTimeout(timer)
  }
}

// Текст ответа модели. При AI_JSON_MODE=true передается response_format; если провайдер отвечает 400,
// запрос один раз повторяется без него. Других повторов нет
const complete = async ({ system, user, temperature, maxTokens }) => {
  if (!isConfigured()) throw new LlmError('no_key')
  const body = {
    model: config.ai.model,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    temperature,
    max_tokens: maxTokens,
    stream: false
  }
  let res
  if (config.ai.jsonMode) {
    res = await request({ ...body, response_format: { type: 'json_object' } })
    if (res.status === 400) res = await request(body)
  } else {
    res = await request(body)
  }
  if (res.status === 429) throw new LlmError('http_429')
  if (res.status >= 500) throw new LlmError('http_5xx')
  if (res.status < 200 || res.status >= 300) throw new LlmError(`http_${res.status}`)
  const content = res.json?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) throw new LlmError('empty')
  return content
}

// Первый JSON-объект из текста ответа (модель может обернуть его в пояснения или ```json). Не найден → null
const extractJson = (text) => {
  const src = String(text).replace(/<think>[\s\S]*?<\/think>/gi, '')
  for (let start = src.indexOf('{'); start !== -1; start = src.indexOf('{', start + 1)) {
    let depth = 0
    let inString = false
    let escaped = false
    for (let i = start; i < src.length; i += 1) {
      const ch = src[i]
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
      } else if (ch === '"') inString = true
      else if (ch === '{') depth += 1
      else if (ch === '}') {
        depth -= 1
        if (depth === 0) {
          try {
            return JSON.parse(src.slice(start, i + 1))
          } catch {
            break
          }
        }
      }
    }
  }
  return null
}

module.exports = { complete, extractJson, isConfigured, LlmError }
