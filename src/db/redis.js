// Redis – необязательное хранилище для работы нескольких экземпляров backend.
// В этой версии модуль только сообщает, что Redis не настроен (disabled); подключение добавляется вместе с адаптером Socket.IO
const state = () => 'disabled';
const isEnabled = () => false;
const close = async () => {};

module.exports = { state, isEnabled, close };
