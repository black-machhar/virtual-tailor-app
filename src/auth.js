// Optional shop password. If ADMIN_PASSWORD is empty in .env, the app is open (fine for one PC).
// If it is set, everything except the login page needs a signed cookie.
const crypto = require('crypto');

function sha(s) { return crypto.createHash('sha256').update(String(s)).digest(); }

function makeAuth(password, secretFromEnv) {
  const enabled = !!password;
  const secret = secretFromEnv || crypto.randomBytes(32).toString('hex');   // random => everyone is logged out on restart
  const sign = exp => crypto.createHmac('sha256', secret).update(String(exp)).digest('hex');
  const HOURS = 12;

  const attempts = new Map();   // ip -> [timestamps]
  function tooMany(ip) {
    const now = Date.now();
    const list = (attempts.get(ip) || []).filter(t => now - t < 60_000);
    attempts.set(ip, list);
    return list.length >= 6;
  }

  function parseCookies(req) {
    const out = {};
    (req.headers.cookie || '').split(';').forEach(p => {
      const i = p.indexOf('=');
      if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
    });
    return out;
  }

  function isLoggedIn(req) {
    if (!enabled) return true;
    const tok = parseCookies(req).vt_session;
    if (!tok) return false;
    const [exp, mac] = tok.split('.');
    if (!exp || !mac || Number(exp) < Date.now()) return false;
    const good = sign(exp);
    return mac.length === good.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good));
  }

  function login(req, res) {
    if (!enabled) return res.json({ ok: true, authRequired: false });
    const ip = req.ip;
    if (tooMany(ip)) return res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' });
    const given = String((req.body && req.body.password) || '');
    const ok = crypto.timingSafeEqual(sha(given), sha(password));
    if (!ok) { attempts.get(ip).push(Date.now()); return res.status(401).json({ error: 'Wrong password.' }); }
    const exp = Date.now() + HOURS * 3600_000;
    res.setHeader('Set-Cookie', 'vt_session=' + exp + '.' + sign(exp) + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + HOURS * 3600);
    res.json({ ok: true });
  }

  function logout(req, res) {
    res.setHeader('Set-Cookie', 'vt_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    res.json({ ok: true });
  }

  function require_(req, res, next) {
    if (isLoggedIn(req)) return next();
    res.status(401).json({ error: 'Please log in.', loginRequired: true });
  }

  return { enabled, isLoggedIn, login, logout, require: require_ };
}

module.exports = { makeAuth };
