// Saved designs: list and detail page.
(function () {
  'use strict';
  const { $, esc } = VT;
  const flt = { q: '', status: '' };

  VT.views.designs = async function (root) {
    root.innerHTML =
      '<div class="page-head"><div class="grow"><h1>Saved designs</h1><div class="muted" id="dCount"></div></div><a class="btn accent" href="#/studio">+ New design</a></div>' +
      '<div class="toolbar"><input id="dQ" type="search" placeholder="Search customer, phone, ID, fabric..." value="' + esc(flt.q) + '">' +
      '<select id="dStatus"><option value="">All statuses</option>' + (VT.state.health.statuses || []).map(s => '<option>' + esc(s) + '</option>').join('') + '</select></div>' +
      '<div id="dList"></div>';
    $('#dStatus').value = flt.status;
    let timer = null;
    async function load() {
      const qs = new URLSearchParams(); if (flt.q) qs.set('q', flt.q); if (flt.status) qs.set('status', flt.status);
      const list = await VT.api('/designs?' + qs);
      $('#dCount').textContent = list.length + ' design' + (list.length === 1 ? '' : 's');
      $('#dList').innerHTML = list.length ?
        '<table class="list"><thead><tr><th></th><th>ID</th><th>Date</th><th>Customer</th><th>Shirt</th><th>Trouser</th><th>Status</th></tr></thead><tbody>' +
        list.map(d => '<tr data-id="' + esc(d.id) + '" style="cursor:pointer"><td>' + (d.imageUrl ? '<img class="th" loading="lazy" src="' + esc(d.imageUrl) + '" alt="">' : '') + '</td>' +
          '<td class="code">' + esc(d.id) + '</td><td>' + esc(VT.fmtDate(d.createdAt)) + '</td>' +
          '<td>' + esc(d.customerName || '-') + '<div class="muted">' + esc(d.phone || '') + '</div></td>' +
          '<td>' + VT.chip(d.shirt.hex) + ' <span class="code">' + esc(d.shirt.code) + '</span><div class="muted">' + esc(d.shirt.name) + '</div></td>' +
          '<td>' + VT.chip(d.trouser.hex) + ' <span class="code">' + esc(d.trouser.code) + '</span><div class="muted">' + esc(d.trouser.name) + '</div></td>' +
          '<td>' + VT.badge(d.status) + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="empty">No designs yet. Make one in the <a href="#/studio">Studio</a> and press Save.</div>';
      $('#dList').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) VT.go('#/design/' + tr.dataset.id); };
    }
    $('#dQ').oninput = e => { flt.q = e.target.value; clearTimeout(timer); timer = setTimeout(() => load().catch(VT.fail), 200); };
    $('#dStatus').onchange = e => { flt.status = e.target.value; load().catch(VT.fail); };
    await load();
  };

  VT.views.design = async function (root, id) {
    const d = await VT.api('/designs/' + encodeURIComponent(id));
    await VT.loadFabrics();
    const fab = (snap, label) => {
      const f = VT.fabric(snap.code);
      return '<div class="pickline">' + (f ? '<a href="#/fabric/' + esc(f.code) + '"><img src="' + esc(f.thumbUrl) + '" alt="" style="width:54px;height:54px;object-fit:cover;border-radius:6px"></a>' : '') +
        '<div><div class="muted">' + label + '</div><a class="code" href="#/fabric/' + esc(snap.code) + '">' + esc(snap.code) + '</a> ' + esc(snap.name) + '<div class="muted">' + VT.chip(snap.hex) + ' ' + esc(snap.composition || snap.hex || '') + '</div></div></div>';
    };
    root.innerHTML =
      '<div class="page-head"><div class="grow"><h1><span class="code">' + esc(d.id) + '</span> ' + VT.badge(d.status) + '</h1><a href="#/designs">&larr; All designs</a></div>' +
      '<button class="btn accent" id="gOpen">Open in studio</button><button class="btn" id="gDl">Download image</button>' +
      '<a class="btn" target="_blank" href="/print.html?design=' + encodeURIComponent(d.id) + '&base=' + encodeURIComponent(VT.qrBase()) + '">Print job sheet</a><button class="btn danger" id="gDel">Delete</button></div>' +
      '<div class="detail"><div>' + (d.imageUrl ? '<a href="' + esc(d.imageUrl) + '" target="_blank"><img class="big" src="' + esc(d.imageUrl) + '" alt="Design preview"></a>' : '<div class="empty">No image</div>') + '</div>' +
      '<div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div style="flex:1">' + fab(d.shirt, 'Shirt') + fab(d.trouser, 'Trouser') + '</div>' +
      '<div style="text-align:center"><img class="qr" src="' + VT.qrSrc('/design/' + d.id) + '" alt="QR"><div class="help">Scan to open</div></div></div>' +
      '<h3>Customer</h3>' + (d.customerCode ? '<div class="help">In the customer book: <a href="#/customer/' + esc(d.customerCode) + '">' + esc(d.customerCode) + ' (measurements)</a></div>' : '') + '<div class="cols2"><div><label class="field" for="gName">Name</label><input id="gName" type="text" maxlength="80" value="' + esc(d.customerName) + '"></div>' +
      '<div><label class="field" for="gPhone">Phone</label><input id="gPhone" type="tel" maxlength="30" value="' + esc(d.phone) + '"></div></div>' +
      '<label class="field" for="gNotes">Notes</label><textarea id="gNotes" maxlength="1000">' + esc(d.notes) + '</textarea>' +
      '<label class="field" for="gStatus">Status</label><select id="gStatus">' + VT.state.health.statuses.map(s => '<option' + (s === d.status ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select>' +
      '<div class="row" style="margin-top:12px"><button class="btn primary" id="gSave">Save changes</button></div>' +
      '<p class="help">Created ' + esc(VT.fmtDate(d.createdAt)) + (d.updatedAt !== d.createdAt ? ' &middot; updated ' + esc(VT.fmtDate(d.updatedAt)) : '') + '</p></div></div>';

    $('#gOpen').onclick = () => VT.go('#/studio?d=' + encodeURIComponent(d.id));
    $('#gDl').onclick = () => {
      const a = document.createElement('a'); a.href = d.imageUrl;
      a.download = [d.id, d.shirt.code, d.trouser.code, VT.safeName(d.customerName)].filter(Boolean).join('_') + '.jpg'; a.click();
    };
    $('#gSave').onclick = async () => {
      const fd = new FormData();
      fd.append('customerName', $('#gName').value); fd.append('phone', $('#gPhone').value);
      fd.append('notes', $('#gNotes').value); fd.append('status', $('#gStatus').value);
      try { await VT.api('/designs/' + encodeURIComponent(d.id), { method: 'PUT', body: fd }); VT.toast('Saved'); VT.route(); } catch (e) { VT.fail(e); }
    };
    $('#gDel').onclick = async () => {
      if (!await VT.confirm('Delete design ' + d.id + ' permanently?', 'Delete', true)) return;
      try { await VT.api('/designs/' + encodeURIComponent(d.id), { method: 'DELETE' }); VT.toast('Deleted ' + d.id); VT.go('#/designs'); } catch (e) { VT.fail(e); }
    };
  };
})();
