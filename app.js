/**
 * Сборка приложения. Порядок app.use() задает порядок обработки запроса.
 * Авторизация подключена раньше журнала, чтобы страница 500 при сбое журнала
 * показывала в шапке настоящую роль пользователя.
 */
const path = require('path');
const express = require('express');

const securityHeaders = require('./middleware/securityHeaders');
const requestLogger = require('./middleware/logger');
const { simulateAuth } = require('./middleware/auth');
const { notFound, errorHandler } = require('./middleware/errors');
const pagesRouter = require('./routes/pages');
const { formatDate } = require('./utils/dates');
const { EVENT_TYPES, EVENT_FORMATS } = require('./utils/constants');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Свой X-Powered-By выставляет securityHeaders
app.disable('x-powered-by');
// ?a[b]=1 остается строкой и не превращается во вложенный объект
app.set('query parser', 'simple');

app.locals.formatDate = formatDate;
app.locals.EVENT_TYPES = EVENT_TYPES;
app.locals.EVENT_FORMATS = EVENT_FORMATS;
app.locals.siteName = 'MeetGrid';

app.use(securityHeaders);
// Статика отдается раньше журнала, поэтому запросы стилей в него не попадают
app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: '1h' }));
app.use(simulateAuth);
app.use(requestLogger);
app.use('/', pagesRouter);
// Сюда доходят только адреса, которые не обработал ни один маршрут
app.use(notFound);
app.use(errorHandler);

module.exports = app;
