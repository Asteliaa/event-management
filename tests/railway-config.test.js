// Конфигурация Railway (railway.json, client/railway.json): требования docs/deploy-railway.md
const fs = require('fs');
const path = require('path');

const read = (file) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));

describe('railway.json', () => {
    const backend = read('railway.json');
    const web = read('client/railway.json');

    it('backend: сборка по Dockerfile, перед запуском – npm run deploy:prepare', () => {
        expect(backend.build).toEqual({ builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' });
        expect(backend.deploy.preDeployCommand).toEqual(['npm run deploy:prepare']);
        expect(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).scripts['deploy:prepare']).toBeDefined();
    });

    it('backend: проверка /health (не /ready – отказ Redis не должен срывать деплой), перезапуск при сбое, две реплики', () => {
        expect(backend.deploy.healthcheckPath).toBe('/health');
        expect(backend.deploy.restartPolicyType).toBe('ON_FAILURE');
        expect(backend.deploy.numReplicas).toBe(2);
    });

    it('backend: время на остановку не меньше времени корректного завершения', () => {
        const shutdownMs = require('../src/config').shutdownTimeoutMs;
        expect(backend.deploy.drainingSeconds * 1000).toBeGreaterThanOrEqual(shutdownMs);
    });

    it('web: сборка по client/Dockerfile, проверка nginx, перезапуск при сбое', () => {
        expect(web.build).toEqual({ builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' });
        expect(web.deploy.healthcheckPath).toBe('/nginx-health');
        expect(web.deploy.restartPolicyType).toBe('ON_FAILURE');
    });
});
