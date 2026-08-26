'use strict';

/* ── tiny helpers ─────────────────────────────────────────────── */

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
const money = (cents) => '$' + (Number(cents || 0) / 100).toFixed(2);

async function api(path, options = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'content-type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `request failed (${res.status})`);
  return data;
}

const debounce = (fn, ms = 200) => {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
};

/* ── name tag rendering ───────────────────────────────────────── */

// physical plate sizes in millimetres
const SIZES = {
  small: { w: 60, h: 20 },
  medium: { w: 75, h: 25 },
  large: { w: 90, h: 30 },
};

const FONTS = {
  sans: 'Helvetica, Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, Menlo, monospace',
  script: '"Brush Script MT", "Segoe Script", cursive',
};

const PLATE_COLORS = ['#e8e4dc', '#1c1c1c', '#f2f2f2', '#c8a95e', '#2f5d50', '#7a2f2f'];
const TEXT_COLORS = ['#111111', '#ffffff', '#b3552b', '#c8a95e', '#2f5d50', '#20406b'];

/**
 * Build the SVG for a tag. Units are millimetres so the export drops
 * straight into CAD or a slicer at true size.
 */
function tagSvg(tag, { pxPerMm = 0, forExport = false } = {}) {
  const { w, h } = SIZES[tag.size] || SIZES.medium;
  const line1 = String(tag.line1 || '').trim();
  const line2 = String(tag.line2 || '').trim();
  const font = FONTS[tag.font] || FONTS.sans;
  const ink = tag.color || '#111111';
  const plate = tag.plate || '#e8e4dc';

  // scale type to the plate: cap by height, then shrink until the line
  // fits the printable width so long names never run off the edge
  const usable = w - w * 0.09 * 2;
  const fit = (text, cap) =>
    Math.max(h * 0.12, Math.min(cap, usable / (Math.max(text.length, 1) * 0.56)));
  const base = line2 ? h * 0.34 : h * 0.44;
  const size1 = fit(line1, base);
  const size2 = line2 ? fit(line2, size1 * 0.6) : 0;
  const y1 = line2 ? h * 0.46 : h * 0.62;
  const y2 = h * 0.78;

  const dims = forExport
    ? `width="${w}mm" height="${h}mm"`
    : `width="${(w * pxPerMm).toFixed(0)}" height="${(h * pxPerMm).toFixed(0)}"`;

  return `<svg xmlns="http://www.w3.org/2000/svg" ${dims} viewBox="0 0 ${w} ${h}">
  <rect x="0" y="0" width="${w}" height="${h}" rx="${(h * 0.16).toFixed(2)}" fill="${esc(plate)}"/>
  <rect x="1.2" y="1.2" width="${w - 2.4}" height="${h - 2.4}" rx="${(h * 0.12).toFixed(2)}"
        fill="none" stroke="${esc(ink)}" stroke-width="0.4" opacity="0.55"/>
  <text x="${w / 2}" y="${y1.toFixed(2)}" text-anchor="middle" fill="${esc(ink)}"
        font-family='${font}' font-size="${size1.toFixed(2)}" font-weight="600">${esc(line1)}</text>
  ${
    line2
      ? `<text x="${w / 2}" y="${y2.toFixed(2)}" text-anchor="middle" fill="${esc(ink)}"
        font-family='${font}' font-size="${size2.toFixed(2)}" opacity="0.8">${esc(line2)}</text>`
      : ''
  }
</svg>`;
}

