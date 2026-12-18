import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

function loadBrowserBundle(fetchImpl) {
  const storage = new Map();
  const listeners = new Map();
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
    clear: () => storage.clear(),
  };

  const sandbox = {
    localStorage,
    navigator: { language: 'en-US', platform: 'MacIntel', userAgent: 'UlaqTest/1.0' },
    crypto: globalThis.crypto,
    TextEncoder: globalThis.TextEncoder,
    btoa: globalThis.btoa,
    fetch: fetchImpl,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    addEventListener: (name, fn) => listeners.set(name, fn),
    console,
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  const code = fs.readFileSync(new URL('../dist/ulaq.js', import.meta.url), 'utf8');
  vm.runInNewContext(code, sandbox);
  return { Ulaq: sandbox.Ulaq, storage, listeners };
}

test('init validates credentials, signs HMAC-SHA256, and deduplicates hello', async () => {
  const calls = [];
  const { Ulaq } = loadBrowserBundle(async (url, init) => {
    calls.push({ url, init });
    return { status: 204, ok: true, headers: new Headers(), text: async () => '' };
  });

  assert.throws(() => Ulaq.init({ projectId: '', statsKey: 'k' }));
  const cid = Ulaq.init({
    projectId: 'proj_1',
    statsKey: 'sec_1',
    isTestDevice: true,
    baseUrl: 'https://stats.example.test',
  });
  assert.ok(cid.length > 8);
  assert.equal(Ulaq.isTestDevice(), true);

  await Ulaq.hello({ token: 'fcm-token-123' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://stats.example.test/v1/proj_1/hi');
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.isTestDevice, true);
  assert.equal(sent.platform, 'web');

  const ts = calls[0].init.headers['x-timestamp'];
  const canonical = `POST\n/proj_1/hi\n${ts}\n${calls[0].init.body}`;
  const expectedSig = crypto
    .createHmac('sha256', 'sec_1')
    .update(canonical)
    .digest('base64');
  assert.equal(calls[0].init.headers['x-signature'], expectedSig);

  // Second identical hello within 24h is deduped
  await Ulaq.hello({ token: 'fcm-token-123' });
  assert.equal(calls.length, 1);

  // Toggling isTestDevice invalidates dedup and immediately re-sends /hi
  await Ulaq.setTestDevice(false);
  assert.equal(Ulaq.isTestDevice(), false);
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[1].init.body).isTestDevice, false);
});

