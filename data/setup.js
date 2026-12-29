const { Client } = require('pg');
const events = require('./events');
const logs = require('./logs');

const SCHEMA_RE = /^[a-z_][a-z0-9_]{0,40}$/;

async function createTables(connectionString, schema) {
  if (schema && !SCHEMA_RE.test(schema)) throw new Error(`Недопустимое имя схемы: ${schema}`);
  const client = new Client({ connectionString, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(2101)');
    if (schema) {
      await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
      await client.query(`SET LOCAL search_path TO ${schema}`);
    }
    const seeded = await events.createTable(client);
    await logs.createTable(client);
    await client.query('COMMIT');
    return { seeded };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

module.exports = { createTables };