function downloadSvg(tag) {
  const name = (tag.line1 || 'nametag').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const blob = new Blob([tagSvg(tag, { forExport: true })], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${tag.size || 'medium'}.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ── app state ────────────────────────────────────────────────── */

const state = {
  customers: [],
  selectedId: null,
  detail: null,
  draft: null, // the tag being composed
};

const blankDraft = (customer) => ({
  line1: customer ? customer.name : '',
  line2: customer && customer.company ? customer.company : '',
  font: 'sans',
  color: '#111111',
  plate: '#e8e4dc',
  size: 'medium',
  quantity: 1,
  price_dollars: '12.00',
  due_date: '',
  notes: '',
});

/* ── stats ────────────────────────────────────────────────────── */

async function renderStats() {
  const s = await api('/stats');
  $('#stats').innerHTML = `
    <div class="stat"><b>${s.customers}</b>customers</div>
    <div class="stat"><b>${s.queued}</b>queued</div>
    <div class="stat"><b>${s.printing}</b>printing</div>
    <div class="stat"><b>${s.tags_to_print}</b>tags to print</div>
    <div class="stat"><b>${money(s.open_value_cents)}</b>open value</div>`;
}

/* ── customer list ────────────────────────────────────────────── */

async function loadCustomers(q = '') {
  state.customers = await api('/customers' + (q ? `?q=${encodeURIComponent(q)}` : ''));
  const list = $('#customer-list');
  if (!state.customers.length) {
    list.innerHTML = `<li class="empty" style="cursor:default">No customers${q ? ' match that search' : ' yet'}.</li>`;
    return;
  }
  list.innerHTML = state.customers
    .map(
      (c) => `<li data-id="${c.id}" class="${c.id === state.selectedId ? 'is-active' : ''}">
        <span>
          <span class="nm">${esc(c.name)}</span>
          ${c.company ? `<br><span class="sub">${esc(c.company)}</span>` : ''}
        </span>
        <span class="count">${c.order_count}</span>
      </li>`
    )
    .join('');
}

/* ── customer detail ──────────────────────────────────────────── */

async function selectCustomer(id) {
  state.selectedId = id;
  state.detail = await api(`/customers/${id}`);
  state.draft = blankDraft(state.detail);
  renderDetail();
  document.querySelectorAll('#customer-list li').forEach((li) =>
    li.classList.toggle('is-active', Number(li.dataset.id) === id)
  );
}

function orderRow(o) {
  return `<div class="order" data-order="${o.id}">
    ${tagSvg(o, { pxPerMm: 1.15 }).replace('<svg ', '<svg class="tag-thumb" ')}
    <div class="txt">
      <b>${esc(o.line1)}</b>${o.line2 ? ` <span class="sub">· ${esc(o.line2)}</span>` : ''}
      <div class="sub">${esc(o.size)} · ${esc(o.font)} · ${money(o.price_cents)} ea${
        o.due_date ? ` · due ${esc(o.due_date)}` : ''
      }</div>
    </div>
    <span class="qty">×${o.quantity}</span>
    <span style="display:flex;gap:10px;align-items:center">
      <select class="status" data-status="${esc(o.status)}" data-act="status">
        ${['new', 'printing', 'done', 'shipped']
          .map((s) => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${s}</option>`)
          .join('')}
      </select>
      <button class="link" data-act="svg">SVG</button>
      <button class="link danger" data-act="del">delete</button>
    </span>
  </div>`;
}

function renderDetail() {
  const c = state.detail;
  const d = state.draft;
  $('#detail').innerHTML = `
    <div class="detail-head">
      <div>
        <h2>${esc(c.name)}</h2>
        <div class="meta">
          ${[c.company, c.email, c.phone].filter(Boolean).map(esc).join(' · ') || 'No contact details yet'}
        </div>
      </div>
      <div class="actions">
        <button class="btn-ghost btn" id="edit-customer">Edit</button>
        <button class="btn btn-ghost btn-danger" id="delete-customer">Delete</button>
      </div>
    </div>
    ${c.notes ? `<p class="sub" style="color:var(--muted);font-size:13px">${esc(c.notes)}</p>` : ''}

    <h3>Tag orders (${c.orders.length})</h3>
    ${c.orders.length ? c.orders.map(orderRow).join('') : '<p class="empty">No tags ordered yet.</p>'}

    <hr>
    <h3>New name tag</h3>
    <div class="composer">
      <div>
        <div class="row">
          <div class="field"><label>Line 1</label><input data-k="line1" value="${esc(d.line1)}"></div>
          <div class="field"><label>Line 2 (optional)</label><input data-k="line2" value="${esc(d.line2)}"></div>
        </div>
        <div class="row-3">
          <div class="field"><label>Size</label>
            <select data-k="size">${Object.keys(SIZES)
              .map(
                (s) =>
                  `<option value="${s}" ${s === d.size ? 'selected' : ''}>${s} — ${SIZES[s].w}×${SIZES[s].h}mm</option>`
              )
              .join('')}</select>
          </div>
          <div class="field"><label>Font</label>
            <select data-k="font">${Object.keys(FONTS)
              .map((f) => `<option value="${f}" ${f === d.font ? 'selected' : ''}>${f}</option>`)
              .join('')}</select>
          </div>
          <div class="field"><label>Quantity</label>
            <input type="number" min="1" data-k="quantity" value="${d.quantity}"></div>
        </div>
        <div class="row">
          <div class="field"><label>Plate colour</label>
            <div class="swatches">${PLATE_COLORS.map(
              (col) =>
                `<button class="swatch ${col === d.plate ? 'is-active' : ''}" data-plate="${col}"
                         style="background:${col}" title="${col}"></button>`
            ).join('')}</div>
          </div>
          <div class="field"><label>Text colour</label>
            <div class="swatches">${TEXT_COLORS.map(
              (col) =>
                `<button class="swatch ${col === d.color ? 'is-active' : ''}" data-color="${col}"
                         style="background:${col}" title="${col}"></button>`
            ).join('')}</div>
          </div>
        </div>
        <div class="row-3">
          <div class="field"><label>Price each ($)</label>
            <input data-k="price_dollars" value="${esc(d.price_dollars)}"></div>
          <div class="field"><label>Due date</label>
            <input type="date" data-k="due_date" value="${esc(d.due_date)}"></div>
          <div class="field"><label>Notes</label>
            <input data-k="notes" value="${esc(d.notes)}"></div>
        </div>
        <div class="actions">
          <button class="btn" id="add-order">Add to print queue</button>
          <button class="btn btn-ghost" id="download-draft">Download SVG</button>
        </div>
      </div>
      <div class="preview">
        ${tagSvg(d, { pxPerMm: 3 })}
        <div class="dims">${SIZES[d.size].w} × ${SIZES[d.size].h} mm</div>
      </div>
    </div>`;
}

function refreshPreview() {
  const d = state.draft;
  const preview = $('.preview');
  if (!preview) return;
  preview.innerHTML =
    tagSvg(d, { pxPerMm: 3 }) + `<div class="dims">${SIZES[d.size].w} × ${SIZES[d.size].h} mm</div>`;
}

/* ── queue view ───────────────────────────────────────────────── */

async function loadQueue() {
  const q = $('#queue-search').value.trim();
  const status = $('#queue-status').value;
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status) params.set('status', status);
  const list = await api('/orders' + (params.toString() ? `?${params}` : ''));
  $('#queue-list').innerHTML = list.length
    ? list
        .map(
          (o) => `<div class="queue-row" data-order="${o.id}">
            ${tagSvg(o, { pxPerMm: 1.15 }).replace('<svg ', '<svg class="tag-thumb" ')}
            <div class="txt">
              <b>${esc(o.line1)}</b>${o.line2 ? ` <span class="sub">· ${esc(o.line2)}</span>` : ''}
              <div class="sub">${esc(o.size)} · ${money(o.price_cents)} ea · total ${money(
                o.price_cents * o.quantity
              )}${o.due_date ? ` · due ${esc(o.due_date)}` : ''}</div>
            </div>
            <div class="sub">${esc(o.customer_name)}${
              o.customer_company ? `<br>${esc(o.customer_company)}` : ''
            }</div>
            <span class="qty">×${o.quantity}</span>
            <span style="display:flex;gap:10px;align-items:center">
              <select class="status" data-status="${esc(o.status)}" data-act="status">
                ${['new', 'printing', 'done', 'shipped']
                  .map((s) => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${s}</option>`)
                  .join('')}
              </select>
              <button class="link" data-act="svg">SVG</button>
            </span>
          </div>`
        )
        .join('')
    : '<p class="empty">Nothing in the queue.</p>';
}

/* ── customer form (create / edit) ────────────────────────────── */

function customerForm(existing) {
  const c = existing || { name: '', email: '', phone: '', company: '', notes: '' };
  $('#detail').innerHTML = `
    <h2 style="margin-top:0;font-size:20px">${existing ? 'Edit customer' : 'New customer'}</h2>
    <div class="row">
      <div class="field"><label>Name *</label><input id="f-name" value="${esc(c.name)}"></div>
      <div class="field"><label>Company</label><input id="f-company" value="${esc(c.company)}"></div>
    </div>
    <div class="row">
      <div class="field"><label>Email</label><input id="f-email" value="${esc(c.email)}"></div>
      <div class="field"><label>Phone</label><input id="f-phone" value="${esc(c.phone)}"></div>
    </div>
    <div class="field"><label>Notes</label><textarea id="f-notes">${esc(c.notes)}</textarea></div>
    <div class="actions">
      <button class="btn" id="save-customer">Save</button>
      <button class="btn btn-ghost" id="cancel-customer">Cancel</button>
    </div>`;
  $('#f-name').focus();

  $('#save-customer').onclick = async () => {
    const body = {
      name: $('#f-name').value.trim(),
      company: $('#f-company').value.trim(),
      email: $('#f-email').value.trim(),
      phone: $('#f-phone').value.trim(),
      notes: $('#f-notes').value.trim(),
    };
    if (!body.name) return alert('A name is required.');
    try {
      const saved = existing
        ? await api(`/customers/${existing.id}`, { method: 'PUT', body })
        : await api('/customers', { method: 'POST', body });
      await loadCustomers($('#search').value.trim());
      await selectCustomer(saved.id);
      renderStats();
    } catch (err) {
      alert(err.message);
    }
  };

  $('#cancel-customer').onclick = () =>
    existing ? renderDetail() : ($('#detail').innerHTML = '<p class="empty">Select a customer, or add one with <b>+</b>.</p>');
}

/* ── events ───────────────────────────────────────────────────── */

$('#customer-list').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (li) selectCustomer(Number(li.dataset.id));
});

