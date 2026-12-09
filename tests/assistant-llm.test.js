// Клиент модели: независимость от провайдера. Провайдер имитируется локальным HTTP-сервером
process.env.AI_API_KEY = 'test-key-1234567890'
process.env.AI_MODEL = 'model-a'
const http = require('node:http')
const config = require('../src/config')
const llm = require('../src/assistant/llmClient')

const startProvider = (handler) => new Promise((resolve) => {
  const requests = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null
      requests.push({ url: req.url, method: req.method, headers: req.headers, body })
      handler({ req, res, body, count: requests.length })
    })
  })
  server.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}/v1`,
    requests,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve) })
  }))
})

const answer = (res, content, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(status === 200 ? { choices: [{ message: { content } }] } : { error: { message: 'x' } }))
}

const call = () => llm.complete({ system: 'S', user: 'U', temperature: 0, maxTokens: 300 })

describe('Клиент модели', () => {
  let provider
  const env = { ...process.env }

  beforeEach(() => {
    process.env.AI_JSON_MODE = 'true'
    process.env.AI_MODEL = 'model-a'
    process.env.AI_API_KEY = 'test-key-1234567890'
  })
  afterEach(async () => {
    if (provider) await provider.close()
    provider = null
    config.ai.timeoutMs = 4000
    process.env.AI_BASE_URL = env.AI_BASE_URL
    if (env.AI_BASE_URL === undefined) delete process.env.AI_BASE_URL
  })

  it('по умолчанию провайдер – Groq, JSON-режим включен', () => {
    delete process.env.AI_BASE_URL
    expect(config.ai.baseUrl).toBe('https://api.groq.com/openai/v1')
    expect(config.ai.jsonMode).toBe(true)
  })

  it('шлет OpenAI-совместимый запрос: путь, Bearer, model, response_format, без stream и tools', async () => {
    provider = await startProvider(({ res }) => answer(res, '{"action":"offtopic"}'))
    process.env.AI_BASE_URL = provider.url
    const text = await call()
    expect(text).toBe('{"action":"offtopic"}')
    const [r] = provider.requests
    expect(r.method).toBe('POST')
    expect(r.url).toBe('/v1/chat/completions')
    expect(r.headers.authorization).toBe('Bearer test-key-1234567890')
    expect(r.body).toEqual({
      model: 'model-a',
      messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }],
      temperature: 0,
      max_tokens: 300,
      stream: false,
      response_format: { type: 'json_object' }
    })
    expect(r.body.tools).toBeUndefined()
  })

  it('AI_JSON_MODE=false: response_format не передается', async () => {
    provider = await startProvider(({ res }) => answer(res, '{}'))
    process.env.AI_BASE_URL = provider.url
    process.env.AI_JSON_MODE = 'false'
    await call()
    expect(provider.requests[0].body.response_format).toBeUndefined()
  })

  it('смена AI_BASE_URL и AI_MODEL переменными без изменения кода', async () => {
    const one = await startProvider(({ res }) => answer(res, '{"from":"one"}'))
    const two = await startProvider(({ res }) => answer(res, '{"from":"two"}'))
    try {
      process.env.AI_BASE_URL = one.url
      expect(await call()).toContain('one')
      process.env.AI_BASE_URL = `${two.url}/`
      process.env.AI_MODEL = 'model-b'
      expect(await call()).toContain('two')
      expect(two.requests[0].body.model).toBe('model-b')
      expect(two.requests[0].url).toBe('/v1/chat/completions')
    } finally {
      await one.close()
      await two.close()
    }
  })

  it('провайдер игнорирует response_format и возвращает JSON внутри текста', async () => {
    provider = await startProvider(({ res }) => answer(res, 'Конечно! Вот ответ:\n```json\n{"action":"search","filters":{"q":"react"}}\n```\nУдачи'))
    process.env.AI_BASE_URL = provider.url
    const json = llm.extractJson(await call())
    expect(json).toEqual({ action: 'search', filters: { q: 'react' } })
  })

  it('400 на response_format: один повтор без него', async () => {
    provider = await startProvider(({ res, body }) => (body.response_format ? answer(res, '', 400) : answer(res, '{"ok":1}')))
    process.env.AI_BASE_URL = provider.url
    expect(await call()).toBe('{"ok":1}')
    expect(provider.requests).toHaveLength(2)
    expect(provider.requests[0].body.response_format).toBeDefined()
    expect(provider.requests[1].body.response_format).toBeUndefined()
  })

  it('повторный 400 – ошибка, других повторов нет', async () => {
    provider = await startProvider(({ res }) => answer(res, '', 400))
    process.env.AI_BASE_URL = provider.url
    await expect(call()).rejects.toMatchObject({ reason: 'http_400' })
    expect(provider.requests).toHaveLength(2)
  })

  it.each([[429, 'http_429'], [500, 'http_5xx'], [503, 'http_5xx'], [401, 'http_401']])('статус %i → причина %s, без повторов', async (status, reason) => {
    provider = await startProvider(({ res }) => answer(res, '', status))
    process.env.AI_BASE_URL = provider.url
    await expect(call()).rejects.toMatchObject({ name: 'LlmError', reason })
    expect(provider.requests).toHaveLength(1)
  })

  it('таймаут через AbortController', async () => {
    provider = await startProvider(() => { /* ответа нет */ })
    process.env.AI_BASE_URL = provider.url
    config.ai.timeoutMs = 80
    await expect(call()).rejects.toMatchObject({ reason: 'timeout' })
  })

  it('пустой ответ и ответ без choices – ошибка', async () => {
    provider = await startProvider(({ res }) => answer(res, '   '))
    process.env.AI_BASE_URL = provider.url
    await expect(call()).rejects.toMatchObject({ reason: 'empty' })
  })

  it('нет ключа: запрос не отправляется', async () => {
    provider = await startProvider(({ res }) => answer(res, '{}'))
    process.env.AI_BASE_URL = provider.url
    process.env.AI_API_KEY = ''
    expect(llm.isConfigured()).toBe(false)
    await expect(call()).rejects.toMatchObject({ reason: 'no_key' })
    expect(provider.requests).toHaveLength(0)
  })

  it('ключ не попадает в сообщение ошибки', async () => {
    provider = await startProvider(({ res }) => answer(res, '', 401))
    process.env.AI_BASE_URL = provider.url
    const err = await call().catch((e) => e)
    expect(JSON.stringify([err.message, err.reason, err.stack])).not.toContain('test-key-1234567890')
  })
})

describe('Вырезание JSON из ответа', () => {
  it('берет первый объект, учитывает скобки внутри строк и вложенность', () => {
    expect(llm.extractJson('до {"a":{"b":"}"},"c":[1]} после {"x":1}')).toEqual({ a: { b: '}' }, c: [1] })
  })

  it('пропускает блок рассуждений <think>', () => {
    expect(llm.extractJson('<think>{"a":1}</think>{"b":2}')).toEqual({ b: 2 })
  })

  it.each(['', 'без json', '{"a":', '{не json}'])('«%s» → null', (text) => {
    expect(llm.extractJson(text)).toBeNull()
  })
})
