const ApiError = require('../utils/ApiError')

const isAdmin = (user) => user?.role === 'admin'

const isOwner = (user, event) => Boolean(user && event?.organizerId !== null && event?.organizerId !== undefined &&
    String(event.organizerId) === String(user.id))

const canManageEvent = (user, event) => isAdmin(user) || (user?.role === 'organizer' && isOwner(user, event))

const assertCanManageEvent = (user, event) => {
  if (!canManageEvent(user, event)) throw ApiError.forbidden('Управлять мероприятием может только его организатор или администратор')
}

const canCreateEvents = (user) => ['organizer', 'admin'].includes(user?.role)

module.exports = { isAdmin, isOwner, canManageEvent, assertCanManageEvent, canCreateEvents }