$('#search').addEventListener('input', debounce((e) => loadCustomers(e.target.value.trim()), 180));
$('#new-customer').addEventListener('click', () => customerForm(null));

$('#queue-search').addEventListener('input', debounce(loadQueue, 180));
$('#queue-status').addEventListener('change', loadQueue);

document.querySelectorAll('.tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    const view = tab.dataset.view;
    $('#view-customers').hidden = view !== 'customers';
    $('#view-queue').hidden = view !== 'queue';
    if (view === 'queue') loadQueue();
  })
);

// detail pane: composer inputs, swatches, order actions
$('#detail').addEventListener('input', (e) => {
  const key = e.target.dataset.k;
  if (!key || !state.draft) return;
  state.draft[key] = e.target.value;
  if (['line1', 'line2', 'size', 'font'].includes(key)) refreshPreview();
});

$('#detail').addEventListener('change', async (e) => {
  const key = e.target.dataset.k;
  if (key && state.draft) {
    state.draft[key] = e.target.value;
    refreshPreview();
    return;
  }
  if (e.target.dataset.act === 'status') {
    const id = Number(e.target.closest('[data-order]').dataset.order);
    await api(`/orders/${id}`, { method: 'PATCH', body: { status: e.target.value } });
    e.target.dataset.status = e.target.value;
    renderStats();
  }
});

