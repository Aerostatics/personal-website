'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const DB_PATH =
  process.env.NAMETAG_DB || path.join(__dirname, 'data', 'nametags.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS customers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    email      TEXT,
    phone      TEXT,
    company    TEXT,
    notes      TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS orders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    line1       TEXT NOT NULL,
    line2       TEXT,
    font        TEXT NOT NULL DEFAULT 'sans',
    color       TEXT NOT NULL DEFAULT '#111111',
    plate       TEXT NOT NULL DEFAULT '#e8e4dc',
    size        TEXT NOT NULL DEFAULT 'medium',
    quantity    INTEGER NOT NULL DEFAULT 1,
    status      TEXT NOT NULL DEFAULT 'new',
    price_cents INTEGER NOT NULL DEFAULT 0,
    due_date    TEXT,
    notes       TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_customers_name  ON customers(name);
  CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
  CREATE INDEX IF NOT EXISTS idx_orders_status   ON orders(status);
`);

const STATUSES = ['new', 'printing', 'done', 'shipped'];
const SIZES = ['small', 'medium', 'large'];

// --- customers ---------------------------------------------------------

const customers = {
  list(q) {
    const sql = `
      SELECT c.*,
             (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS order_count
      FROM customers c
      ${q ? 'WHERE c.name LIKE ?1 OR c.email LIKE ?1 OR c.company LIKE ?1' : ''}
      ORDER BY c.name COLLATE NOCASE
    `;
    const stmt = db.prepare(sql);
    return q ? stmt.all(`%${q}%`) : stmt.all();
  },

  get(id) {
    return db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  },

  create({ name, email, phone, company, notes }) {
    const info = db
      .prepare(
        'INSERT INTO customers (name, email, phone, company, notes) VALUES (?, ?, ?, ?, ?)'
      )
      .run(name, email || null, phone || null, company || null, notes || null);
    return customers.get(info.lastInsertRowid);
  },

  update(id, { name, email, phone, company, notes }) {
    db.prepare(
      `UPDATE customers
          SET name = ?, email = ?, phone = ?, company = ?, notes = ?
        WHERE id = ?`
    ).run(name, email || null, phone || null, company || null, notes || null, id);
    return customers.get(id);
  },

  remove(id) {
    return db.prepare('DELETE FROM customers WHERE id = ?').run(id).changes > 0;
  },
};

// --- orders ------------------------------------------------------------

const orders = {
  list({ customerId, status, q } = {}) {
    const where = [];
    const params = {};
    if (customerId) {
      where.push('o.customer_id = $customerId');
      params.customerId = Number(customerId);
    }
    if (status) {
      where.push('o.status = $status');
      params.status = status;
    }
    if (q) {
      where.push('(o.line1 LIKE $q OR o.line2 LIKE $q OR c.name LIKE $q)');
      params.q = `%${q}%`;
    }
    const sql = `
      SELECT o.*, c.name AS customer_name, c.company AS customer_company
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY
        CASE o.status WHEN 'new' THEN 0 WHEN 'printing' THEN 1
                      WHEN 'done' THEN 2 ELSE 3 END,
        COALESCE(o.due_date, '9999-12-31'),
        o.id DESC
    `;
    return db.prepare(sql).all(params);
  },

  get(id) {
    return db
      .prepare(
        `SELECT o.*, c.name AS customer_name, c.company AS customer_company
           FROM orders o JOIN customers c ON c.id = o.customer_id
          WHERE o.id = ?`
      )
      .get(id);
  },

  create(o) {
    const info = db
      .prepare(
        `INSERT INTO orders
           (customer_id, line1, line2, font, color, plate, size,
            quantity, status, price_cents, due_date, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        Number(o.customer_id),
        o.line1,
        o.line2 || null,
        o.font || 'sans',
        o.color || '#111111',
        o.plate || '#e8e4dc',
        SIZES.includes(o.size) ? o.size : 'medium',
        Number(o.quantity) || 1,
        STATUSES.includes(o.status) ? o.status : 'new',
        Math.round(Number(o.price_cents) || 0),
        o.due_date || null,
        o.notes || null
      );
    return orders.get(info.lastInsertRowid);
  },

  update(id, o) {
    const current = orders.get(id);
    if (!current) return null;
    const merged = { ...current, ...o };
    db.prepare(
      `UPDATE orders
          SET line1 = ?, line2 = ?, font = ?, color = ?, plate = ?, size = ?,
              quantity = ?, status = ?, price_cents = ?, due_date = ?, notes = ?
        WHERE id = ?`
    ).run(
      merged.line1,
      merged.line2 || null,
      merged.font,
      merged.color,
      merged.plate,
      SIZES.includes(merged.size) ? merged.size : 'medium',
      Number(merged.quantity) || 1,
      STATUSES.includes(merged.status) ? merged.status : 'new',
      Math.round(Number(merged.price_cents) || 0),
      merged.due_date || null,
      merged.notes || null,
      id
    );
    return orders.get(id);
  },

  remove(id) {
    return db.prepare('DELETE FROM orders WHERE id = ?').run(id).changes > 0;
  },
};

const stats = () =>
  db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM customers) AS customers,
         (SELECT COUNT(*) FROM orders WHERE status = 'new') AS queued,
         (SELECT COUNT(*) FROM orders WHERE status = 'printing') AS printing,
         (SELECT COALESCE(SUM(quantity), 0) FROM orders
           WHERE status IN ('new', 'printing')) AS tags_to_print,
         (SELECT COALESCE(SUM(price_cents * quantity), 0) FROM orders
           WHERE status IN ('new', 'printing')) AS open_value_cents`
    )
    .get();

module.exports = { db, customers, orders, stats, STATUSES, SIZES, DB_PATH };
