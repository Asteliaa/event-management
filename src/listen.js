// Прослушивание на config.host (по умолчанию ::, это и IPv6, и IPv4). Если IPv6 в системе выключен
// (EAFNOSUPPORT, EADDRNOTAVAIL), сервер слушает 0.0.0.0
const listen = (server, port, host) => new Promise((resolve, reject) => {
    const onError = (err) => {
        if (host === '::' && ['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(err.code)) {
            console.log('IPv6 недоступен, сервер слушает 0.0.0.0');
            server.listen(port, '0.0.0.0', resolve);
        } else {
            reject(err);
        }
    };
    server.once('error', onError);
    server.listen(port, host, () => {
        server.off('error', onError);
        resolve();
    });
});

module.exports = { listen };