$('#detail').addEventListener('click', async (e) => {
  const swatch = e.target.closest('.swatch');
  if (swatch && state.draft) {
    const group = swatch.dataset.plate ? 'plate' : 'color';
    state.draft[group] = swatch.dataset.plate || swatch.dataset.color;
    swatch.parentElement
      .querySelectorAll('.swatch')
      .forEach((s) => s.classList.toggle('is-active', s === swatch));
    refreshPreview();
    return;
  }

  if (e.target.id === 'edit-customer') return customerForm(state.detail);

  if (e.target.id === 'delete-customer') {
    if (!confirm(`Delete ${state.detail.name} and all their tag orders?`)) return;
    await api(`/customers/${state.detail.id}`, { method: 'DELETE' });
    state.selectedId = null;
    state.detail = null;
    $('#detail').innerHTML = '<p class="empty">Select a customer, or add one with <b>+</b>.</p>';
    await loadCustomers($('#search').value.trim());
    return renderStats();
  }

  if (e.target.id === 'download-draft') return downloadSvg(state.draft);

  if (e.target.id === 'add-order') {
    const d = state.draft;
    if (!String(d.line1).trim()) return alert('Line 1 is required.');
    try {
      await api('/orders', {
        method: 'POST',
        body: {
          customer_id: state.detail.id,
          line1: d.line1,
          line2: d.line2,
          font: d.font,
          color: d.color,
          plate: d.plate,
          size: d.size,
          quantity: Number(d.quantity) || 1,
          price_cents: Math.round(parseFloat(d.price_dollars || '0') * 100),
          due_date: d.due_date,
          notes: d.notes,
        },
      });
      await selectCustomer(state.detail.id);
      await loadCustomers($('#search').value.trim());
      renderStats();
    } catch (err) {
      alert(err.message);
    }
    return;
  }

  const row = e.target.closest('[data-order]');
  if (!row) return;
  const id = Number(row.dataset.order);
  const order = state.detail.orders.find((o) => o.id === id);

  if (e.target.dataset.act === 'svg') return downloadSvg(order);
  if (e.target.dataset.act === 'del') {
    if (!confirm('Delete this tag order?')) return;
    await api(`/orders/${id}`, { method: 'DELETE' });
    await selectCustomer(state.detail.id);
    await loadCustomers($('#search').value.trim());
    renderStats();
  }
});

// queue pane: status changes + SVG export
$('#queue-list').addEventListener('change', async (e) => {
  if (e.target.dataset.act !== 'status') return;
  const id = Number(e.target.closest('[data-order]').dataset.order);
  await api(`/orders/${id}`, { method: 'PATCH', body: { status: e.target.value } });
  e.target.dataset.status = e.target.value;
  renderStats();
});

$('#queue-list').addEventListener('click', async (e) => {
  if (e.target.dataset.act !== 'svg') return;
  const id = Number(e.target.closest('[data-order]').dataset.order);
  downloadSvg(await api(`/orders/${id}`));
});

/* ── boot ─────────────────────────────────────────────────────── */

renderStats();
loadCustomers();
