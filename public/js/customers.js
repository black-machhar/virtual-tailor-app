// Customers: the measurement data book. Search by name or phone, add / edit measurements, print one page, link to designs.
(function () {
  'use strict';
  const { $, esc } = VT;

  // The shop's own measurement words. To rename a label, change it here (and in print.js).
  const SHIRT = [['length', 'Length'], ['chest', 'Chest'], ['pet', 'Pet (stomach)'], ['sit', 'Sit'], ['shoulder', 'Shoulder'], ['bai', 'Bai (sleeve)'], ['coller', 'Coller (collar)'], ['front', 'Front']];
  const PANT = [['kamar', 'Kamar (waist)'], ['sit', 'Sit'], ['length', 'Length'], ['moli', 'Moli'], ['ghutan', 'Ghutan (knee)'], ['galo', 'Galo'], ['jhang', 'Jhang (thigh)']];
  const fullName = c => [c.name, c.surname].filter(Boolean).join(' ');
  const send = (method, url, body) => VT.api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const unitName = u => (u === 'cm' ? 'cm' : 'inches');
  VT.customerName = fullName;
  let query = '';

  // ---------- one row of the list ----------
  const row = (c, tag) => '<' + tag + ' class="crow" ' + (tag === 'a' ? 'href="#/customer/' + esc(c.code) + '"' : 'type="button" data-code="' + esc(c.code) + '"') + '>' +
    '<div class="cn"><b>' + esc(fullName(c)) + '</b><span class="muted">' + esc(c.phone || 'no phone') + '</span></div>' +
    '<div class="cm"><span class="code">' + esc(c.code) + '</span>' +
    (c.hasShirt ? '<span class="badge">Shirt</span>' : '') + (c.hasPant ? '<span class="badge">Trouser</span>' : '') + '</div></' + tag + '>';

  // ---------- list page ----------
  VT.views.customers = async function (root, _arg, params) {
    if (params && params.q !== undefined) query = params.q;
    root.innerHTML =
      '<div class="page-head"><div class="grow"><h1>Customers</h1><div class="muted" id="cCount"></div></div><button class="btn accent" id="cAdd">+ Add customer</button></div>' +
      '<div class="toolbar"><input id="cQ" type="search" placeholder="Search by name or phone number..." value="' + esc(query) + '" autocomplete="off" aria-label="Search customers"></div>' +
      '<div id="cList" class="clist"></div>';
    let timer = null, seq = 0;
    async function load() {
      const my = ++seq;
      const list = await VT.api('/customers?q=' + encodeURIComponent(query));
      if (my !== seq) return;
      $('#cCount').textContent = list.length + ' customer' + (list.length === 1 ? '' : 's') + (query ? ' found' : '');
      $('#cList').innerHTML = list.length ? list.map(c => row(c, 'a')).join('')
        : '<div class="empty">' + (query ? 'No customer matches "' + esc(query) + '". <a href="#" id="cAdd2">Add as a new customer</a>' : 'No customers yet. Press <b>+ Add customer</b> to write the first measurements.') + '</div>';
      const a2 = $('#cAdd2'); if (a2) a2.onclick = e => { e.preventDefault(); openForm(null, saved => VT.go('#/customer/' + saved.code), /^[\d+\-() ]+$/.test(query) ? { phone: query } : { name: query }); };
    }
    $('#cQ').oninput = e => { query = e.target.value; clearTimeout(timer); timer = setTimeout(() => load().catch(VT.fail), 150); };
    $('#cAdd').onclick = () => openForm(null, saved => VT.go('#/customer/' + saved.code));
    await load();
  };

  // ---------- detail page ----------
  const mTable = (title, defs, m, unit) =>
    '<div class="card"><h2>' + title + ' <span class="muted" style="font-weight:400;font-size:13px">(' + unitName(unit) + ')</span></h2><div class="mgrid">' +
    defs.map(([k, label]) => '<div class="mcell"><span>' + esc(label) + '</span><b>' + (m && m[k] ? esc(m[k]) : '<i class="muted">-</i>') + '</b></div>').join('') + '</div>' +
    (m && m.text ? '<h3>Notes</h3><div style="white-space:pre-wrap">' + esc(m.text) + '</div>' : '') + '</div>';

  VT.views.customer = async function (root, code) {
    const c = await VT.api('/customers/' + encodeURIComponent(code));
    const designs = await VT.api('/designs?customer=' + encodeURIComponent(c.code));
    root.innerHTML =
      '<div class="page-head"><div class="grow"><h1>' + esc(fullName(c)) + '</h1><a href="#/customers">&larr; All customers</a></div>' +
      '<a class="btn primary" target="_blank" href="/print.html?customer=' + encodeURIComponent(c.code) + '&base=' + encodeURIComponent(VT.qrBase()) + '">Print measurements</a>' +
      '<a class="btn accent" href="#/studio?c=' + encodeURIComponent(c.code) + '">New design</a>' +
      '<button class="btn" id="cEdit">Edit</button><button class="btn danger" id="cDel">Delete</button></div>' +
      '<div class="card" style="margin-bottom:12px"><dl class="kv"><dt>Customer ID</dt><dd class="code">' + esc(c.code) + '</dd><dt>Phone</dt><dd>' +
      (c.phone ? '<a href="tel:' + esc(c.phone) + '">' + esc(c.phone) + '</a>' : '-') + '</dd>' +
      (c.notes ? '<dt>Notes</dt><dd style="white-space:pre-wrap">' + esc(c.notes) + '</dd>' : '') +
      (c.legacyNo ? '<dt>Old register no.</dt><dd>' + esc(c.legacyNo) + '</dd>' : '') +
      '<dt>Last updated</dt><dd>' + esc(VT.fmtDate(c.updatedAt)) + '</dd></dl></div>' +
      '<div class="mcols">' + mTable('Shirt measurements', SHIRT, c.shirt, c.unit) + mTable('Trouser measurements', PANT, c.pant, c.unit) + '</div>' +
      '<h2 style="margin-top:18px">Designs for this customer</h2>' +
      (designs.length ? '<table class="list"><thead><tr><th></th><th>ID</th><th>Date</th><th>Shirt</th><th>Trouser</th><th>Status</th></tr></thead><tbody>' +
        designs.map(d => '<tr data-id="' + esc(d.id) + '" style="cursor:pointer"><td>' + (d.imageUrl ? '<img class="th" loading="lazy" src="' + esc(d.imageUrl) + '" alt="">' : '') + '</td><td class="code">' + esc(d.id) + '</td><td>' + esc(VT.fmtDate(d.createdAt)) + '</td>' +
          '<td><span class="code">' + esc(d.shirt.code) + '</span></td><td><span class="code">' + esc(d.trouser.code) + '</span></td><td>' + VT.badge(d.status) + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="muted">No designs yet. Press <b>New design</b> to choose fabrics for this customer.</div>');
    $('#cEdit').onclick = () => openForm(c, () => VT.route());
    $('#cDel').onclick = async () => {
      if (!(await VT.confirm('Delete ' + fullName(c) + ' (' + c.code + ') and all their measurements? Saved designs are kept. This cannot be undone.', 'Delete', true))) return;
      try { await VT.api('/customers/' + encodeURIComponent(c.code), { method: 'DELETE' }); VT.toast('Deleted'); VT.go('#/customers'); } catch (e) { VT.fail(e); }
    };
    root.querySelectorAll('tr[data-id]').forEach(tr => { tr.onclick = () => VT.go('#/design/' + tr.dataset.id); });
  };

  // ---------- add / edit form ----------
  function openForm(c, done, preset) {
    const f = c || Object.assign({ name: '', surname: '', phone: '', unit: localStorage.getItem('vt_unit') || 'in', notes: '', shirt: {}, pant: {} }, preset || {});
    const inputs = (g, defs) => defs.map(([k, label]) =>
      '<div><label class="field">' + esc(label) + '</label><input type="text" data-g="' + g + '" data-k="' + k + '" maxlength="25" autocomplete="off" value="' + esc((f[g] || {})[k] || '') + '"></div>').join('');
    const m = VT.modal(
      '<h2>' + (c ? 'Edit ' + esc(c.code) : 'Add customer') + '</h2>' +
      '<div class="cols3"><div><label class="field">Name *</label><input id="cfName" type="text" maxlength="100" value="' + esc(f.name) + '"></div>' +
      '<div><label class="field">Surname</label><input id="cfSur" type="text" maxlength="100" value="' + esc(f.surname) + '"></div>' +
      '<div><label class="field">Phone number</label><input id="cfPhone" type="tel" maxlength="20" value="' + esc(f.phone) + '"></div></div>' +
      '<div class="row" style="margin-top:6px"><label class="field" style="margin:0">Measured in</label><select id="cfUnit" style="width:auto"><option value="in"' + (f.unit !== 'cm' ? ' selected' : '') + '>inches</option><option value="cm"' + (f.unit === 'cm' ? ' selected' : '') + '>cm</option></select></div>' +
      '<h3>Shirt</h3><div class="mform">' + inputs('shirt', SHIRT) + '</div>' +
      '<label class="field">Shirt notes</label><textarea data-g="shirt" data-k="text" maxlength="255" style="min-height:48px">' + esc((f.shirt || {}).text || '') + '</textarea>' +
      '<h3>Trouser</h3><div class="mform">' + inputs('pant', PANT) + '</div>' +
      '<label class="field">Trouser notes</label><textarea data-g="pant" data-k="text" maxlength="255" style="min-height:48px">' + esc((f.pant || {}).text || '') + '</textarea>' +
      '<label class="field">Other notes</label><textarea id="cfNotes" maxlength="500" style="min-height:48px">' + esc(f.notes) + '</textarea>' +
      '<p class="error" id="cfErr"></p>' +
      '<div class="foot"><button class="btn" data-cancel>Cancel</button><button class="btn primary" data-save>Save</button></div>', { cls: 'wide', sticky: true });
    const el = m.el, q = s => el.querySelector(s);
    if (!c) setTimeout(() => q('#cfName').focus(), 50);
    q('[data-cancel]').onclick = m.close;
    q('[data-save]').onclick = async () => {
      const body = { name: q('#cfName').value, surname: q('#cfSur').value, phone: q('#cfPhone').value, unit: q('#cfUnit').value, notes: q('#cfNotes').value, shirt: {}, pant: {} };
      el.querySelectorAll('[data-g]').forEach(i => { body[i.dataset.g][i.dataset.k] = i.value; });
      if (!body.name.trim()) { q('#cfErr').textContent = 'Please enter the name.'; q('#cfName').focus(); return; }
      q('[data-save]').disabled = true;
      try {
        const saved = c ? await send('PUT', '/customers/' + encodeURIComponent(c.code), body) : await send('POST', '/customers', body);
        localStorage.setItem('vt_unit', body.unit);
        m.close(); VT.toast('Saved ' + saved.code); done(saved);
      } catch (e) { q('#cfErr').textContent = e.message; q('[data-save]').disabled = false; }
    };
  }

  // ---------- choose a customer (used by the Studio) ----------
  VT.pickCustomer = function (cb) {
    const m = VT.modal('<h2>Choose customer</h2><input id="pcQ" type="search" placeholder="Search by name or phone number..." autocomplete="off"><div id="pcList" class="clist" style="margin-top:10px"></div>' +
      '<div class="foot"><a class="btn" href="#/customers" data-close>Open customer book</a><button class="btn" data-close>Close</button></div>');
    m.el.querySelectorAll('[data-close]').forEach(b => { b.addEventListener('click', m.close); });
    let timer = null, list = [];
    async function load() {
      list = await VT.api('/customers?q=' + encodeURIComponent(m.el.querySelector('#pcQ').value));
      m.el.querySelector('#pcList').innerHTML = list.length ? list.slice(0, 60).map(c => row(c, 'button')).join('') : '<div class="empty">No match. Add the customer in the Customers page first.</div>';
    }
    m.el.querySelector('#pcQ').oninput = () => { clearTimeout(timer); timer = setTimeout(() => load().catch(VT.fail), 150); };
    m.el.querySelector('#pcList').onclick = e => { const b = e.target.closest('[data-code]'); if (!b) return; const c = list.find(x => x.code === b.dataset.code); m.close(); if (c) cb(c); };
    load().catch(VT.fail); setTimeout(() => m.el.querySelector('#pcQ').focus(), 50);
  };

  // ---------- import from the old register (CSV) ----------
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let r = [], cur = '', inq = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inq) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inq = false; } else cur += ch; }
      else if (ch === '"') inq = true;
      else if (ch === delim) { r.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; r.push(cur); cur = ''; if (r.some(x => x.trim() !== '')) rows.push(r); r = []; }
      else cur += ch;
    }
    r.push(cur); if (r.some(x => x.trim() !== '')) rows.push(r);
    if (rows.length < 2) return [];
    const head = rows[0].map(h => h.trim().toLowerCase());
    return rows.slice(1).map(cells => Object.fromEntries(head.map((h, i) => [h, (cells[i] || '').trim()])));
  }

  VT.tools = VT.tools || {};
  VT.tools.importCustomers = function (done) {
    const m = VT.modal('<h2>Import customers from the old register</h2>' +
      '<p class="muted">Export the old table (named <b>data</b>) as a <b>CSV</b> file with the column names in the first row (Name, Surname, PhoneNo, Kamar, Sit, Length, Moli, Ghutan, Galo, Jhang, Length_s, Chest_s, Pet_s, Sit_s, shoulder_s, Bai_s, Coller_s, Front_s, Text_s, Text_p). In phpMyAdmin use Export, format CSV. Customers already in the book (same name, surname and phone) are skipped, so it is safe to import twice.</p>' +
      '<input id="icFile" type="file" accept=".csv,text/csv,text/plain"><div id="icInfo" style="margin-top:10px"></div><p class="error" id="icErr"></p>' +
      '<div class="foot"><button class="btn" data-close>Close</button><button class="btn primary hidden" data-go>Import</button></div>', { sticky: true });
    const q = s => m.el.querySelector(s); let rows = [];
    q('[data-close]').onclick = () => { m.close(); if (done) done(); };
    q('#icFile').onchange = async e => {
      q('#icErr').textContent = ''; q('[data-go]').classList.add('hidden'); q('#icInfo').textContent = '';
      const file = e.target.files[0]; if (!file) return;
      try {
        rows = parseCSV(await file.text());
        if (!rows.length) throw new Error('No rows found. Is it a CSV file with the column names in the first row?');
        if (!('name' in rows[0])) throw new Error('There is no "Name" column in the first row.');
        q('#icInfo').innerHTML = '<b>' + rows.length + '</b> row(s) found. First: ' + esc(rows[0].name + ' ' + (rows[0].surname || '') + ' ' + (rows[0].phoneno || '')) + '.';
        q('[data-go]').classList.remove('hidden');
      } catch (err) { q('#icErr').textContent = err.message; }
    };
    q('[data-go]').onclick = async () => {
      q('[data-go]').disabled = true;
      try {
        let added = 0; const skipped = [];
        for (let i = 0; i < rows.length; i += 400) {          // in batches, so a long list is never rejected as too big
          const r = await send('POST', '/customers/import', { items: rows.slice(i, i + 400) });
          added += r.added; r.skipped.forEach(s => skipped.push({ row: s.row + i, reason: s.reason }));
        }
        q('#icInfo').innerHTML = '<b>Done.</b> ' + added + ' customer(s) added, ' + skipped.length + ' skipped.' +
          (skipped.length ? '<ul style="max-height:140px;overflow:auto">' + skipped.slice(0, 50).map(s => '<li>Row ' + s.row + ': ' + esc(s.reason) + '</li>').join('') + '</ul>' : '');
        q('[data-go]').classList.add('hidden');
      } catch (err) { q('#icErr').textContent = err.message; q('[data-go]').disabled = false; }
    };
  };
})();
