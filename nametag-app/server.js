'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./db');

const PORT = Number(process.env.PORT) || 4321;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

const json = (res, status, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        reject(new Error('payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('invalid JSON body'));
      }
    });
    req.on('error', reject);
  });

const serveStatic = (req, res, pathname) => {
  const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = path.join(PUBLIC_DIR, rel);
  // keep traversal (../) from escaping the public directory
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    return json(res, 403, { error: 'forbidden' });
  }
  fs.readFile(file, (err, data) => {
    if (err) return json(res, 404, { error: 'not found' });
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
    });
    res.end(data);
  });
};

async function api(req, res, url) {
  const seg = url.pathname.split('/').filter(Boolean); // ['api', resource, id?]
  const [, resource, rawId] = seg;
  const id = rawId ? Number(rawId) : null;
  const { method } = req;

  if (rawId && !Number.isInteger(id)) {
    return json(res, 400, { error: 'id must be an integer' });
  }

  if (resource === 'stats' && method === 'GET') {
    return json(res, 200, store.stats());
  }

  if (resource === 'customers') {
    if (method === 'GET' && !id) {
      return json(res, 200, store.customers.list(url.searchParams.get('q')));
    }
    if (method === 'GET' && id) {
      const customer = store.customers.get(id);
      if (!customer) return json(res, 404, { error: 'customer not found' });
      return json(res, 200, {
        ...customer,
        orders: store.orders.list({ customerId: id }),
      });
    }
    if (method === 'POST') {
      const body = await readBody(req);
      if (!body.name || !String(body.name).trim()) {
        return json(res, 400, { error: 'name is required' });
      }
      return json(res, 201, store.customers.create(body));
    }
    if ((method === 'PUT' || method === 'PATCH') && id) {
      const existing = store.customers.get(id);
      if (!existing) return json(res, 404, { error: 'customer not found' });
      const body = await readBody(req);
      const merged = { ...existing, ...body };
      if (!merged.name || !String(merged.name).trim()) {
        return json(res, 400, { error: 'name is required' });
      }
      return json(res, 200, store.customers.update(id, merged));
    }
    if (method === 'DELETE' && id) {
      if (!store.customers.remove(id)) {
        return json(res, 404, { error: 'customer not found' });
      }
      return json(res, 200, { deleted: id });
    }
  }

  if (resource === 'orders') {
    if (method === 'GET' && !id) {
      return json(
        res,
        200,
        store.orders.list({
          customerId: url.searchParams.get('customer_id'),
          status: url.searchParams.get('status'),
          q: url.searchParams.get('q'),
        })
      );
    }
    if (method === 'GET' && id) {
      const order = store.orders.get(id);
      if (!order) return json(res, 404, { error: 'order not found' });
      return json(res, 200, order);
    }
    if (method === 'POST') {
      const body = await readBody(req);
      if (!store.customers.get(Number(body.customer_id))) {
        return json(res, 400, { error: 'a valid customer_id is required' });
      }
      if (!body.line1 || !String(body.line1).trim()) {
        return json(res, 400, { error: 'line1 is required' });
      }
      return json(res, 201, store.orders.create(body));
    }
    if ((method === 'PUT' || method === 'PATCH') && id) {
      const body = await readBody(req);
      const updated = store.orders.update(id, body);
      if (!updated) return json(res, 404, { error: 'order not found' });
      return json(res, 200, updated);
    }
    if (method === 'DELETE' && id) {
      if (!store.orders.remove(id)) {
        return json(res, 404, { error: 'order not found' });
      }
      return json(res, 200, { deleted: id });
    }
  }

  return json(res, 404, { error: `no route for ${method} ${url.pathname}` });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname.startsWith('/api/')) {
    api(req, res, url).catch((err) =>
      json(res, 400, { error: err.message || 'bad request' })
    );
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStatic(req, res, url.pathname);
  }
  json(res, 405, { error: 'method not allowed' });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Nametag Studio  →  http://localhost:${PORT}`);
    console.log(`Database        →  ${store.DB_PATH}`);
  });
}

module.exports = server;
