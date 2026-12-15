const { Server } = require('socket.io')
const { createAdapter } = require('@socket.io/redis-adapter')
const redis = require('../db/redis')
const chat = require('../services/chat.service')
const ChatMessage = require('../models/ChatMessage')
const mongo = require('../db/mongo')
const config = require('../config')
const socketAuth = require('./auth')
const { isValidId } = require('../utils/id')
const notify = require('./notify')
const qrLogin = require('../services/qr-login.service')
const logger = require('../logger')

const { rooms } = notify

const RATE_LIMIT = { count: 5, windowMs: 5000 }

const log = (message) => logger.info(message)

const reply = (ack, data) => {
  if (typeof ack === 'function') ack(data)
}

const publicUser = ({ id, name }) => ({ id, name })

function uniqueUsers (sockets, exceptSocketId) {
  const users = new Map()
  for (const s of sockets) {
    if (s.id !== exceptSocketId && s.data.user) users.set(s.data.user.id, publicUser(s.data.user))
  }
  return [...users.values()]
}

async function fetchSockets (io, room) {
  const local = () => (room ? io.local.in(room) : io.local).fetchSockets()
  if (io.cluster && !io.cluster.isReady()) return local()
  try {
    return await (room ? io.in(room) : io).fetchSockets()
  } catch {
    return local()
  }
}

async function roomMembers (io, room, exceptSocketId) {
  return uniqueUsers(await fetchSockets(io, room), exceptSocketId)
}

async function broadcastOnline (io) {
  io.emit('users:online', uniqueUsers(await fetchSockets(io)))
}

function isRateLimited (socket) {
  const now = Date.now()
  const recent = (socket.data.sent || []).filter((t) => now - t < RATE_LIMIT.windowMs)
  const limited = recent.length >= RATE_LIMIT.count
  if (!limited) recent.push(now)
  socket.data.sent = recent
  return limited
}

async function leaveEventRoom (io, socket, eventId) {
  const room = rooms.event(eventId)
  if (!socket.rooms.has(room)) return
  socket.leave(room)
  io.to(room).emit('room:left', {
    eventId,
    user: publicUser(socket.data.user),
    members: await roomMembers(io, room)
  })
}

