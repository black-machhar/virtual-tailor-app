// Studio: choose a shirt and trouser fabric, see the preview on the model, save it as a design.
(function () {
  'use strict';
  const { $, esc } = VT;

  VT.views.studio = async function (root, _arg, params) {
    const st = VT.state;
    await VT.loadFabrics();
    const newAdj = () => ({ scale: 100, bright: 0, warm: 0, tint: 0, mirror: true });
    const mergeAdj = a => ({ shirt: Object.assign(newAdj(), a && a.shirt), trouser: Object.assign(newAdj(), a && a.trouser) });
    if (!st.adjust) st.adjust = mergeAdj();

    if (params.d) {                                  // open a saved design
      const d = await VT.api('/designs/' + encodeURIComponent(params.d));
      st.current = d;
      st.selected = { shirt: d.shirt.code, trouser: d.trouser.code };
      st.cust = { customerName: d.customerName || '', phone: d.phone || '', notes: d.notes || '', status: d.status || 'Draft', customerCode: d.customerCode || '' };
      st.adjust = mergeAdj(d.adjust);
    } else if (params.c && st.cust.customerCode !== params.c.toUpperCase()) {      // "New design" from a customer page
      try {
        const c = await VT.api('/customers/' + encodeURIComponent(params.c));
        st.current = null; st.cust = { customerName: VT.customerName(c), phone: c.phone || '', notes: '', status: 'Draft', customerCode: c.code };
      } catch (e) { VT.fail(e); }
    }
    // archived fabrics are hidden, except the ones used by the design that is open
    const keepCodes = st.current ? [st.current.shirt.code, st.current.trouser.code] : [];
    const active = cat => st.fabrics.filter(f => f.category === cat && (!f.archived || keepCodes.includes(f.code)));
    ['shirt', 'trouser'].forEach(cat => {            // pre-select the first fabric of each type if nothing valid is chosen
      const cur = VT.fabric(st.selected[cat]);
      if (!cur || !cur.hasPhoto || (cur.archived && !keepCodes.includes(cur.code))) st.selected[cat] = (active(cat).find(f => f.hasPhoto) || {}).code || null;
    });

    const picker = (cat, title) =>
      '<div class="picker" data-cat="' + cat + '"><h3>' + title + '</h3>' +
      '<input type="search" placeholder="Search ' + cat + ' fabrics..." data-q aria-label="Search ' + cat + ' fabrics"><div class="grid" data-grid></div>' + tuneBox(cat) + '</div>';
    const slider = (k, label, min, max) => '<label class="field">' + label + ' <b data-v="' + k + '"></b></label><input type="range" data-k="' + k + '" min="' + min + '" max="' + max + '" step="1">';
    function tuneBox(cat) {
      return '<details class="tune" data-tune="' + cat + '"><summary>Adjust ' + cat + ' pattern size and colour</summary>' +
        slider('scale', 'Pattern size', 20, 400) +
        '<p class="help">Smaller = pattern repeats more times. Bigger = fewer, larger repeats. 100% is the size from the fabric record.</p>' +
        '<div class="help" data-info style="margin:4px 0 8px"></div>' +
        '<label class="field">Repeat style</label><select data-k="mirror"><option value="1">Mirrored (hides joins, best for plain or random cloth)</option><option value="0">Straight copy (keeps pattern direction)</option></select>' +
        slider('bright', 'Brightness', -60, 150) + slider('warm', 'Warmth (blue &larr; &rarr; yellow)', -40, 40) + slider('tint', 'Tint (green &larr; &rarr; pink)', -40, 40) +
        '<div class="row" style="margin-top:10px"><button type="button" class="btn small" data-act="reset">Reset</button>' +
        '<button type="button" class="btn small" data-act="remember">Remember this size for the fabric</button></div></details>';
    }

    root.innerHTML =
      '<div class="studio"><div class="card controls">' +
      '<h2>Choose fabrics</h2>' + picker('shirt', 'Shirt') + picker('trouser', 'Trouser') +
      '<h3>Customer / order</h3><div class="row"><button type="button" class="btn small" id="cPick">Choose from customers</button><span class="help" id="cLink"></span></div>' +
      '<div class="cols2"><div><label class="field" for="cName">Customer name</label><input id="cName" type="text" maxlength="80" value="' + esc(st.cust.customerName) + '"></div>' +
      '<div><label class="field" for="cPhone">Phone</label><input id="cPhone" type="tel" maxlength="30" value="' + esc(st.cust.phone) + '"></div></div>' +
      '<label class="field" for="cNotes">Notes</label><textarea id="cNotes" maxlength="1000" placeholder="Fit, collar style, buttons...">' + esc(st.cust.notes) + '</textarea>' +
      '<label class="field" for="cStatus">Status</label><select id="cStatus">' +
      (st.health.statuses || ['Draft']).map(s => '<option' + (s === st.cust.status ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select>' +
      '<div class="row" style="margin-top:14px"><button class="btn primary" id="bSave">Save design</button>' +
      '<button class="btn" id="bSaveNew">Save as new</button><button class="btn" id="bDownload">Download image</button><button class="btn" id="bNew">New</button></div>' +
      '<div id="savedBox"></div></div>' +
      '<div class="card stage"><div id="stageTop" class="pickline"></div>' +
      '<img class="base" id="baseImg" src="/assets/model.jpg" alt="Model"><canvas id="cv" class="hidden"></canvas>' +
      '<div class="busy hidden" id="busy">Preparing preview...</div></div></div>';

    // ----- pickers -----
    function drawPicker(cat) {
      const box = root.querySelector('.picker[data-cat="' + cat + '"]');
      const q = box.querySelector('[data-q]').value.trim().toLowerCase();
      const list = active(cat).filter(f => !q || [f.code, f.name, f.colorName].join(' ').toLowerCase().includes(q));
      box.querySelector('[data-grid]').innerHTML = list.length ? list.map(f =>
        '<button class="tile' + (st.selected[cat] === f.code ? ' sel' : '') + (f.hasPhoto ? '' : ' nophoto') + '" data-code="' + esc(f.code) + '"' + (f.hasPhoto ? '' : ' disabled') + ' title="' + esc(f.name) + (f.hasPhoto ? '' : ' - add a photo first') + '">' +
        '<img loading="lazy" src="' + esc(f.thumbUrl) + '" alt=""><div class="t"><b>' + esc(f.code) + '</b><span>' + esc(f.hasPhoto ? f.name : 'no photo yet') + '</span></div></button>').join('')
        : '<div class="muted" style="grid-column:1/-1">' + (q ? 'No match.' : 'No ' + cat + ' fabrics yet. <a href="#/fabrics">Add one</a>.') + '</div>';
    }
    ['shirt', 'trouser'].forEach(cat => {
      drawPicker(cat);
      const box = root.querySelector('.picker[data-cat="' + cat + '"]');
      box.querySelector('[data-q]').oninput = () => drawPicker(cat);
      box.querySelector('[data-grid]').onclick = e => {
        const b = e.target.closest('.tile'); if (!b) return;
        st.selected[cat] = b.dataset.code; st.adjust[cat] = newAdj(); syncTune(cat); drawPicker(cat); request(false);
      };
    });

    // ----- preview -----
    const cv = $('#cv'), ctx = cv.getContext('2d');
    let token = 0, rendered = false, running = false, again = false, againQuiet = true;
    function request(quiet) {                         // slider moves are merged: only the latest setting is drawn
      if (running) { again = true; againQuiet = againQuiet && !!quiet; return; }
      running = true; againQuiet = true;
      refresh(quiet).finally(() => { running = false; if (again) { again = false; request(againQuiet); } });
    }
    async function refresh(quiet) {
      const shirt = VT.fabric(st.selected.shirt), trouser = VT.fabric(st.selected.trouser);
      $('#stageTop').innerHTML = [shirt, trouser].map((f, i) => f
        ? '<span>' + (i ? 'Trouser' : 'Shirt') + ': ' + VT.chip(f.hex) + ' <b class="code">' + esc(f.code) + '</b> ' + esc(f.name) + '</span>' : '').join(' &nbsp;|&nbsp; ');
      if (!shirt || !trouser) { rendered = false; cv.classList.add('hidden'); $('#baseImg').classList.remove('hidden'); return; }
      const my = ++token;
      if (!quiet) $('#busy').classList.remove('hidden');
      try {
        const img = await Engine.render(shirt, trouser, st.adjust);
        if (my !== token) return;                    // a newer choice arrived meanwhile
        cv.width = img.width; cv.height = img.height; ctx.putImageData(img, 0, 0);
        cv.classList.remove('hidden'); $('#baseImg').classList.add('hidden'); rendered = true;
        Engine.lastCm = { shirt: img.info.shirt.photoCm, trouser: img.info.trouser.photoCm };
        ['shirt', 'trouser'].forEach(cat => showInfo(cat, img.info[cat].photoCm));
      } catch (e) { if (my === token) VT.fail(e); }
      finally { if (my === token) $('#busy').classList.add('hidden'); }
    }
    // ----- fine-tune sliders (pattern size, colour) -----
    const CHEST_CM = 50;                               // half the chest, for the "how many repeats" hint
    const tuneEl = cat => root.querySelector('[data-tune="' + cat + '"]');
    function syncTune(cat) {
      const box = tuneEl(cat), a = st.adjust[cat];
      box.querySelectorAll('[data-k]').forEach(el => {
        const k = el.dataset.k; el.value = k === 'mirror' ? (a.mirror ? '1' : '0') : a[k];
        const v = box.querySelector('[data-v="' + k + '"]'); if (v) v.textContent = k === 'scale' ? a.scale + '%' : (a[k] > 0 && k !== 'scale' ? '+' : '') + a[k];
      });
    }
    function showInfo(cat, cm) {
      const f = VT.fabric(st.selected[cat]); if (!f) return;
      const n = CHEST_CM / cm, count = n < 1 ? 'less than one photo fits' : (n >= 10 ? Math.round(n) : n.toFixed(1)) + ' photos fit';
      const txt = 'One photo of this cloth = ' + cm.toFixed(1) + ' cm wide on the garment, so ' + count + ' across the chest.' +
        (f.swatchWidthCm ? '' : ' (Estimate: the real width of the photo is not set. Match the pattern to the real cloth, then press "Remember this size".)');
      const el = tuneEl(cat).querySelector('[data-info]'); if (el) el.textContent = txt;
    }
    ['shirt', 'trouser'].forEach(cat => {
      const box = tuneEl(cat); syncTune(cat);
      if (Object.keys(st.adjust[cat]).some(k => k !== 'mirror' && st.adjust[cat][k] !== newAdj()[k]) || !st.adjust[cat].mirror) box.open = true;
      box.addEventListener('input', e => {
        const k = e.target.dataset.k; if (!k) return;
        st.adjust[cat][k] = k === 'mirror' ? e.target.value === '1' : Number(e.target.value);
        syncTune(cat); request(true);
      });
      box.addEventListener('click', async e => {
        const act = e.target.dataset.act; if (!act) return;
        if (act === 'reset') { st.adjust[cat] = newAdj(); syncTune(cat); request(true); return; }
        const f = VT.fabric(st.selected[cat]), cm = f && Engine.lastCm && Engine.lastCm[cat];
        if (!f || !cm) { VT.toast('Wait for the preview first.', 'err'); return; }
        if (!(await VT.confirm('Save ' + cm.toFixed(1) + ' cm as the real width of the photo for ' + f.code + '? Every design that uses this fabric will then show the pattern at this size.', 'Save size'))) return;
        try {
          const fd = VT.fabricFD(f); fd.set('swatchWidthCm', Math.max(0.5, Math.min(200, Math.round(cm * 10) / 10)));
          await VT.api('/fabrics/' + encodeURIComponent(f.code), { method: 'PUT', body: fd });
          await VT.loadFabrics(); st.adjust[cat].scale = 100; syncTune(cat); request(true); VT.toast('Size saved for ' + f.code);
        } catch (err) { VT.fail(err); }
      });
    });
    refresh();

    // ----- customer fields -----
    const bind = (id, key) => { $(id).oninput = e => { st.cust[key] = e.target.value; }; };
    bind('#cName', 'customerName'); bind('#cPhone', 'phone'); bind('#cNotes', 'notes'); bind('#cStatus', 'status');
    $('#cStatus').onchange = e => { st.cust.status = e.target.value; };

    function showLink() {
      const code = st.cust.customerCode;
      $('#cLink').innerHTML = code ? 'Linked to <a href="#/customer/' + esc(code) + '">' + esc(code) + '</a> (measurements) <button type="button" class="btn small" id="cUnlink">Unlink</button>' : '';
      const u = $('#cUnlink'); if (u) u.onclick = () => { st.cust.customerCode = ''; showLink(); };
    }
    showLink();
    $('#cPick').onclick = () => VT.pickCustomer(c => {
      st.cust.customerName = VT.customerName(c); st.cust.phone = c.phone || ''; st.cust.customerCode = c.code;
      $('#cName').value = st.cust.customerName; $('#cPhone').value = st.cust.phone; showLink();
    });

    function showSaved() {
      const d = st.current;
      $('#savedBox').innerHTML = d ? '<div class="saved-box"><b>Design <span class="code">' + esc(d.id) + '</span></b> is saved.<div class="row" style="margin-top:6px">' +
        '<a class="btn small" href="#/design/' + esc(d.id) + '">Open</a>' +
        '<a class="btn small" target="_blank" href="/print.html?design=' + encodeURIComponent(d.id) + '&base=' + encodeURIComponent(VT.qrBase()) + '">Print job sheet</a></div></div>' : '';
      $('#bSave').textContent = d ? 'Update ' + d.id : 'Save design';
      $('#bSaveNew').classList.toggle('hidden', !d);
    }
    showSaved();

    async function save(asNew) {
      if (!rendered) { VT.toast('Choose a shirt and a trouser fabric first.', 'err'); return; }
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.92));
      const fd = new FormData();
      fd.append('image', blob, 'design.jpg');
      fd.append('shirtCode', st.selected.shirt); fd.append('trouserCode', st.selected.trouser);
      Object.entries(st.cust).forEach(([k, v]) => fd.append(k, v));
      fd.append('adjust', JSON.stringify(st.adjust));
      const update = st.current && !asNew;
      try {
        st.current = await VT.api(update ? '/designs/' + encodeURIComponent(st.current.id) : '/designs', { method: update ? 'PUT' : 'POST', body: fd });
        VT.toast('Saved as ' + st.current.id); showSaved();
      } catch (e) { VT.fail(e); }
    }
    $('#bSave').onclick = () => save(false);
    $('#bSaveNew').onclick = () => save(true);
    $('#bNew').onclick = () => { st.current = null; st.adjust = mergeAdj(); st.cust = { customerName: '', phone: '', notes: '', status: 'Draft', customerCode: '' }; VT.go('#/studio'); };
    $('#bDownload').onclick = async () => {
      if (!rendered) { VT.toast('Nothing to download yet.', 'err'); return; }
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.95));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = [st.current ? st.current.id : 'preview', st.selected.shirt, st.selected.trouser, VT.safeName(st.cust.customerName)].filter(Boolean).join('_') + '.jpg';
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
  };
})();
