# Nametag Studio

A small, self-contained app for running the name tag side of a 3D printing
business: keep your customers in a database, build tags for them, and work
through a print queue.

No frameworks, no build step, no `npm install` — it uses Node's built-in
SQLite driver and plain HTML/CSS/JS.

## Running it

Requires Node 22.5 or newer.

```bash
cd nametag-app
npm start            # http://localhost:4321
```

Optional demo data to look around with:

```bash
npm run seed         # add --fresh to wipe existing rows first
```

Tests:

```bash
npm test
```

## What it does

- **Customers** — searchable list (name, company, email), with contact
  details and notes. Search hits name, company and email at once.
- **Tag orders** — each customer holds their tag history: text lines, plate
  size, font, plate and text colour, quantity, price, due date, notes.
- **Live preview** — the tag redraws as you type, sized in real millimetres.
- **SVG export** — download any tag as an SVG with true `mm` dimensions, so
  it drops into CAD or a slicer at the right size and extrudes to a plate.
- **Print queue** — every open tag across all customers, sorted by status
  and due date, with inline status changes (new → printing → done → shipped).
- **Running totals** — customers, queued tags, tags to print, open value.

## Plate sizes

| Size   | Dimensions |
| ------ | ---------- |
| small  | 60 × 20 mm |
| medium | 75 × 25 mm |
| large  | 90 × 30 mm |

Type is capped by plate height and then shrunk to fit the printable width,
so long names stay inside the border.

## Layout

```
nametag-app/
├── server.js        # HTTP server, JSON API, static files
├── db.js            # SQLite schema and queries
├── seed.js          # demo data
├── test.js          # API tests
└── public/
    ├── index.html
    ├── styles.css
    └── app.js       # UI + SVG tag renderer
```

## Database

SQLite, written to `data/nametags.db` (git-ignored, created on first run).
Point `NAMETAG_DB` at another path to use a different file.

```sql
customers(id, name, email, phone, company, notes, created_at)
orders(id, customer_id → customers.id, line1, line2, font, color, plate,
       size, quantity, status, price_cents, due_date, notes, created_at)
```

Deleting a customer cascades to their orders. Money is stored as integer
cents. All queries use prepared statements.

Back it up by copying `data/nametags.db` (stop the server first, or copy
the `-wal` file alongside it).

## API

| Method            | Path                                   | Purpose                              |
| ----------------- | -------------------------------------- | ------------------------------------ |
| `GET`             | `/api/customers?q=`                    | list / search customers              |
| `GET`             | `/api/customers/:id`                   | one customer, with their orders      |
| `POST`            | `/api/customers`                       | create (`name` required)             |
| `PUT` / `PATCH`   | `/api/customers/:id`                   | update                               |
| `DELETE`          | `/api/customers/:id`                   | delete, cascading to orders          |
| `GET`             | `/api/orders?customer_id=&status=&q=`  | list / filter tag orders             |
| `GET`             | `/api/orders/:id`                      | one order                            |
| `POST`            | `/api/orders`                          | create (`customer_id`, `line1`)      |
| `PUT` / `PATCH`   | `/api/orders/:id`                      | update, e.g. `{"status":"printing"}` |
| `DELETE`          | `/api/orders/:id`                      | delete                               |
| `GET`             | `/api/stats`                           | dashboard counters                   |

## A note on deployment

This runs on your own machine with no authentication — anyone who can reach
the port can read and edit customer data. Keep it on localhost or a trusted
LAN. Putting it on the public internet would need auth, HTTPS and a review
of what customer data you store first.
