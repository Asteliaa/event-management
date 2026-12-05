const qrLogin = require('../services/qr-login.service');

// GET /auth/qr – включена ли функция (клиент показывает или скрывает кнопку)
const status = (req, res) => res.json({ enabled: qrLogin.isEnabled() });

// POST /auth/qr/start – компьютер создает одноразовую сессию входа
const start = async (req, res) => res.status(201).json(await qrLogin.start({ userAgent: req.get('user-agent'), ip: req.ip }));

// GET /auth/qr/:id – телефон получает данные браузера для экрана подтверждения
const peek = async (req, res) => res.json(await qrLogin.peek(req.params.id));

// POST /auth/qr/approve и /auth/qr/reject – телефон подтверждает или отклоняет вход
const approve = async (req, res) => {
    await qrLogin.approve(req.body.id, req.user);
    res.json({ ok: true });
};
const reject = async (req, res) => res.json(await qrLogin.reject(req.body.id));

module.exports = { status, start, peek, approve, reject };
