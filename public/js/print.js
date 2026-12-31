// Print pages: fabric labels (?labels=SH-001,TR-002), the job sheet (?design=VT-...) and the measurement sheet (?customer=C-0001)
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const qs = new URLSearchParams(location.search);
  const base = (qs.get('base') || location.origin).replace(/\/+$/, '');
  const qr = p => '/api/qr?text=' + encodeURIComponent(base + '/#' + p);
  const out = document.getElementById('out'), info = document.getElementById('info');
  const get = async url => { const r = await fetch(url, { credentials: 'same-origin' }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status); return r.json(); };
  const chip = h => h ? '<span class="chip" style="background:' + esc(h) + '"></span> ' : '';
  const when = iso => new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });

  function waitImages() {
    return Promise.all(Array.from(document.images).map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
  }

  async function labels(codes) {
    const all = await get('/api/fabrics?archived=all');
    const list = codes.map(c => all.find(f => f.code === c)).filter(Boolean);
    info.textContent = list.length + ' label(s), 62 x 36 mm each. Print on sticky label paper or plain paper and cut on the dashed line.';
    out.innerHTML = '<div class="sheet">' + list.map(f =>
      '<div class="label"><img class="qr" src="' + qr('/fabric/' + f.code) + '" alt="">' +
      '<div class="t"><div class="c code">' + esc(f.code) + '</div><div class="n">' + esc(f.name) + '</div>' +
      '<div class="s">' + chip(f.hex) + esc(f.colorName || f.hex || '') + '<br>' + esc([f.composition, f.weightGsm ? f.weightGsm + ' gsm' : '', f.widthCm ? f.widthCm + ' cm' : ''].filter(Boolean).join(' / ')) + '</div></div></div>').join('') + '</div>';
  }

  async function job(id) {
    const [d, fabrics] = await Promise.all([get('/api/designs/' + encodeURIComponent(id)), get('/api/fabrics?archived=all')]);
    info.textContent = 'Job sheet ' + d.id;
    const fab = (s, label) => {
      const f = fabrics.find(x => x.code === s.code);
      return '<div class="fab">' + (f ? '<img src="' + esc(f.thumbUrl) + '" alt="">' : '') + '<div><div>' + label + '</div><div class="code">' + esc(s.code) + '</div><div>' + esc(s.name) + '</div>' +
        '<div>' + chip(s.hex) + esc(s.composition || s.hex || '') + '</div></div><img class="qr" style="margin-left:auto;width:16mm;height:16mm" src="' + qr('/fabric/' + s.code) + '" alt=""></div>';
    };
    out.innerHTML = '<div class="job"><div class="top"><div><h1>Order / job sheet</h1><div class="code" style="font-size:14pt">' + esc(d.id) + '</div><div>Date: ' + esc(when(d.createdAt)) + ' &nbsp; Status: ' + esc(d.status) + '</div></div>' +
      '<img class="qr" src="' + qr('/design/' + d.id) + '" alt=""></div>' +
      '<div class="grid"><div>' + (d.imageUrl ? '<img class="photo" src="' + esc(d.imageUrl) + '" alt="">' : '') + '</div><div>' +
      '<table><tr><td>Customer</td><td>' + esc(d.customerName || '') + '</td></tr><tr><td>Phone</td><td>' + esc(d.phone || '') + '</td></tr><tr><td>Notes</td><td style="white-space:pre-wrap">' + esc(d.notes || '') + '</td></tr></table>' +
      fab(d.shirt, 'Shirt fabric') + fab(d.trouser, 'Trouser fabric') +
      '<table><tr><td>Measurements</td><td style="height:34mm"></td></tr></table></div></div>' +
      '<div class="sign"><div>Customer signature</div><div>Tailor</div><div>Delivery date</div></div></div>';
    document.title = d.id + ' - job sheet';
  }

  // Measurement sheet: one A4 page. Labels are the shop's own measurement words (same list as in customers.js).
  const SHIRT = [['length', 'Length'], ['chest', 'Chest'], ['pet', 'Pet (stomach)'], ['sit', 'Sit'], ['shoulder', 'Shoulder'], ['bai', 'Bai (sleeve)'], ['coller', 'Coller (collar)'], ['front', 'Front']];
  const PANT = [['kamar', 'Kamar (waist)'], ['sit', 'Sit'], ['length', 'Length'], ['moli', 'Moli'], ['ghutan', 'Ghutan (knee)'], ['galo', 'Galo'], ['jhang', 'Jhang (thigh)']];
  async function customer(code) {
    const c = await get('/api/customers/' + encodeURIComponent(code));
    const name = [c.name, c.surname].filter(Boolean).join(' ');
    info.textContent = 'Measurement sheet for ' + name + ' (one A4 page)';
    const rows = (defs, m) => defs.map(([k, label]) => '<tr><td>' + esc(label) + '</td><td class="v">' + esc((m || {})[k] || '') + '</td></tr>').join('');
    const note = (title, text) => '<div class="nbox"><div class="nt">' + title + '</div><div class="nv">' + esc(text || '') + '</div></div>';
    out.innerHTML = '<div class="job mcard"><div class="top"><div><h1>Measurement sheet</h1><div class="code" style="font-size:14pt">' + esc(c.code) + '</div>' +
      '<div>Printed: ' + esc(when(new Date().toISOString())) + ' &nbsp; Last updated: ' + esc(when(c.updatedAt)) + '</div></div>' +
      '<img class="qr" src="' + qr('/customer/' + c.code) + '" alt=""></div>' +
      '<table class="who"><tr><td>Name</td><td class="v big">' + esc(name) + '</td><td>Phone</td><td class="v big">' + esc(c.phone || '') + '</td></tr></table>' +
      '<div class="unit">All measurements in <b>' + (c.unit === 'cm' ? 'cm' : 'inches') + '</b></div>' +
      '<div class="two"><div><h2>Shirt</h2><table class="m">' + rows(SHIRT, c.shirt) + '</table>' + note('Shirt notes', c.shirt && c.shirt.text) + '</div>' +
      '<div><h2>Trouser</h2><table class="m">' + rows(PANT, c.pant) + '</table>' + note('Trouser notes', c.pant && c.pant.text) + '</div></div>' +
      (c.notes ? note('Other notes', c.notes) : '') +
      '<div class="sign"><div>Tailor</div><div>Date</div></div></div>';
    document.title = c.code + ' - measurements';
  }

  (async function () {
    try {
      if (qs.get('labels')) await labels(qs.get('labels').split(',').map(s => s.trim().toUpperCase()).filter(Boolean));
      else if (qs.get('design')) await job(qs.get('design'));
      else if (qs.get('customer')) await customer(qs.get('customer'));
      else info.textContent = 'Nothing to print.';
      await waitImages();
    } catch (e) { info.textContent = 'Error: ' + e.message; }
  })();
})();
