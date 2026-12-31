// Starts the app: checks the session, wires the header, shows the first page.
(function () {
  'use strict';
  const { $, esc } = VT;

  async function start() {
    try {
      VT.state.health = await fetch('/api/health').then(r => r.json());
    } catch (e) {
      $('#view').innerHTML = '<div class="empty">Cannot reach the server. Is it running?</div>';
      return;
    }
    if (VT.state.health.authRequired && !VT.state.health.loggedIn) { VT.showLogin(); return; }
    $('#loginOverlay').classList.add('hidden');
    window.Engine.warmUp().catch(() => {});
    VT.route();
  }

  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    $('#loginErr').textContent = '';
    try {
      await VT.api('/login', VT.json({ password: $('#loginPass').value }));
      $('#loginPass').value = '';
      await start();
    } catch (err) { $('#loginErr').textContent = err.message; }
  });

  // Find by ID or name
  $('#findForm').addEventListener('submit', e => {
    e.preventDefault();
    const v = $('#findBox').value.trim();
    if (!v) return;
    if (/^(SH|TR)-\d+$/i.test(v)) VT.go('#/fabric/' + v.toUpperCase());
    else if (/^VT-\d{8}-\d+$/i.test(v)) VT.go('#/design/' + v.toUpperCase());
    else if (/^C-\d+$/i.test(v)) VT.go('#/customer/' + v.toUpperCase());
    else if (/^[\d+\-() ]{5,}$/.test(v)) VT.go('#/customers?q=' + encodeURIComponent(v));
    else { VT.state.fabricFilter.q = v; VT.state.fabricFilter.archived = 'all'; VT.go('#/fabrics'); }
    $('#findBox').value = '';
  });

  // Settings
  $('#settingsBtn').addEventListener('click', () => {
    const h = VT.state.health || {};
    const m = VT.modal(
      '<h2>Settings</h2>' +
      '<label class="field" for="qrBase">Address printed in QR codes</label>' +
      '<input id="qrBase" type="text" value="' + esc(VT.qrBase()) + '" placeholder="http://192.168.1.20:3000">' +
      '<p class="help">A phone or tablet scanning a label opens this address. Use this computer\'s network address (not "localhost") if you scan with another device.</p>' +
      '<details class="tune" style="margin-top:14px"><summary>One-time tools (importing old data)</summary>' +
      '<p class="help">Used once when setting up. Not needed day to day.</p>' +
      '<div class="tools"><button class="btn" data-tool="importCustomers">Import customers from the old register (CSV)</button>' +
      '<button class="btn" data-tool="importNames">Import fabric names (JSON list)</button>' +
      '<button class="btn" data-tool="matchPhotos">Match photos to fabrics by file name</button></div></details>' +
      '<h3>Storage</h3><p class="muted">' + esc(h.storage || '') + '</p>' +
      '<div class="foot">' + (h.authRequired ? '<button class="btn" data-logout>Log out</button>' : '') +
      '<button class="btn" data-close>Close</button><button class="btn primary" data-save>Save</button></div>');
    m.el.querySelector('[data-close]').onclick = m.close;
    m.el.querySelector('[data-save]').onclick = () => {
      const v = m.el.querySelector('#qrBase').value.trim();
      if (v) localStorage.setItem('vt_qr_base', v); else localStorage.removeItem('vt_qr_base');
      m.close(); VT.toast('Saved'); VT.route();
    };
    m.el.querySelectorAll('[data-tool]').forEach(b => { b.onclick = () => { m.close(); const fn = VT.tools && VT.tools[b.dataset.tool]; if (fn) fn(() => VT.route()); }; });
    const lo = m.el.querySelector('[data-logout]');
    if (lo) lo.onclick = async () => { await VT.api('/logout', VT.json({})); location.reload(); };
  });

  window.addEventListener('hashchange', () => VT.route());
  start();
})();
