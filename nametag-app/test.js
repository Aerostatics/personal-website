'use strict';

/* API tests — run with: npm test
   Uses a throwaway database file so your real data is never touched. */

const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.NAMETAG_DB = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'nametag-test-')),
  'test.db'
);

const server = require('./server');
let base;

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

const call = async (path, options = {}) => {
  const res = await fetch(base + path, {
    headers: { 'content-type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

test('creates and fetches a customer', async () => {
  const created = await call('/api/customers', {
    method: 'POST',
    body: { name: 'Ada Lovelace', company: 'Analytical Co', email: 'ada@example.com' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, 'Ada Lovelace');

  const fetched = await call(`/api/customers/${created.body.id}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.body.company, 'Analytical Co');
  assert.deepEqual(fetched.body.orders, []);
});

test('rejects a customer with no name', async () => {
  const res = await call('/api/customers', { method: 'POST', body: { email: 'x@y.z' } });
  assert.equal(res.status, 400);
});

test('searches customers by name, company and email', async () => {
  for (const q of ['Lovelace', 'Analytical', 'ada@']) {
    const res = await call(`/api/customers?q=${encodeURIComponent(q)}`);
    assert.equal(res.status, 200);
    assert.ok(res.body.some((c) => c.name === 'Ada Lovelace'), `search "${q}" found nobody`);
  }
});

test('creates a tag order and attaches it to the customer', async () => {
  const { body: customer } = await call('/api/customers', {
    method: 'POST',
    body: { name: 'Grace Hopper' },
  });
  const created = await call('/api/orders', {
    method: 'POST',
    body: {
      customer_id: customer.id,
      line1: 'Grace Hopper',
      line2: 'Rear Admiral',
      size: 'large',
      quantity: 3,
      price_cents: 1500,
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.customer_name, 'Grace Hopper');
  assert.equal(created.body.status, 'new');

  const detail = await call(`/api/customers/${customer.id}`);
  assert.equal(detail.body.orders.length, 1);
  assert.equal(detail.body.orders[0].line1, 'Grace Hopper');
});

test('rejects an order for an unknown customer', async () => {
  const res = await call('/api/orders', {
    method: 'POST',
    body: { customer_id: 999999, line1: 'Nobody' },
  });
  assert.equal(res.status, 400);
});

test('updates order status and reflects it in stats', async () => {
  const { body: customer } = await call('/api/customers', {
    method: 'POST',
    body: { name: 'Katherine Johnson' },
  });
  const { body: order } = await call('/api/orders', {
    method: 'POST',
    body: { customer_id: customer.id, line1: 'Katherine', quantity: 2, price_cents: 1000 },
  });

  const before = await call('/api/stats');
  assert.ok(before.body.queued >= 1);

  const patched = await call(`/api/orders/${order.id}`, {
    method: 'PATCH',
    body: { status: 'printing' },
  });
  assert.equal(patched.body.status, 'printing');
  assert.equal(patched.body.line1, 'Katherine', 'PATCH must not clobber other fields');

  const filtered = await call('/api/orders?status=printing');
  assert.ok(filtered.body.some((o) => o.id === order.id));
});

test('deleting a customer removes their orders', async () => {
  const { body: customer } = await call('/api/customers', {
    method: 'POST',
    body: { name: 'Temp Customer' },
  });
  const { body: order } = await call('/api/orders', {
    method: 'POST',
    body: { customer_id: customer.id, line1: 'Temp' },
  });

  assert.equal((await call(`/api/customers/${customer.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(`/api/customers/${customer.id}`)).status, 404);
  assert.equal((await call(`/api/orders/${order.id}`)).status, 404);
});

test('serves the UI and blocks path traversal', async () => {
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Nametag/);

  const escaped = await fetch(base + '/../db.js');
  assert.ok(escaped.status === 403 || escaped.status === 404, 'traversal must not serve files');
});
