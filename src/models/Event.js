const { DataTypes, Model } = require('sequelize')
const { sequelize } = require('../db')
const { compact, ref } = require('./serialize')

const EVENT_TYPES = ['conference', 'webinar', 'meeting']
const EVENT_STATUSES = ['draft', 'published', 'cancelled']

const isValidTimeZone = (tz) => {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz })
    return typeof tz === 'string' && tz.length > 0
  } catch {
    return false
  }
}

const LOCATION_COLUMNS = { city: 'locationCity', venue: 'locationVenue', online: 'locationOnline', url: 'locationUrl' }

class Event extends Model {
  static locationToColumns (location) {
    const loc = location || {}
    return {
      locationCity: loc.city || null,
      locationVenue: loc.venue || null,
      locationOnline: Boolean(loc.online),
      locationUrl: loc.url || null
    }
  }

  publicLocation () {
    const loc = this.location
    if (!this.linkVisible) delete loc.url
    return Object.keys(loc).length ? loc : undefined
  }

  get location () {
    return compact(Object.fromEntries(Object.entries(LOCATION_COLUMNS).map(([key, attr]) => [key, this.get(attr)])))
  }

  get seatsLeft () {
    const { capacity, seatsTaken } = this
    if (capacity === undefined || capacity === null) return null
    return Math.max(capacity - (seatsTaken || 0), 0)
  }

  get isPast () {
    return this.startsAt ? this.startsAt < new Date() : undefined
  }

  get phase () {
    if (!this.startsAt) return null
    const now = Date.now()
    if (this.startsAt.getTime() > now) return 'upcoming'
    if (this.endsAt && this.endsAt.getTime() > now) return 'live'
    return 'finished'
  }

  get registrationAvailable () {
    if (this.status !== 'published' || !this.registrationOpen || !this.startsAt) return false
    const now = Date.now()
    const deadline = this.registrationDeadline || this.startsAt
    if (deadline.getTime() <= now || this.startsAt.getTime() <= now) return false
    return this.capacity === null || this.capacity === undefined || this.seatsTaken < this.capacity
  }

  get waitlistOpen () {
    if (this.status !== 'published' || !this.registrationOpen || !this.startsAt) return false
    const now = Date.now()
    const deadline = this.registrationDeadline || this.startsAt
    if (deadline.getTime() <= now || this.startsAt.getTime() <= now) return false
    return this.capacity !== null && this.capacity !== undefined && this.seatsTaken >= this.capacity
  }

  revealLink () {
    this.linkVisible = true
    return this
  }

  toJSON () {
    const v = this.get({ plain: false })
    const json = {
      id: this.id === undefined ? undefined : String(this.id),
      title: v.title,
      description: v.description,
      type: v.type,
      status: v.status,
      timezone: v.timezone,
      registrationOpen: v.registrationOpen,
      registrationDeadline: v.registrationDeadline,
      scheduleVersion: v.scheduleVersion,
      formVersion: v.formVersion,
      publishedAt: v.publishedAt,
      cancelledAt: v.cancelledAt,
      cancelReason: v.cancelReason,
      category: ref(this, 'category', 'categoryId'),
      organizer: ref(this, 'organizer', 'organizerId'),
      startsAt: v.startsAt,
      endsAt: v.endsAt,
      coverUrl: v.coverUrl,
      capacity: v.capacity,
      seatsTaken: v.seatsTaken,
      location: Object.values(LOCATION_COLUMNS).some((a) => a in this.dataValues) ? this.publicLocation() : undefined,
      tags: v.tags,
      createdAt: v.createdAt,
      updatedAt: v.updatedAt
    }
    if ('capacity' in this.dataValues) json.seatsLeft = this.seatsLeft
    if ('startsAt' in this.dataValues) {
      json.isPast = this.isPast
      json.phase = this.phase
    }
    if (['status', 'registrationOpen', 'startsAt', 'capacity', 'seatsTaken'].every((a) => a in this.dataValues)) {
      json.registrationAvailable = this.registrationAvailable
      json.waitlistOpen = this.waitlistOpen
    }
    return { ...compact(json), ...('seatsLeft' in json && { seatsLeft: json.seatsLeft }) }
  }
}

Event.init({
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  title: { type: DataTypes.STRING(150), allowNull: false, set (v) { this.setDataValue('title', typeof v === 'string' ? v.trim() : v) } },
  description: { type: DataTypes.STRING(5000), allowNull: false, defaultValue: '' },
  type: { type: DataTypes.TEXT, allowNull: false, validate: { isIn: [EVENT_TYPES] } },
  status: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'draft', validate: { isIn: [EVENT_STATUSES] } },
  timezone: { type: DataTypes.TEXT, allowNull: false, validate: { isTimeZone (v) { if (!isValidTimeZone(v)) throw new Error('Неизвестный часовой пояс') } } },
  registrationOpen: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  registrationDeadline: { type: DataTypes.DATE },
  scheduleVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  formVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  formLockedAt: { type: DataTypes.DATE },
  publishedAt: { type: DataTypes.DATE },
  cancelledAt: { type: DataTypes.DATE },
  cancelReason: { type: DataTypes.STRING(500) },
  categoryId: { type: DataTypes.BIGINT },
  organizerId: { type: DataTypes.BIGINT },
  startsAt: { type: DataTypes.DATE },
  endsAt: { type: DataTypes.DATE },
  coverUrl: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
  capacity: { type: DataTypes.INTEGER, validate: { min: 1 } },
  seatsTaken: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, validate: { min: 0 } },
  locationCity: { type: DataTypes.STRING(80) },
  locationVenue: { type: DataTypes.STRING(150) },
  locationOnline: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  locationUrl: { type: DataTypes.TEXT },
  tags: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: false,
    defaultValue: [],
    set (v) { this.setDataValue('tags', (v || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean)) }
  }
}, { sequelize, modelName: 'Event', tableName: 'events' })

Event.EVENT_TYPES = EVENT_TYPES
Event.EVENT_STATUSES = EVENT_STATUSES
Event.isValidTimeZone = isValidTimeZone

module.exports = Event
