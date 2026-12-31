// Virtual Tailor - shared helpers: API calls, small UI helpers, router.
(function () {
  'use strict';
  const VT = window.VT = {
    state: {
      health: null,
      fabrics: [],                                   // all fabrics, including archived
      selected: { shirt: null, trouser: null },      // fabric codes chosen in the studio
      current: null,                                 // saved design being edited in the studio (or null)
      cust: { customerName: '', phone: '', notes: '', status: 'Draft', customerCode: '' },
      labelSel: new Set(),
      fabricFilter: { q: '', category: '', archived: 'no' }
    },
    views: {}
  };

  const $ = VT.$ = (s, el) => (el || document).querySelector(s);
  VT.$$ = (s, el) => Array.from((el || document).querySelectorAll(s));

  VT.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const esc = VT.esc;

  // ---------- API ----------
  VT.api = async function (path, opts) {
    const res = await fetch('/api' + path, Object.assign({ credentials: 'same-origin' }, opts || {}));
    let data = null;
    try { data = await res.json(); } catch (e) { /* no body */ }
    if (res.status === 401 && data && data.loginRequired) { VT.showLogin(); throw new Error('Please log in.'); }
    if (!res.ok) throw new Error((data && data.error) || ('Request failed (' + res.status + ')'));
    return data;
  };
  VT.json = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  // ---------- small UI helpers ----------
  VT.toast = function (msg, kind) {
    const t = document.createElement('div');
    t.className = 'toast' + (kind === 'err' ? ' err' : '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), kind === 'err' ? 6000 : 3000);
  };
  VT.fail = err => { console.error(err); VT.toast(err.message || String(err), 'err'); };

  // Opens a dialog. Returns { el, close }. `html` is trusted markup (all user text must already be escaped).
  VT.modal = function (html, opts) {
    const root = $('#modalRoot');
    const back = document.createElement('div');
    back.className = 'backdrop';
    back.innerHTML = '<div class="modal ' + ((opts && opts.cls) || '') + '" role="dialog" aria-modal="true">' + html + '</div>';
    root.appendChild(back);
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', e => { if (e.target === back && !(opts && opts.sticky)) close(); });
    return { el: back.firstElementChild, close };
  };

  VT.confirm = function (message, okLabel, danger) {
    return new Promise(resolve => {
      const m = VT.modal('<p>' + esc(message) + '</p><div class="foot"><button class="btn" data-no>Cancel</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" data-yes>' + esc(okLabel || 'OK') + '</button></div>', { sticky: true });
      m.el.querySelector('[data-no]').onclick = () => { m.close(); resolve(false); };
      m.el.querySelector('[data-yes]').onclick = () => { m.close(); resolve(true); };
    });
  };

  // ---------- formatting ----------
  VT.fmtDate = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };
  VT.num = n => (n == null || n === '' ? '' : String(n));
  VT.badge = s => '<span class="badge s-' + esc(String(s).replace(/\s+/g, '')) + '">' + esc(s) + '</span>';
  VT.chip = hex => hex ? '<span class="chip" style="background:' + esc(hex) + '"></span>' : '';
  VT.safeName = s => String(s || '').trim().replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40);

  // Address printed in QR codes (so a phone/tablet in the shop can open the page)
  VT.qrBase = () => (localStorage.getItem('vt_qr_base') || location.origin).replace(/\/+$/, '');
  VT.qrSrc = hashPath => '/api/qr?text=' + encodeURIComponent(VT.qrBase() + '/#' + hashPath);

  // ---------- data ----------
  VT.loadFabrics = async function () {
    VT.state.fabrics = await VT.api('/fabrics?archived=all');
    return VT.state.fabrics;
  };
  VT.fabric = code => VT.state.fabrics.find(f => f.code === code) || null;

  // ---------- login ----------
  VT.showLogin = () => { $('#loginOverlay').classList.remove('hidden'); setTimeout(() => $('#loginPass').focus(), 50); };

  // ---------- router ----------
  VT.go = hash => { if (location.hash === hash) VT.route(); else location.hash = hash; };
  VT.route = async function () {
    const view = $('#view');
    const raw = (location.hash || '#/studio').slice(1);
    const [path, query] = raw.split('?');
    const parts = path.split('/').filter(Boolean);
    const name = parts[0] || 'studio';
    const params = Object.fromEntries(new URLSearchParams(query || ''));
    VT.$$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.nav === (name === 'fabric' ? 'fabrics' : name === 'design' ? 'designs' : name === 'customer' ? 'customers' : name)));
    const handler = VT.views[name];
    if (!handler) { view.innerHTML = '<div class="empty">Page not found. <a href="#/studio">Go to the studio</a></div>'; return; }
    try {
      view.innerHTML = '';
      await handler(view, parts[1] ? decodeURIComponent(parts[1]) : null, params);
    } catch (err) {
      if (!/log in/i.test(err.message)) view.innerHTML = '<div class="empty">Something went wrong: ' + esc(err.message) + '</div>';
      VT.fail(err);
    }
  };
})();