test('receipt validates nid and status and sends opened immediately', async () => {
  const calls = [];
  const { Ulaq } = loadBrowserBundle(async (url, init) => {
    calls.push({ url, init });
    return { status: 204, ok: true, headers: new Headers(), text: async () => '' };
  });

  Ulaq.init({ projectId: 'proj_1', statsKey: 'sec_1' });

  await assert.rejects(() => Ulaq.receipt({ nid: 'bad id!', status: 2 }));
  await assert.rejects(() => Ulaq.receipt({ nid: 'ok-1', status: 9 }));

  await Ulaq.receipt({ nid: 'order-99', status: 2 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://stats.ulaq.io/v1/proj_1/n/order-99');
  assert.equal(calls[0].init.keepalive, true);
  assert.equal(JSON.parse(calls[0].init.body).status, 2);

  // Duplicate receipt for same (nid, status) within 48h is deduped client-side.
  await Ulaq.receipt({ nid: 'order-99', status: 2 });
  assert.equal(calls.length, 1);

  // Backend-aligned nid characters ('.' and ':') are accepted; dot-segments rejected.
  await assert.rejects(() => Ulaq.receipt({ nid: '..', status: 2 }));
  await assert.rejects(() => Ulaq.receipt({ nid: '.', status: 2 }));
  await Ulaq.receipt({ nid: 'order.42:v1', status: 2 });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, 'https://stats.ulaq.io/v1/proj_1/n/order.42:v1');

  // Prototype-key names must not collide with Object.prototype in dedup maps.
  await Ulaq.receipt({ nid: 'toString', status: 2 });
  assert.equal(calls.length, 3);

  // Recall payload helper recognizes both top-level and nested data blocks.
  assert.equal(Ulaq.isRecallPayload({ ulaq_action: 'cancel' }), true);
  assert.equal(Ulaq.isRecallPayload({ data: { ulaq_action: ' CANCEL ' } }), true);
  assert.equal(Ulaq.isRecallPayload({ data: { nid: 'n-1' } }), false);
  assert.equal(Ulaq.isRecallPayload(null), false);
});

test('inbox parses both items object envelope and bare list', async () => {
  let mode = 'envelope';
  const { Ulaq } = loadBrowserBundle(async () => ({
    status: 200,
    ok: true,
    headers: new Headers(),
    text: async () =>
      JSON.stringify(
        mode === 'envelope'
          ? { status: true, data: { items: [{ nid: 'n-1' }] } }
          : { status: true, data: [{ nid: 'n-2' }] },
      ),
  }));

  Ulaq.init({ projectId: 'proj_1', statsKey: 'sec_1' });
  const a = await Ulaq.inbox();
  assert.deepEqual(JSON.parse(JSON.stringify(a)), [{ nid: 'n-1' }]);

  mode = 'list';
  const b = await Ulaq.inbox();
  assert.deepEqual(JSON.parse(JSON.stringify(b)), [{ nid: 'n-2' }]);
});

test('identify binds userId and logout unlinks with empty userId', async () => {
  const calls = [];
  const { Ulaq } = loadBrowserBundle(async (url, init) => {
    calls.push({ url, init });
    return { status: 204, ok: true, headers: new Headers(), text: async () => '' };
  });

  Ulaq.init({ projectId: 'proj_1', statsKey: 'sec_1' });
  assert.equal(Ulaq.userId(), null);

  await assert.rejects(() => Ulaq.identify('   '));
  await Ulaq.identify('user_42');
  assert.equal(Ulaq.userId(), 'user_42');
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].init.body).userId, 'user_42');

  await Ulaq.logout();
  assert.equal(Ulaq.userId(), null);
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[1].init.body).userId, '');
});

test('subscribe and unsubscribe call /topic with proper op and FID support', async () => {
  const calls = [];
  const { Ulaq } = loadBrowserBundle(async (url, init) => {
    calls.push({ url, init });
    return { status: 200, ok: true, headers: new Headers(), text: async () => '{"status":true}' };
  });

  const validFid = 'dK3x9aB2cE4fG5hI6jK7lM';
  Ulaq.init({ projectId: 'proj_1', statsKey: 'sec_1' });
  assert.equal(Ulaq.isFid(validFid), true);
  assert.equal(Ulaq.isFid('cqQdF_tJux8'), true);
  assert.equal(Ulaq.isFid('short-random-token-123'), false);

  await Ulaq.syncFid(validFid);
  assert.equal(JSON.parse(calls[0].init.body).fid, validFid);
  assert.equal(JSON.parse(calls[0].init.body).token, undefined);

  // Subsequent identify() preserves persisted FID in /hi payload.
  await Ulaq.identify('user_42');
  assert.equal(JSON.parse(calls[1].init.body).fid, validFid);
  assert.equal(JSON.parse(calls[1].init.body).userId, 'user_42');

  await Ulaq.subscribe({ fid: validFid, topic: 'news' });
  await Ulaq.unsubscribe({ token: 'legacy-tok', topic: 'news' });
  assert.equal(JSON.parse(calls[2].init.body).fid, validFid);
  assert.equal(JSON.parse(calls[2].init.body).op, 'sub');
  assert.equal(JSON.parse(calls[3].init.body).token, 'legacy-tok');
  assert.equal(JSON.parse(calls[3].init.body).op, 'unsub');
});

test('ESM and CJS bundles export Ulaq cleanly', async () => {
  const esm = await import('../dist/ulaq.mjs');
  assert.equal(typeof esm.default.init, 'function');
  assert.equal(esm.Ulaq, esm.default);

  const require = createRequire(import.meta.url);
  const cjs = require('../dist/ulaq.cjs');
  assert.equal(typeof cjs.init, 'function');
  assert.equal(cjs.Ulaq, cjs);
});