function onConnection (io, socket) {
  const { user } = socket.data
  const shown = publicUser(user)
  const personal = rooms.user(user.id)
  log(`Socket подключен: ${socket.id} (пользователь ${user.id})`)
  socket.emit('server:instance', { instance: config.instanceId });

  (async () => {
    const firstTab = (await fetchSockets(io, personal)).length === 0
    socket.join(personal)
    if (user.role === 'admin') socket.join(rooms.admins)
    if (firstTab) socket.broadcast.emit('user:connected', shown)
    await broadcastOnline(io)
  })().catch((err) => logger.error('Сокет: сбой при подключении', { error: err.message }))

  socket.on('event:join', async ({ eventId } = {}, ack) => {
    try {
      if (!isValidId(eventId)) {
        return reply(ack, { ok: false, error: 'Некорректный id мероприятия' })
      }
      const access = await chat.chatAccess(user, eventId)
      if (!access.allowed) {
        return reply(ack, { ok: false, error: access.error })
      }
      const { event } = access

      const room = rooms.event(eventId)
      const alreadyPresent = (await roomMembers(io, room)).some((m) => m.id === user.id)
      socket.join(room)
      const loadHistory = chat.history(event).catch((err) => {
        if (err instanceof chat.ChatUnavailableError) return null
        throw err
      })
      const [history, members] = await Promise.all([loadHistory, roomMembers(io, room)])
      if (!alreadyPresent) socket.to(room).emit('room:joined', { eventId, user: shown, members })
      reply(ack, {
        ok: true,
        event: { id: String(event.id), title: event.title },
        readOnly: !access.canWrite,
        history: history || [],
        ...(history === null && { unavailable: true }),
        members
      })
    } catch {
      reply(ack, { ok: false, error: 'Ошибка сервера' })
    }
  })

  socket.on('event:leave', async ({ eventId } = {}, ack) => {
    try {
      await leaveEventRoom(io, socket, eventId)
      reply(ack, { ok: true })
    } catch (err) {
      logger.error('Сокет: сбой в обработчике event:leave', { error: err.message })
      reply(ack, { ok: false, error: 'Ошибка сервера' })
    }
  })

  socket.on('chat:message', async ({ eventId, text, clientMsgId } = {}, ack) => {
    const room = rooms.event(eventId)
    const clean = typeof text === 'string' ? text.trim() : ''

    if (!socket.rooms.has(room)) {
      return reply(ack, { ok: false, error: 'Сначала откройте чат мероприятия' })
    }
    if (!clean) {
      return reply(ack, { ok: false, error: 'Пустое сообщение' })
    }
    if (clean.length > ChatMessage.MAX_LENGTH) {
      return reply(ack, { ok: false, error: `Сообщение длиннее ${ChatMessage.MAX_LENGTH} символов` })
    }
    if (isRateLimited(socket)) {
      return reply(ack, { ok: false, error: 'Слишком много сообщений, подождите несколько секунд' })
    }

    try {
      const access = await chat.chatAccess(user, eventId)
      if (!access.allowed) {
        await leaveEventRoom(io, socket, String(eventId))
        return reply(ack, { ok: false, error: access.error, revoked: true })
      }
      if (!access.canWrite) {
        return reply(ack, { ok: false, error: 'Чат доступен только для чтения', readOnly: true })
      }
      const result = await chat.send(user, access.event, { text: clean, clientMsgId })
      if (result.revoked) await leaveEventRoom(io, socket, String(eventId))
      if (result.ok && !result.duplicate) socket.to(room).emit('chat:message', result.message)
      reply(ack, result)
    } catch {
      reply(ack, { ok: false, error: 'Не удалось сохранить сообщение' })
    }
  })

  socket.on('chat:typing', ({ eventId, isTyping } = {}) => {
    const room = rooms.event(eventId)
    if (!socket.rooms.has(room)) return
    socket.to(room).volatile.emit('chat:typing', { eventId, user: shown, isTyping: Boolean(isTyping) })
  })

  socket.on('disconnecting', async () => {
    const eventRooms = [...socket.rooms].filter((room) => room.startsWith('event:'))
    for (const room of eventRooms) {
      try {
        io.to(room).emit('room:left', {
          eventId: room.slice('event:'.length),
          user: shown,
          members: await roomMembers(io, room, socket.id)
        })
      } catch (err) {
        logger.error('Сокет: сбой в обработчике disconnecting', { error: err.message, room })
      }
    }
  })

  socket.on('disconnect', async (reason) => {
    log(`Socket отключен: ${socket.id} (пользователь ${user.id}), причина: ${reason}`)
    try {
      if ((await fetchSockets(io, personal)).length === 0) io.emit('user:disconnected', shown)
      await broadcastOnline(io)
    } catch {
    }
  })
}

function createSocketServer (httpServer, options = {}) {
  const io = new Server(httpServer, {
    cors: { origin: config.clientUrl },
    maxHttpBufferSize: 1e5
  })
  const clients = options.redis || (redis.start() ? redis.clients() : null)
  if (clients) {
    io.adapter(createAdapter(redis.safePublisher(clients.pub), clients.sub, { requestsTimeout: 2000 }))
    io.cluster = { isReady: () => clients.pub.isReady && clients.sub.isReady }
  }

  io.use(socketAuth)
  io.on('connection', (socket) => {
    if (socket.data.qrSession) {
      socket.join(qrLogin.room(socket.data.qrSession))
      const timer = setTimeout(() => socket.disconnect(true), (config.qrLogin.ttlSec + 5) * 1000)
      timer.unref()
      socket.on('disconnect', () => clearTimeout(timer))
      return
    }
    onConnection(io, socket)
    if (!mongo.isAvailable()) socket.emit('chat:status', { available: false })
  })
  notify.setIO(io)
  const unsubscribe = mongo.onStatus((available) => io.local.emit('chat:status', { available }))
  const close = io.close.bind(io)
  io.close = (fn) => {
    unsubscribe()
    return close(fn)
  }
  return io
}

module.exports = createSocketServer
