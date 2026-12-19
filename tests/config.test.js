/** Ограничения читаются из файла config/limits.json. */
const test = require('node:test');
const assert = require('node:assert');
const limits = require('../config/limits.json');
const { LIMITS } = require('../utils/constants');
const events = require('../data/events');

test('Ограничения полей берутся из config/limits.json', () => {
  assert.deepStrictEqual(LIMITS, limits.fields);
  assert.strictEqual(events.MAX_EVENTS, limits.maxEvents);
  for (const key of ['title', 'location', 'organizer', 'description']) {
    assert.ok(Number.isInteger(limits.fields[key].max) && limits.fields[key].max > 0, key);
  }
});
