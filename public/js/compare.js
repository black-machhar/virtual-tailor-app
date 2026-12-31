// Compare: fabrics side by side (with a true-size view for checking against the physical swatch) and designs side by side.
(function () {
  'use strict';
  const { $, $$, esc } = VT;
  const keep = { tab: 'fabrics', fabrics: ['', ''], designs: ['', ''] };

  const getPx = () => Number(localStorage.getItem('vt_px_per_cm')) || 37.8;   // CSS px per cm (96 dpi = 37.8)

  VT.views.compare = async function (root, _a, params) {
    await VT.loadFabrics();
    if (params.f) keep.fabrics = params.f.split(',').slice(0, 4);
    if (params.f) keep.tab = 'fabrics';
    root.innerHTML =
      '<div class="page-head"><div class="grow"><h1>Compare</h1><div class="muted">Check fabrics against the physical material, or compare saved designs.</div></div></div>' +
      '<div class="tabs"><button data-tab="fabrics">Fabrics</button><button data-tab="designs">Designs</button></div><div id="cmpBody"></div>';
    function setTab(t) { keep.tab = t; $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); (t === 'fabrics' ? fabricsTab : designsTab)($('#cmpBody')); }
    $$('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
    setTab(keep.tab);
  };

  // ---------- fabrics ----------
  function fabricsTab(body) {
    const all = VT.state.fabrics;
    if (keep.fabrics.length < 2) keep.fabrics = ['', ''];
    const opts = cur => '<option value="">- none -</option>' + all.map(f => '<option value="' + esc(f.code) + '"' + (f.code === cur ? ' selected' : '') + '>' + esc(f.code + ' - ' + f.name) + '</option>').join('');
    body.innerHTML =
      '<div class="card" style="margin-bottom:12px"><div class="row">' +
      keep.fabrics.map((c, i) => '<div style="flex:1;min-width:180px"><label class="field">Fabric ' + (i + 1) + '</label><select data-slot="' + i + '">' + opts(c) + '</select></div>').join('') +
      (keep.fabrics.length < 4 ? '<button class="btn" id="cAdd" style="align-self:flex-end">+ Add column</button>' : '') +
      '</div><div class="row" style="margin-top:10px"><label><input type="checkbox" id="cTrue"' + (localStorage.getItem('vt_true') !== '0' ? ' checked' : '') + '> Show at true size</label>' +
      '<button class="btn small" id="cCal">Calibrate screen</button><span class="help">True size needs the "Photo shows (cm wide)" value on the fabric, and a calibrated screen.</span></div></div>' +
      '<div class="cmpcols" id="cCols" style="grid-template-columns:repeat(' + keep.fabrics.length + ',minmax(0,1fr))"></div>';

    function draw() {
      const trueSize = $('#cTrue').checked, px = getPx();
      $('#cCols').innerHTML = keep.fabrics.map(code => {
        const f = VT.fabric(code);
        if (!f) return '<div class="cmpcol"><div class="empty">Pick a fabric</div></div>';
        const real = trueSize && f.swatchWidthCm;
        const w = real ? Math.round(f.swatchWidthCm * px) : 0;
        const rows = [['Colour', VT.chip(f.hex) + ' ' + esc([f.colorName, f.hex].filter(Boolean).join(' - '))], ['Pattern', esc(f.pattern || '-')], ['Composition', esc(f.composition || '-')],
          ['Weight', f.weightGsm ? esc(f.weightGsm) + ' gsm' : '-'], ['Width', f.widthCm ? esc(f.widthCm) + ' cm' : '-'], ['Price / m', esc(VT.num(f.pricePerMeter) || '-')],
          ['Stock', f.stockMeters != null ? esc(f.stockMeters) + ' m' : '-'], ['Location', esc(f.location || '-')]];
        return '<div class="cmpcol"><div class="photo' + (real ? '' : ' fit') + '"><img src="' + esc(f.imageUrl) + '" alt="' + esc(f.name) + '"' + (real ? ' style="width:' + w + 'px"' : '') + '></div>' +
          (real ? '<div class="ruler" style="width:' + Math.round(px) + 'px"></div><div class="help">The bar is 1 cm. Photo = ' + esc(f.swatchWidthCm) + ' cm wide.</div>' :
            '<div class="help">' + (trueSize ? 'No real size saved for this fabric, so it is fitted to the column.' : 'Fitted to the column.') + '</div>') +
          '<h3><a class="code" href="#/fabric/' + esc(f.code) + '">' + esc(f.code) + '</a> ' + esc(f.name) + '</h3><dl class="kv" style="grid-template-columns:90px 1fr">' +
          rows.map(r => '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>').join('') + '</dl></div>';
      }).join('');
    }
    draw();
    $$('[data-slot]', body).forEach(s => s.onchange = () => { keep.fabrics[Number(s.dataset.slot)] = s.value; draw(); });
    const add = $('#cAdd'); if (add) add.onclick = () => { keep.fabrics.push(''); fabricsTab(body); };
    $('#cTrue').onchange = e => { localStorage.setItem('vt_true', e.target.checked ? '1' : '0'); draw(); };
    $('#cCal').onclick = () => {
      const m = VT.modal('<h2>Calibrate screen</h2><p>Hold a ruler against the screen. Move the slider until the black bar is exactly <b>10 cm</b> long.</p>' +
        '<div style="overflow:auto"><div class="ruler" id="calBar" style="width:' + Math.round(getPx() * 10) + 'px"></div></div>' +
        '<input id="calRange" type="range" min="20" max="80" step="0.1" value="' + getPx() + '" style="width:100%;margin-top:14px">' +
        '<div class="foot"><button class="btn" data-reset>Reset</button><button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>Save</button></div>');
      const r = m.el.querySelector('#calRange'), bar = m.el.querySelector('#calBar');
      r.oninput = () => { bar.style.width = Math.round(r.value * 10) + 'px'; };
      m.el.querySelector('[data-close]').onclick = m.close;
      m.el.querySelector('[data-reset]').onclick = () => { r.value = 37.8; r.oninput(); };
      m.el.querySelector('[data-ok]').onclick = () => { localStorage.setItem('vt_px_per_cm', r.value); m.close(); draw(); VT.toast('Screen calibrated'); };
    };
  }

  // ---------- designs ----------
  async function designsTab(body) {
    const all = await VT.api('/designs');
    if (keep.designs.length < 2) keep.designs = ['', ''];
    const opts = cur => '<option value="">- none -</option>' + all.map(d => '<option value="' + esc(d.id) + '"' + (d.id === cur ? ' selected' : '') + '>' + esc(d.id + ' - ' + (d.customerName || 'no name')) + '</option>').join('');
    body.innerHTML = '<div class="card" style="margin-bottom:12px"><div class="row">' +
      keep.designs.map((c, i) => '<div style="flex:1;min-width:200px"><label class="field">Design ' + (i + 1) + '</label><select data-slot="' + i + '">' + opts(c) + '</select></div>').join('') +
      (keep.designs.length < 3 ? '<button class="btn" id="cAdd" style="align-self:flex-end">+ Add column</button>' : '') + '</div></div>' +
      '<div class="cmpcols" id="cCols" style="grid-template-columns:repeat(' + keep.designs.length + ',minmax(0,1fr))"></div>';
    function draw() {
      const picked = keep.designs.map(id => all.find(d => d.id === id) || null);
      const differs = key => new Set(picked.filter(Boolean).map(d => key(d))).size > 1;
      $('#cCols').innerHTML = picked.map(d => {
        if (!d) return '<div class="cmpcol"><div class="empty">Pick a design</div></div>';
        return '<div class="cmpcol">' + (d.imageUrl ? '<img class="dsg" src="' + esc(d.imageUrl) + '" alt="' + esc(d.id) + '">' : '') +
          '<h3><a class="code" href="#/design/' + esc(d.id) + '">' + esc(d.id) + '</a> ' + VT.badge(d.status) + '</h3>' +
          '<div>' + esc(d.customerName || '-') + '</div>' +
          '<div class="' + (differs(x => x.shirt.code) ? 'diff' : '') + '">Shirt: <span class="code">' + esc(d.shirt.code) + '</span> ' + esc(d.shirt.name) + '</div>' +
          '<div class="' + (differs(x => x.trouser.code) ? 'diff' : '') + '">Trouser: <span class="code">' + esc(d.trouser.code) + '</span> ' + esc(d.trouser.name) + '</div></div>';
      }).join('');
    }
    draw();
    $$('[data-slot]', body).forEach(s => s.onchange = () => { keep.designs[Number(s.dataset.slot)] = s.value; draw(); });
    const add = $('#cAdd'); if (add) add.onclick = () => { keep.designs.push(''); designsTab(body); };
  }
})();
