// Fabric library: list, add / edit (with photo), detail page with QR, label selection.
(function () {
  'use strict';
  const { $, $$, esc } = VT;

  // ---------- photo processing (all in the browser) ----------
  async function loadBitmap(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* fall back */ }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This file is not a picture the browser can read.')); };
      img.src = url;
    });
  }
  const toBlob = (c, q) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
  function drawScaled(bmp, maxSide) {
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  }
  // ----- colour correction: every channel is multiplied, so a grey-looking white fabric can be made white again -----
  const newCorr = () => ({ base: [1, 1, 1], bright: 0, warm: 0, tint: 0, flat: 0 });
  function multipliers(c) {
    const g = 1 + c.bright / 100, w = c.warm / 100, t = c.tint / 100;     // warm: + = yellower, - = bluer. tint: + = pinker, - = greener
    return [c.base[0] * g * (1 + w), c.base[1] * g * (1 - t), c.base[2] * g * (1 - w)];
  }
  // Even out lighting: the photo's broad light/colour patches (dark corners, green or pink areas) are measured on a coarse
  // grid and divided out, so they are not repeated across the garment. Fine cloth texture and patterns are kept.
  function lightField(d, w, h) {
    const gw = 12, gh = Math.max(2, Math.round(gw * h / w));
    const sum = new Float64Array(gw * gh * 3), cnt = new Float64Array(gw * gh);
    for (let y = 0; y < h; y += 2) {
      const gy = Math.min(gh - 1, (y * gh / h) | 0);
      for (let x = 0; x < w; x += 2) {
        const g = gy * gw + Math.min(gw - 1, (x * gw / w) | 0), i = (y * w + x) * 4;
        sum[g * 3] += d[i]; sum[g * 3 + 1] += d[i + 1]; sum[g * 3 + 2] += d[i + 2]; cnt[g]++;
      }
    }
    const grid = new Float32Array(gw * gh * 3), mean = [0, 0, 0];
    for (let g = 0; g < gw * gh; g++) for (let k = 0; k < 3; k++) { grid[g * 3 + k] = sum[g * 3 + k] / Math.max(1, cnt[g]); mean[k] += grid[g * 3 + k] / (gw * gh); }
    return { gw, gh, grid, mean };
  }
  function applyCorr(canvas, c) {
    const m = multipliers(c), flat = Math.max(0, Math.min(1, (c.flat || 0) / 100));
    if (!flat && m.every(v => Math.abs(v - 1) < 1e-3)) return canvas;
    const w = canvas.width, h = canvas.height;
    const x = canvas.getContext('2d', { willReadFrequently: true }), id = x.getImageData(0, 0, w, h), d = id.data;
    const L = flat ? lightField(d, w, h) : null;
    for (let py = 0; py < h; py++) {
      let v0 = 0, v1 = 0, fy = 0;
      if (L) { const v = Math.max(0, Math.min(L.gh - 1, (py + 0.5) / h * L.gh - 0.5)); v0 = v | 0; v1 = Math.min(L.gh - 1, v0 + 1); fy = v - v0; }
      for (let px = 0; px < w; px++) {
        const i = (py * w + px) * 4;
        let f0 = 1, f1 = 1, f2 = 1;
        if (L) {
          const u = Math.max(0, Math.min(L.gw - 1, (px + 0.5) / w * L.gw - 0.5)), u0 = u | 0, u1 = Math.min(L.gw - 1, u0 + 1), fx = u - u0;
          const a = (v0 * L.gw + u0) * 3, b = (v0 * L.gw + u1) * 3, cc = (v1 * L.gw + u0) * 3, e = (v1 * L.gw + u1) * 3, g = L.grid;
          const fl = k => {
            const low = (g[a + k] * (1 - fx) + g[b + k] * fx) * (1 - fy) + (g[cc + k] * (1 - fx) + g[e + k] * fx) * fy;
            return 1 + flat * (Math.max(0.5, Math.min(2.5, L.mean[k] / Math.max(low, 1))) - 1);
          };
          f0 = fl(0); f1 = fl(1); f2 = fl(2);
        }
        d[i] = d[i] * m[0] * f0 + 0.5; d[i + 1] = d[i + 1] * m[1] * f1 + 0.5; d[i + 2] = d[i + 2] * m[2] * f2 + 0.5;
      }
    }
    x.putImageData(id, 0, 0);
    return canvas;
  }
  // small sample of the photo: the middle 80% (or a spot: {cx, cy} as fractions), as pixel data
  function sample(bmp, spot) {
    const t = document.createElement('canvas'); t.width = t.height = 32;
    const tx = t.getContext('2d', { willReadFrequently: true });
    if (spot) { const r = 0.02, sw = bmp.width * r * 2, sh = bmp.height * r * 2; tx.drawImage(bmp, bmp.width * spot.cx - sw / 2, bmp.height * spot.cy - sh / 2, sw, sh, 0, 0, 32, 32); }
    else { const m = 0.1; tx.drawImage(bmp, bmp.width * m, bmp.height * m, bmp.width * (1 - 2 * m), bmp.height * (1 - 2 * m), 0, 0, 32, 32); }
    return tx.getImageData(0, 0, 32, 32).data;
  }
  function meanRGB(d) { let r = 0, g = 0, b = 0; const n = d.length / 4; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } return [r / n, g / n, b / n]; }
  const hex2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  function correctedHex(bmp, c) { const m = multipliers(c), a = meanRGB(sample(bmp)); return '#' + hex2(a[0] * m[0]) + hex2(a[1] * m[1]) + hex2(a[2] * m[2]); }
  // the brightness the photo's lighter areas reach (95th percentile), after the current correction
  function p95(bmp, c) {
    const m = multipliers(c), d = sample(bmp), v = [];
    for (let i = 0; i < d.length; i += 4) v.push(0.299 * d[i] * m[0] + 0.587 * d[i + 1] * m[1] + 0.114 * d[i + 2] * m[2]);
    v.sort((a, b) => a - b); return v[Math.floor(v.length * 0.95)];
  }
  async function processFromBitmap(bmp, corr) {
    const c = corr || newCorr();
    const big = applyCorr(drawScaled(bmp, 1400), c), small = applyCorr(drawScaled(bmp, 300), c);
    return { image: await toBlob(big, 0.9), thumb: await toBlob(small, 0.85), hex: correctedHex(bmp, c) };
  }
  async function processPhoto(file) {                      // used by "Match photos": no correction
    if (!/^image\//.test(file.type)) throw new Error('Please choose a picture file (JPG, PNG or WebP).');
    return processFromBitmap(await loadBitmap(file), newCorr());
  }
  VT.processPhoto = processPhoto;

  // ---------- add / edit form ----------
  function openForm(existing, onDone) {
    const f = existing || {};
    const m = VT.modal(
      '<h2>' + (existing ? 'Edit ' + esc(f.code) : 'Add fabric') + '</h2>' +
      '<p class="help">' + (existing ? 'The ID stays the same.' : 'A unique ID (for example SH-004) is created for you when you save.') + '</p>' +
      '<div class="cols2"><div><label class="field">Type</label><select id="ffCat"' + (existing ? ' disabled' : '') + '>' +
      '<option value="shirt"' + (f.category === 'shirt' ? ' selected' : '') + '>Shirt fabric</option>' +
      '<option value="trouser"' + (f.category === 'trouser' ? ' selected' : '') + '>Trouser fabric</option></select></div>' +
      '<div><label class="field">Name *</label><input id="ffName" type="text" maxlength="80" value="' + esc(f.name) + '" placeholder="e.g. Sky blue oxford"></div></div>' +
      '<label class="field">Fabric photo ' + (existing && f.hasPhoto ? '(leave empty to keep the current one)' : '*') + '</label>' +
      '<div class="drop" id="ffDrop">' + (existing && f.hasPhoto ? '<img id="ffPrev" src="' + esc(f.imageUrl) + '" alt="">' : '') +
      '<div id="ffDropTxt">Tap to choose a photo, or drop it here</div></div>' +
      '<div class="row photo-btns"><button type="button" class="btn primary" id="ffCamBtn">&#128247; Take photo</button>' +
      '<button type="button" class="btn" id="ffPickFileBtn">Choose from gallery / files</button></div>' +
      '<input id="ffFile" type="file" accept="image/*" class="hidden">' +
      '<input id="ffCam" type="file" accept="image/*" capture="environment" class="hidden">' +
      '<p class="help">Take the photo flat, in daylight, with no shadow, filling the whole picture with fabric.</p>' +
      '<div id="ffCorr" class="corr' + (existing && f.hasPhoto ? '' : ' hidden') + '">' +
      '<div class="row"><b>Fix photo colour</b>' +
      '<button type="button" class="btn small" data-fix="white" title="For a white fabric that looks grey or tinted">Make it white</button>' +
      '<button type="button" class="btn small" data-fix="bright" title="Photo too dark: brighten it, colour unchanged">Auto brightness</button>' +
      '<button type="button" class="btn small" id="ffPickBtn" data-fix="pick" title="Click a spot in the photo that should be white">Pick a white spot</button>' +
      '<button type="button" class="btn small" data-fix="reset">Reset</button></div>' +
      '<div class="cols3"><div><label class="field">Brightness</label><input type="range" id="ffBright" min="-60" max="150" step="1" value="0"></div>' +
      '<div><label class="field">Warmth <span class="muted">(blue &larr; &rarr; yellow)</span></label><input type="range" id="ffWarm" min="-40" max="40" step="1" value="0"></div>' +
      '<div><label class="field">Tint <span class="muted">(green &larr; &rarr; pink)</span></label><input type="range" id="ffTint" min="-40" max="40" step="1" value="0"></div></div>' +
      '<div style="max-width:50%"><label class="field">Even out lighting <span class="muted">(removes dark corners and colour patches)</span></label><input type="range" id="ffFlat" min="0" max="100" step="1" value="0"></div>' +
      '<p class="help" id="ffCorrHelp">Phones often make white cloth look grey. Press <b>Make it white</b> for white fabric (it also evens out the lighting). For plain coloured cloth photographed in uneven light, raise <b>Even out lighting</b>. Use Auto brightness or the sliders until the photo looks like the real cloth.</p></div>' +
      '<div class="cols3"><div><label class="field">Colour name</label><input id="ffColorName" type="text" maxlength="40" value="' + esc(f.colorName) + '" placeholder="Navy"></div>' +
      '<div><label class="field">Colour (from photo)</label><div class="row" style="flex-wrap:nowrap"><input id="ffHexPick" type="color" value="' + esc(f.hex || '#cccccc') + '" style="width:48px;height:38px;padding:2px"><input id="ffHex" type="text" maxlength="7" value="' + esc(f.hex) + '" placeholder="#aabbcc"></div></div>' +
      '<div><label class="field">Composition</label><input id="ffComp" type="text" maxlength="80" value="' + esc(f.composition) + '" placeholder="100% cotton"></div></div>' +
      '<div class="cols3"><div><label class="field">Weight (gsm)</label><input id="ffGsm" type="number" min="0" step="1" value="' + esc(VT.num(f.weightGsm)) + '"></div>' +
      '<div><label class="field">Fabric width (cm)</label><input id="ffWidth" type="number" min="0" step="1" value="' + esc(VT.num(f.widthCm)) + '"></div>' +
      '<div><label class="field">Photo shows (cm wide)</label><input id="ffSwatch" type="number" min="0.5" step="0.5" value="' + esc(VT.num(f.swatchWidthCm)) + '" placeholder="e.g. 10"></div></div>' +
      '<p class="help">"Photo shows" = how wide the real fabric is in your photo. With it, stripes and checks appear at their true size on the model. Leave empty if you are not sure.</p>' +
      '<div class="cols3"><div><label class="field">Supplier</label><input id="ffSup" type="text" maxlength="80" value="' + esc(f.supplier) + '"></div>' +
      '<div><label class="field">Price per meter</label><input id="ffPrice" type="number" min="0" step="0.01" value="' + esc(VT.num(f.pricePerMeter)) + '"></div>' +
      '<div><label class="field">Stock (meters)</label><input id="ffStock" type="number" min="0" step="0.1" value="' + esc(VT.num(f.stockMeters)) + '"></div></div>' +
      '<div class="cols3"><div><label class="field">Shelf / location</label><input id="ffLoc" type="text" maxlength="60" value="' + esc(f.location) + '" placeholder="Rack B, roll 3"></div>' +
      '<div><label class="field">Pattern</label><input id="ffPattern" type="text" maxlength="30" value="' + esc(f.pattern) + '" placeholder="plain, striped, checked..."></div>' +
      '<div><label class="field">Notes</label><input id="ffNotes" type="text" maxlength="500" value="' + esc(f.notes) + '"></div></div>' +
      '<p id="ffErr" class="error"></p>' +
      '<div class="foot"><button class="btn" data-cancel>Cancel</button><button class="btn primary" data-save>' + (existing ? 'Save changes' : 'Add fabric') + '</button></div>',
      { cls: 'wide', sticky: true });
    const el = m.el, q = s => el.querySelector(s);
    const drop = q('#ffDrop'), file = q('#ffFile'), cam = q('#ffCam');
    let hexTouched = !!f.hex;
    let src = null, newFile = false, dirty = false, corr = newCorr(), pickMode = false, raf = 0;

    async function getSource() {                     // the new photo, or (when editing) the stored photo
      if (src) return src;
      if (existing && f.hasPhoto) {
        const blob = await fetch(f.imageUrl).then(r => r.blob());
        src = await loadBitmap(blob);
      }
      return src;
    }
    function syncSliders() { q('#ffBright').value = corr.bright; q('#ffWarm').value = corr.warm; q('#ffTint').value = corr.tint; q('#ffFlat').value = corr.flat; }
    function preview() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!src) return;
        const c = applyCorr(drawScaled(src, 520), corr), img = q('#ffPrev');
        if (img) img.src = c.toDataURL('image/jpeg', 0.85);
        if (dirty) { const h = correctedHex(src, corr); q('#ffHex').value = h; q('#ffHexPick').value = h; hexTouched = false; }
      });
    }
    function setPick(on) { pickMode = on; q('#ffPickBtn').classList.toggle('primary', on); const i = q('#ffPrev'); if (i) i.style.cursor = on ? 'crosshair' : ''; q('#ffCorrHelp').innerHTML = on ? '<b>Tap or click a part of the photo that should be white.</b>' : q('#ffCorrHelp').dataset.t; }
    q('#ffCorrHelp').dataset.t = q('#ffCorrHelp').innerHTML;

    async function take(fl) {
      if (!fl) return;
      try {
        if (!/^image\//.test(fl.type)) throw new Error('Please choose a picture file (JPG, PNG or WebP).');
        q('#ffDropTxt').textContent = 'Reading photo...';
        src = await loadBitmap(fl); newFile = true; dirty = true; corr = newCorr(); syncSliders(); setPick(false);
        drop.innerHTML = '<img id="ffPrev" alt=""><div id="ffDropTxt">Tap to change the photo</div>';
        q('#ffCorr').classList.remove('hidden');
        if (!hexTouched || !q('#ffHex').value) hexTouched = false;
        const h = correctedHex(src, corr); if (!hexTouched) { q('#ffHex').value = h; q('#ffHexPick').value = h; }
        preview();
      } catch (err) { q('#ffDropTxt').textContent = 'Tap to choose a photo, or drop it here'; VT.fail(err); }
    }
    drop.onclick = async e => {
      if (pickMode && e.target.id === 'ffPrev') {          // set the white point from the clicked spot
        const r = e.target.getBoundingClientRect();
        const spot = { cx: (e.clientX - r.left) / r.width, cy: (e.clientY - r.top) / r.height };
        const mean = meanRGB(sample(await getSource(), spot));
        corr.base = mean.map(v => 240 / Math.max(v, 1)); corr.bright = corr.warm = corr.tint = 0; corr.flat = 100; dirty = true; syncSliders(); setPick(false); preview(); return;
      }
      file.click();
    };
    file.onchange = () => { take(file.files[0]); file.value = ''; };
    cam.onchange = () => { take(cam.files[0]); cam.value = ''; };
    q('#ffCamBtn').onclick = () => cam.click();
    q('#ffPickFileBtn').onclick = () => file.click();
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => take(e.dataTransfer.files[0]));

    // colour-fix buttons and sliders
    [['#ffBright', 'bright'], ['#ffWarm', 'warm'], ['#ffTint', 'tint'], ['#ffFlat', 'flat']].forEach(([id, key]) => {
      q(id).oninput = async () => { try { await getSource(); } catch (e) { return VT.fail(e); } corr[key] = Number(q(id).value); dirty = true; preview(); };
    });
    q('#ffCorr').addEventListener('click', async e => {
      const b = e.target.closest('[data-fix]'); if (!b) return;
      const kind = b.dataset.fix;
      try {
        const bmp = await getSource(); if (!bmp) return;
        if (kind === 'pick') { setPick(!pickMode); return; }
        if (kind === 'reset') corr = newCorr();
        if (kind === 'white') { const m = meanRGB(sample(bmp)); corr = newCorr(); corr.base = m.map(v => 240 / Math.max(v, 1)); corr.flat = 100; }
        if (kind === 'bright') { const cur = p95(bmp, corr); corr.bright = Math.max(-60, Math.min(150, Math.round(((1 + corr.bright / 100) * 235 / Math.max(cur, 1) - 1) * 100))); }
        dirty = true; setPick(false); syncSliders(); preview();
      } catch (err) { VT.fail(err); }
    });
    q('#ffHexPick').oninput = () => { q('#ffHex').value = q('#ffHexPick').value; hexTouched = true; };
    q('#ffHex').oninput = () => { hexTouched = true; if (/^#[0-9a-f]{6}$/i.test(q('#ffHex').value)) q('#ffHexPick').value = q('#ffHex').value; };
    q('[data-cancel]').onclick = m.close;

    q('[data-save]').onclick = async () => {
      const err = q('#ffErr'); err.textContent = '';
      const name = q('#ffName').value.trim();
      if (!name) { err.textContent = 'Please enter a fabric name.'; return; }
      if (!existing && !src) { err.textContent = 'Please add a fabric photo.'; return; }
      const fd = new FormData();
      if (!existing) fd.append('category', q('#ffCat').value);
      fd.append('name', name);
      [['colorName', 'ffColorName'], ['hex', 'ffHex'], ['composition', 'ffComp'], ['weightGsm', 'ffGsm'], ['widthCm', 'ffWidth'],
        ['swatchWidthCm', 'ffSwatch'], ['supplier', 'ffSup'], ['pricePerMeter', 'ffPrice'], ['stockMeters', 'ffStock'], ['location', 'ffLoc'], ['pattern', 'ffPattern'], ['notes', 'ffNotes']]
        .forEach(([k, id]) => fd.append(k, q('#' + id).value.trim()));
      if (existing && typeof existing.archived === 'boolean') fd.append('archived', existing.archived);
      const btn = q('[data-save]'); btn.disabled = true; btn.textContent = 'Saving...';
      try {
        if (src && (newFile || dirty)) { const out = await processFromBitmap(src, corr); fd.append('image', out.image, 'fabric.jpg'); fd.append('thumb', out.thumb, 'thumb.jpg'); }
        const saved = await VT.api(existing ? '/fabrics/' + encodeURIComponent(existing.code) : '/fabrics', { method: existing ? 'PUT' : 'POST', body: fd });
        m.close(); VT.toast('Saved ' + saved.code + ' - ' + saved.name);
        await VT.loadFabrics();
        if (onDone) onDone(saved);
      } catch (e2) { err.textContent = e2.message; btn.disabled = false; btn.textContent = existing ? 'Save changes' : 'Add fabric'; }
    };
    setTimeout(() => q('#ffName').focus(), 30);
  }
  VT.openFabricForm = openForm;


  // Form data for saving an existing fabric record again (used by archive and the photo matcher)
  VT.fabricFD = function (f, extra) {
    const fd = new FormData();
    ['name', 'colorName', 'pattern', 'hex', 'composition', 'weightGsm', 'widthCm', 'swatchWidthCm', 'supplier', 'pricePerMeter', 'stockMeters', 'location', 'notes']
      .forEach(k => fd.append(k, f[k] == null ? '' : f[k]));
    fd.append('archived', !!f.archived);
    Object.entries(extra || {}).forEach(([k, v]) => v instanceof Blob ? fd.append(k, v, k + '.jpg') : fd.append(k, v));
    return fd;
  };

  // ---------- import names from a list (.json) ----------
  function importNames(done) {
    const m = VT.modal(
      '<h2>Import fabric names</h2>' +
      '<p>Choose a list file (.json) with your fabrics. The <b>name</b> and the description (<b>colour, pattern, material</b>) are taken from it, plus the type and the ID when it fits. Photos are added afterwards.</p>' +
      '<input id="imFile" type="file" accept=".json,application/json">' +
      '<div id="imInfo" style="margin-top:10px"></div>' +
      '<label id="imUpdRow" class="hidden" style="display:block;margin-top:8px"><input type="checkbox" id="imUpd"> Also update the name and description of fabrics whose ID already exists</label>' +
      '<p id="imErr" class="error"></p>' +
      '<div class="foot"><button class="btn" data-close>Close</button><button class="btn primary" id="imGo" disabled>Import</button></div>', { sticky: true });
    const q = s => m.el.querySelector(s);
    let items = [];
    q('[data-close]').onclick = m.close;
    q('#imFile').onchange = async () => {
      q('#imErr').textContent = ''; q('#imInfo').innerHTML = ''; q('#imGo').disabled = true; items = [];
      try {
        const data = JSON.parse(await q('#imFile').files[0].text());
        const arr = Array.isArray(data) ? data : data && data.items;
        if (!Array.isArray(arr)) throw new Error('This file is not a list of fabrics.');
        items = arr.filter(x => x && typeof x === 'object').map(x => ({ code: x.code, category: x.category, name: x.name,
          colorName: x.colorName || x.colour || x.color || '', pattern: x.pattern || '', composition: x.composition || x.material || '' }));
        if (!items.length) throw new Error('No fabrics found in this file.');
      } catch (e) { q('#imErr').textContent = e instanceof SyntaxError ? 'This file could not be read as a list (invalid JSON).' : e.message; return; }
      const exists = items.filter(i => VT.fabric(String(i.code || '').toUpperCase())).length;
      const sh = items.filter(i => i.category === 'shirt').length, tr = items.filter(i => i.category === 'trouser').length;
      q('#imInfo').innerHTML = '<b>' + items.length + '</b> fabrics found (' + sh + ' shirt, ' + tr + ' trouser). ' +
        (exists ? '<b>' + exists + '</b> have an ID that already exists in your library.' : 'All are new.');
      q('#imUpdRow').classList.toggle('hidden', !exists);
      q('#imGo').disabled = false;
    };
    q('#imGo').onclick = async () => {
      q('#imGo').disabled = true;
      try {
        const r = await VT.api('/fabrics/import', VT.json({ items, updateExisting: !!q('#imUpd').checked }));
        await VT.loadFabrics();
        q('#imInfo').innerHTML = '<b>Done.</b> Added ' + r.added.length + (r.updated.length ? ', updated ' + r.updated.length : '') + (r.skipped.length ? ', skipped ' + r.skipped.length : '') + '.' +
          (r.skipped.length ? '<ul>' + r.skipped.map(x => '<li><span class="code">' + esc(x.code || '?') + '</span> ' + esc(x.reason) + '</li>').join('') + '</ul>' : '') +
          (r.added.length ? '<p class="help">Next: press <b>Match photos</b> and choose the fabric photos. They are matched by file name (SH-001.jpg goes to SH-001).</p>' : '');
        q('#imFile').value = ''; q('#imUpdRow').classList.add('hidden');
        done();
      } catch (e) { q('#imErr').textContent = e.message; q('#imGo').disabled = false; }
    };
  }

  // ---------- match many photos to fabrics by file name ----------
  function matchPhotos(done) {
    const m = VT.modal(
      '<h2>Match photos to fabrics</h2>' +
      '<p>Choose many photos at once. Each file name must start with the fabric ID, for example <span class="code">SH-001.jpg</span> or <span class="code">TR-012.jpeg</span>.</p>' +
      '<input id="mpFile" type="file" accept="image/*" multiple><div id="mpInfo" style="margin-top:10px"></div><p id="mpErr" class="error"></p>' +
      '<div class="foot"><button class="btn" data-close>Close</button><button class="btn primary" id="mpGo" disabled>Add photos</button></div>', { sticky: true });
    const q = s => m.el.querySelector(s);
    let pairs = [], busy = false;
    q('[data-close]').onclick = () => { if (!busy) m.close(); };
    q('#mpFile').onchange = () => {
      const files = Array.from(q('#mpFile').files), seen = new Set(), unmatched = [], replace = [];
      pairs = [];
      files.forEach(file => {
        const mm = /^([A-Za-z]{2})-(\d{1,6})/.exec(file.name);
        const code = mm ? mm[1].toUpperCase() + '-' + String(Number(mm[2])).padStart(3, '0') : '';
        const f = VT.fabric(code);
        if (!f) unmatched.push(file.name); else if (seen.has(code)) unmatched.push(file.name + ' (second photo for ' + code + ')');
        else { seen.add(code); pairs.push({ file, f }); if (f.hasPhoto) replace.push(code); }
      });
      q('#mpInfo').innerHTML = '<b>' + pairs.length + '</b> photo(s) match a fabric' + (replace.length ? ' (<b>' + replace.length + '</b> will replace an existing photo)' : '') + '.' +
        (unmatched.length ? '<br><span class="muted">No match: ' + unmatched.slice(0, 12).map(esc).join(', ') + (unmatched.length > 12 ? ' ...' : '') + '</span>' : '');
      q('#mpGo').disabled = !pairs.length;
    };
    q('#mpGo').onclick = async () => {
      busy = true; q('#mpGo').disabled = true; q('#mpErr').textContent = '';
      let ok = 0; const bad = [];
      for (let i = 0; i < pairs.length; i++) {
        const { file, f } = pairs[i];
        q('#mpInfo').textContent = 'Adding photo ' + (i + 1) + ' of ' + pairs.length + ' (' + f.code + ')...';
        try {
          const p = await processPhoto(file);
          const extra = { image: p.image, thumb: p.thumb };
          const fd = VT.fabricFD(f, extra);
          if (!f.hex) fd.set('hex', p.hex);
          await VT.api('/fabrics/' + encodeURIComponent(f.code), { method: 'PUT', body: fd });
          ok++;
        } catch (e) { bad.push(f.code + ': ' + e.message); }
      }
      busy = false;
      await VT.loadFabrics();
      q('#mpInfo').innerHTML = '<b>Done.</b> ' + ok + ' photo(s) added.' + (bad.length ? '<ul>' + bad.map(b => '<li>' + esc(b) + '</li>').join('') + '</ul>' : '');
      q('#mpFile').value = ''; done();
    };
  }

  // ---------- library ----------
  function matches(f, flt) {
    if (flt.category && f.category !== flt.category) return false;
    if (flt.archived === 'no' && f.archived) return false;
    if (flt.archived === 'only' && !f.archived) return false;
    if (flt.q) {
      const hay = [f.code, f.name, f.colorName, f.pattern, f.composition, f.supplier, f.location, f.hex].join(' ').toLowerCase();
      if (!hay.includes(flt.q.toLowerCase())) return false;
    }
    return true;
  }

  VT.views.fabrics = async function (root) {
    await VT.loadFabrics();
    const flt = VT.state.fabricFilter, sel = VT.state.labelSel;
    root.innerHTML =
      '<div class="page-head"><div class="grow"><h1>Fabric library</h1><div class="muted" id="fCount"></div></div>' +
      '<button class="btn" id="fImport">Import names</button><button class="btn" id="fPhotos">Match photos</button>' +
      '<button class="btn accent" id="fAdd">+ Add fabric</button></div>' +
      '<div class="toolbar"><input id="fQ" type="search" placeholder="Search name, ID, colour, supplier..." value="' + esc(flt.q) + '">' +
      '<select id="fCat"><option value="">All types</option><option value="shirt">Shirt</option><option value="trouser">Trouser</option></select>' +
      '<select id="fArch"><option value="no">Active</option><option value="only">Archived</option><option value="all">All</option></select>' +
      '<span class="grow"></span><button class="btn small" id="fAll">Select all shown</button><button class="btn small" id="fNone">Clear</button>' +
      '<button class="btn primary" id="fPrint">Print labels</button></div>' +
      '<div class="fgrid" id="fGrid"></div>';
    $('#fCat').value = flt.category; $('#fArch').value = flt.archived;

    function draw() {
      const list = VT.state.fabrics.filter(f => matches(f, flt));
      $('#fCount').textContent = list.length + ' of ' + VT.state.fabrics.length + ' fabrics';
      $('#fPrint').textContent = 'Print labels (' + sel.size + ')'; $('#fPrint').disabled = !sel.size;
      $('#fGrid').innerHTML = list.length ? list.map(f =>
        '<div class="fcard' + (f.archived ? ' archived' : '') + '">' +
        '<input class="pick" type="checkbox" data-pick="' + esc(f.code) + '"' + (sel.has(f.code) ? ' checked' : '') + ' aria-label="Select ' + esc(f.code) + '">' +
        '<a href="#/fabric/' + esc(f.code) + '"><img loading="lazy" src="' + esc(f.thumbUrl) + '" alt="' + esc(f.name) + '"></a>' +
        '<div class="info"><div class="code">' + esc(f.code) + (f.archived ? ' <span class="badge">archived</span>' : '') + (f.hasPhoto ? '' : ' <span class="badge" style="background:#fde8c8">no photo</span>') + '</div>' +
        '<div class="nm" title="' + esc(f.name) + '">' + esc(f.name) + '</div>' +
        '<div class="muted">' + VT.chip(f.hex) + ' ' + esc(f.colorName || f.hex || '') +
        (f.stockMeters != null ? ' &middot; ' + esc(f.stockMeters) + ' m' : '') + '</div></div></div>').join('')
        : '<div class="empty" style="grid-column:1/-1">No fabrics found. <a href="#" id="emptyAdd">Add the first one</a>.</div>';
      const ea = $('#emptyAdd'); if (ea) ea.onclick = e => { e.preventDefault(); openForm(null, draw); };
    }
    draw();
    $('#fQ').oninput = e => { flt.q = e.target.value; draw(); };
    $('#fCat').onchange = e => { flt.category = e.target.value; draw(); };
    $('#fArch').onchange = e => { flt.archived = e.target.value; draw(); };
    $('#fImport').onclick = () => importNames(() => draw());
    $('#fPhotos').onclick = () => matchPhotos(() => draw());
    $('#fAdd').onclick = () => openForm(null, saved => { draw(); VT.go('#/fabric/' + saved.code); });
    $('#fGrid').onchange = e => { const c = e.target.dataset.pick; if (c) { e.target.checked ? sel.add(c) : sel.delete(c); draw(); } };
    $('#fAll').onclick = () => { VT.state.fabrics.filter(f => matches(f, flt)).forEach(f => sel.add(f.code)); draw(); };
    $('#fNone').onclick = () => { sel.clear(); draw(); };
    $('#fPrint').onclick = () => window.open('/print.html?labels=' + encodeURIComponent([...sel].join(',')) + '&base=' + encodeURIComponent(VT.qrBase()), '_blank');
  };

  // ---------- detail ----------
  VT.views.fabric = async function (root, code) {
    const f = await VT.api('/fabrics/' + encodeURIComponent(code));
    const used = await VT.api('/designs?q=' + encodeURIComponent(f.code));
    const row = (k, v) => (v === null || v === undefined || v === '') ? '' : '<dt>' + esc(k) + '</dt><dd>' + v + '</dd>';
    root.innerHTML =
      '<div class="page-head"><div class="grow"><h1><span class="code">' + esc(f.code) + '</span> &nbsp;' + esc(f.name) + (f.archived ? ' <span class="badge">archived</span>' : '') + '</h1>' +
      '<a href="#/fabrics">&larr; All fabrics</a></div>' +
      '<button class="btn accent" id="dPreview">Preview on model</button><button class="btn" id="dLabel">Print label</button>' +
      '<button class="btn" id="dEdit">Edit</button><button class="btn" id="dArch">' + (f.archived ? 'Restore' : 'Archive') + '</button><button class="btn danger" id="dDel">Delete</button></div>' +
      (f.hasPhoto ? '' : '<div class="card" style="margin-bottom:12px;background:#fff6e6">This fabric has no photo yet. Press <b>Edit</b> to add one, or use <b>Match photos</b> on the Fabrics page. It cannot be used in the studio until then.</div>') +
      '<div class="detail"><div><a href="' + esc(f.imageUrl) + '" target="_blank" title="Open full size"><img class="big" src="' + esc(f.imageUrl) + '" alt="' + esc(f.name) + '"></a></div>' +
      '<div class="card"><div class="row" style="align-items:flex-start;justify-content:space-between"><dl class="kv" style="flex:1;margin:0">' +
      row('ID', '<span class="code">' + esc(f.code) + '</span>') + row('Type', esc(f.category === 'shirt' ? 'Shirt fabric' : 'Trouser fabric')) +
      row('Colour', VT.chip(f.hex) + ' ' + esc([f.colorName, f.hex].filter(Boolean).join(' - '))) +
      row('Pattern', esc(f.pattern)) + row('Composition / material', esc(f.composition)) + row('Weight', f.weightGsm ? esc(f.weightGsm) + ' gsm' : '') + row('Fabric width', f.widthCm ? esc(f.widthCm) + ' cm' : '') +
      row('Photo shows', f.swatchWidthCm ? esc(f.swatchWidthCm) + ' cm wide' : '') + row('Supplier', esc(f.supplier)) +
      row('Price per meter', VT.num(f.pricePerMeter)) + row('Stock', f.stockMeters != null ? esc(f.stockMeters) + ' m' : '') +
      row('Location', esc(f.location)) + row('Notes', esc(f.notes)) + row('Added', esc(VT.fmtDate(f.createdAt))) +
      '</dl><div style="text-align:center"><img class="qr" src="' + VT.qrSrc('/fabric/' + f.code) + '" alt="QR code"><div class="help">Scan to open</div></div></div>' +
      '<h3>Used in saved designs (' + used.length + ')</h3>' +
      (used.length ? '<div>' + used.slice(0, 20).map(d => '<a class="code" href="#/design/' + esc(d.id) + '">' + esc(d.id) + '</a> ' + esc(d.customerName || '')).join('<br>') + '</div>' : '<p class="muted">Not used yet.</p>') +
      '</div></div>';

    if (!f.hasPhoto) $('#dPreview').disabled = true;
    $('#dPreview').onclick = () => {
      VT.state.selected[f.category] = f.code; VT.state.current = null; VT.go('#/studio');
    };
    $('#dLabel').onclick = () => window.open('/print.html?labels=' + encodeURIComponent(f.code) + '&base=' + encodeURIComponent(VT.qrBase()), '_blank');
    $('#dEdit').onclick = () => openForm(f, () => VT.route());
    $('#dArch').onclick = async () => {
      try {
        const fd = VT.fabricFD(f); fd.set('archived', !f.archived);
        await VT.api('/fabrics/' + encodeURIComponent(f.code), { method: 'PUT', body: fd });
        VT.toast(f.archived ? 'Restored' : 'Archived (hidden from the studio)'); VT.route();
      } catch (e) { VT.fail(e); }
    };
    $('#dDel').onclick = async () => {
      if (!await VT.confirm('Delete ' + f.code + ' - ' + f.name + ' permanently? This cannot be undone.', 'Delete', true)) return;
      try { await VT.api('/fabrics/' + encodeURIComponent(f.code), { method: 'DELETE' }); VT.toast('Deleted ' + f.code); VT.go('#/fabrics'); } catch (e) { VT.fail(e); }
    };
  };
})();
