'use strict';

/* Fills the database with a few demo customers and tag orders.
   Run with:  npm run seed   (add --fresh to wipe existing rows first) */

const { db, customers, orders } = require('./db');

if (process.argv.includes('--fresh')) {
  db.exec('DELETE FROM orders; DELETE FROM customers;');
}

const demo = [
  {
    customer: {
      name: 'Maya Ortiz',
      email: 'maya@brightleafcafe.com',
      phone: '(503) 555-0142',
      company: 'Brightleaf Café',
      notes: 'Prefers matte black plates. Reorders every spring.',
    },
    tags: [
      { line1: 'Maya', line2: 'Owner', size: 'medium', plate: '#1c1c1c', color: '#c8a95e', quantity: 2, price_cents: 1400 },
      { line1: 'Dev', line2: 'Barista', size: 'small', plate: '#1c1c1c', color: '#c8a95e', quantity: 6, price_cents: 1100, status: 'printing' },
    ],
  },
  {
    customer: {
      name: 'Trent Whitfield',
      email: 'twhitfield@northlinedental.com',
      phone: '(503) 555-0188',
      company: 'Northline Dental',
      notes: 'Wants magnetic backs on everything.',
    },
    tags: [
      { line1: 'Dr. Whitfield', line2: 'DDS', size: 'large', plate: '#f2f2f2', color: '#20406b', quantity: 3, price_cents: 1600 },
      { line1: 'Priya S.', line2: 'Hygienist', size: 'medium', plate: '#f2f2f2', color: '#20406b', quantity: 4, price_cents: 1250, status: 'done' },
    ],
  },
  {
    customer: {
      name: 'Selena Boone',
      email: 'selena@boonemakers.co',
      company: 'Boone Makers Market',
      notes: 'Bulk vendor badges for monthly markets.',
    },
    tags: [
      { line1: 'Vendor', line2: 'Boone Makers Market', size: 'large', plate: '#2f5d50', color: '#ffffff', quantity: 24, price_cents: 850 },
    ],
  },
  {
    customer: { name: 'Arjun Patel', email: 'arjun.patel@gmail.com', phone: '(971) 555-0119' },
    tags: [
      { line1: 'Arjun Patel', size: 'medium', plate: '#e8e4dc', color: '#b3552b', quantity: 1, price_cents: 1200, font: 'script' },
    ],
  },
];

let tagCount = 0;
for (const entry of demo) {
  const customer = customers.create(entry.customer);
  for (const tag of entry.tags) {
    orders.create({ ...tag, customer_id: customer.id });
    tagCount++;
  }
}

console.log(`Seeded ${demo.length} customers and ${tagCount} tag orders.`);
