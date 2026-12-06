// Название сервиса и связанные с ним значения: единственное место, откуда их берут письма, .ics и Swagger
const brand = {
    name: 'MeetGrid',
    domain: 'meetgrid.up.railway.app',
    // отправитель писем по умолчанию, если MAIL_FROM не задан
    mailFrom: 'MeetGrid <no-reply@meetgrid.up.railway.app>',
    // PRODID календаря (RFC 5545, п. 3.7.3) и домен в UID событий
    icsProdId: '-//MeetGrid//RU',
    icsUidDomain: 'meetgrid'
};

module.exports = brand;
