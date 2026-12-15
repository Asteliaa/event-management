import api, { API_URL } from './client.js'

const data = (res) => res.data

export const authApi = {
  login: (body) => api.post('/auth/login', body).then(data),
  register: (body) => api.post('/auth/register', body).then(data),
  forgotPassword: (email) => api.post('/auth/password/forgot', { email }).then(data),
  resetPassword: (body) => api.post('/auth/password/reset', body).then(data),
  me: () => api.get('/auth/me').then(data),
  qrStatus: () => api.get('/auth/qr').then(data),
  qrStart: () => api.post('/auth/qr/start').then(data),
  qrPeek: (id) => api.get(`/auth/qr/${id}`).then(data),
  qrApprove: (id) => api.post('/auth/qr/approve', { id }).then(data),
  qrReject: (id) => api.post('/auth/qr/reject', { id }).then(data),
  updateProfile: (body) => api.patch('/auth/me', body).then(data),
  changePassword: (body) => api.put('/auth/me/password', body).then(data),
  deactivate: (password) => api.post('/auth/me/deactivate', { password }),
  deleteAccount: (password) => api.delete('/auth/me', { data: { password } }),
  myRegistrations: (params) => api.get('/auth/me/registrations', { params }).then(data),
  favorites: () => api.get('/auth/me/favorites').then(data),
  addFavorite: (id) => api.put(`/auth/me/favorites/${id}`),
  removeFavorite: (id) => api.delete(`/auth/me/favorites/${id}`),
}

export const eventsApi = {
  list: (params, signal) => api.get('/events', { params, signal }).then(data),
  cities: () => api.get('/events/cities').then(data),
  get: (id, signal) => api.get(`/events/${id}`, { signal }).then(data),
  similar: (id) => api.get(`/events/${id}/similar`).then(data),
  create: (body) => api.post('/events', body).then(data),
  update: (id, body) => api.patch(`/events/${id}`, body).then(data),
  remove: (id) => api.delete(`/events/${id}`),
  managed: (params, signal) => api.get('/events/managed', { params, signal }).then(data),
  stats: (id) => api.get(`/events/${id}/stats`).then(data),
  publish: (id) => api.post(`/events/${id}/publish`).then(data),
  unpublish: (id) => api.post(`/events/${id}/unpublish`).then(data),
  cancel: (id, reason) => api.post(`/events/${id}/cancel`, { reason: reason || undefined }).then(data),
  register: (id, body) => api.post(`/events/${id}/registrations`, body).then(data),
  questions: (id, signal) => api.get(`/events/${id}/questions`, { signal }).then(data),
  addQuestion: (id, body) => api.post(`/events/${id}/questions`, body).then(data),
  updateQuestion: (id, questionId, body) => api.patch(`/events/${id}/questions/${questionId}`, body).then(data),
  reorderQuestions: (id, ids) => api.put(`/events/${id}/questions/order`, { ids }).then(data),
  removeQuestion: (id, questionId) => api.delete(`/events/${id}/questions/${questionId}`),
  participants: (id) => api.get(`/events/${id}/registrations`).then(data),
  waitlist: (id, params) => api.get(`/events/${id}/waitlist`, { params }).then(data),
  participantsCsv: (id) => api.get(`/events/${id}/registrations`, { params: { format: 'csv' }, responseType: 'blob' }).then(data),
  calendarUrl: (id) => `${API_URL}/events/${id}/calendar.ics`,
  checkIn: (id, token, method = 'camera') => api.post(`/events/${id}/check-in`, { token, method }).then(data),
  checkInStats: (id) => api.get(`/events/${id}/check-in/stats`).then(data),
  checkInSummary: (id) => api.get(`/events/${id}/check-in`).then(data),
}

export const registrationsApi = {
  ticket: (id) => api.get(`/registrations/${id}/ticket`).then(data),
  update: (id, body) => api.patch(`/registrations/${id}`, body).then(data),
  updateAnswers: (id, body) => api.put(`/registrations/${id}/answers`, body).then(data),
  cancel: (id, reason) => api.delete(`/registrations/${id}`, reason ? { data: { reason } } : undefined).then(data),
}

export const waitlistApi = {
  join: (eventId, body) => api.post(`/events/${eventId}/waitlist`, { autoPromote: true, ...body }).then(data),
  get: (id) => api.get(`/waitlist/${id}`).then(data),
  leave: (id) => api.delete(`/waitlist/${id}`).then(data),
  updateAnswers: (id, body) => api.put(`/waitlist/${id}/answers`, body).then(data),
  mine: (params) => api.get('/auth/me/waitlist', { params }).then(data),
}

export const announcementsApi = {
  list: (eventId, signal) => api.get(`/events/${eventId}/announcements`, { signal }).then(data),
  get: (id, signal) => api.get(`/announcements/${id}`, { signal }).then(data),
  create: (eventId, body) => api.post(`/events/${eventId}/announcements`, body).then(data),
  update: (id, body) => api.patch(`/announcements/${id}`, body).then(data),
  remove: (id) => api.delete(`/announcements/${id}`),
}

export const remindersApi = {
  list: (params) => api.get('/reminders', { params }).then(data),
  create: (body) => api.post('/reminders', body).then(data),
  update: (id, body) => api.patch(`/reminders/${id}`, body).then(data),
  remove: (id) => api.delete(`/reminders/${id}`),
}

export const notificationsApi = {
  list: (params) => api.get('/notifications', { params }).then(data),
  unreadCount: () => api.get('/notifications/unread-count').then(data),
  setRead: (id, read = true) => api.patch(`/notifications/${id}`, { read }).then(data),
  readAll: () => api.post('/notifications/read-all').then(data),
}

export const categoriesApi = {
  list: () => api.get('/categories').then(data),
  create: (body) => api.post('/categories', body).then(data),
  update: (id, body) => api.patch(`/categories/${id}`, body).then(data),
  remove: (id) => api.delete(`/categories/${id}`),
}

export const adminApi = {
  stats: () => api.get('/admin/stats').then(data),
  users: (params) => api.get('/admin/users', { params }).then(data),
  updateUser: (id, body) => api.patch(`/admin/users/${id}`, body).then(data),
  deactivateUser: (id) => api.post(`/admin/users/${id}/deactivate`).then(data),
  reactivateUser: (id) => api.post(`/admin/users/${id}/reactivate`).then(data),
  removeUser: (id) => api.delete(`/admin/users/${id}`),
}

export const assistantApi = {
  chat: (body, signal) => api.post('/assistant/chat', body, { signal }).then(data),
}
