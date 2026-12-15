let io = null

const rooms = {
  event: (id) => `event:${id}`,
  user: (id) => `user:${id}`,
  admins: 'admins'
}

const setIO = (server) => {
  io = server
}

const toAll = (name, payload) => {
  if (io) io.emit(name, payload)
}

const toRooms = (roomList, name, payload) => {
  if (io) io.to(roomList).emit(name, payload)
}

const eventStaffRooms = (event) => {
  const list = [rooms.admins]
  const organizerId = event.organizerId ?? event.get?.('organizerId')
  if (organizerId !== null && organizerId !== undefined) list.push(rooms.user(String(organizerId)))
  return list
}

const disconnectUser = (userId) => {
  if (io) io.in(rooms.user(String(userId))).disconnectSockets(true)
}

const revokeChat = (userId, eventId, reason) => {
  if (!io) return
  const personal = rooms.user(String(userId))
  io.to(personal).emit('chat:revoked', { eventId: String(eventId), reason })
  io.in(personal).socketsLeave(rooms.event(String(eventId)))
}

module.exports = { rooms, setIO, toAll, toRooms, eventStaffRooms, disconnectUser, revokeChat }
