// Virtual Tailor - server
require('dotenv').config();
const express = require('express');
const multer = require('multer');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const { openStore } = require('./src/store');
const { makeAuth } = require('./src/auth');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const FABRIC_DIR = path.join(UPLOAD_DIR, 'fabrics');
const DESIGN_DIR = path.join(UPLOAD_DIR, 'designs');
[DATA_DIR, UPLOAD_DIR, FABRIC_DIR, DESIGN_DIR].forEach(d => fs.mkdirSync(d, { recursive: true }));

const CATEGORIES = { shirt: 'SH', trouser: 'TR' };
const STATUSES = ['Draft', 'Confirmed', 'In stitching', 'Ready', 'Delivered', 'Cancelled'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// ---------- helpers ----------
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const num = (v, { min = 0, max = 1e9, decimals = 2 } = {}) => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new HttpError(400, 'A number field has an invalid value: ' + v);
  if (n < min || n > max) throw new HttpError(400, 'A number is out of range: ' + v);
  return Number(n.toFixed(decimals));
};
const hexOf = v => { const s = str(v, 7); return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : ''; };
const pad = (n, w) => String(n).padStart(w, '0');
const now = () => new Date().toISOString();

function fabricFields(b) {
  return {
    name: str(b.name, 80),
    colorName: str(b.colorName, 40),
    pattern: str(b.pattern, 30),
    hex: hexOf(b.hex),
    composition: str(b.composition, 80),
    weightGsm: num(b.weightGsm, { min: 0, max: 2000, decimals: 0 }),
    widthCm: num(b.widthCm, { min: 0, max: 500, decimals: 0 }),
    swatchWidthCm: num(b.swatchWidthCm, { min: 0.5, max: 200, decimals: 1 }),
    supplier: str(b.supplier, 80),
    pricePerMeter: num(b.pricePerMeter, { min: 0, max: 1e6 }),
    stockMeters: num(b.stockMeters, { min: 0, max: 1e6 }),
    location: str(b.location, 60),
    notes: str(b.notes, 500)
  };
}

function checkImage(file) {
  if (file && !EXT[file.mimetype]) throw new HttpError(400, 'Only JPG, PNG or WebP pictures are allowed.');
}

function saveUpload(file, dir, baseName) {
  if (!file) return null;
  const ext = EXT[file.mimetype];
  if (!ext) throw new HttpError(400, 'Only JPG, PNG or WebP pictures are allowed.');
  const name = baseName + '-' + Date.now().toString(36) + '.' + ext;
  fs.writeFileSync(path.join(dir, name), file.buffer);
  return name;
}
const dropFile = (dir, name) => { if (name) fs.promises.unlink(path.join(dir, path.basename(name))).catch(() => {}); };
const NO_PHOTO = '/assets/no-photo.svg';
const publicFabric = f => ({
  ...f, hasPhoto: !!f.image,
  imageUrl: f.image ? '/uploads/fabrics/' + f.image : NO_PHOTO,
  thumbUrl: f.image ? '/uploads/fabrics/' + (f.thumb || f.image) : NO_PHOTO
});
const publicDesign = d => ({ ...d, imageUrl: d.image ? '/uploads/designs/' + d.image : '' });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 2 } });

// ---------- start ----------
async function main() {
  const store = await openStore({
    mode: (process.env.STORAGE || 'mongo').toLowerCase(),
    mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017',
    mongoDb: process.env.MONGO_DB || 'virtual_tailor',
    dataDir: DATA_DIR
  });
  const auth = makeAuth(process.env.ADMIN_PASSWORD || '', process.env.SESSION_SECRET || '');
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // --- session endpoints (always open) ---
  app.get('/api/health', (req, res) => res.json({ ok: true, storage: store.name, authRequired: auth.enabled, loggedIn: auth.isLoggedIn(req), statuses: STATUSES }));
  app.post('/api/login', auth.login);
  app.post('/api/logout', auth.logout);

  // --- static files: the app itself is open, data and pictures need the login ---
  app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, etag: true }));
  app.use('/uploads', auth.require, express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }));
  app.use('/api', auth.require);

  // --- QR code (as SVG) ---
  app.get('/api/qr', wrap(async (req, res) => {
    const text = str(req.query.text, 300);
    if (!text) throw new HttpError(400, 'text is required');
    const svg = await QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(svg);
  }));

  // ================= FABRICS =================
  app.get('/api/fabrics', wrap(async (req, res) => {
    let list = await store.getAll('fabrics');
    const { category, q, archived } = req.query;
    if (category) list = list.filter(f => f.category === category);
    if (archived !== 'all') list = list.filter(f => !!f.archived === (archived === 'only'));
    if (q) {
      const needle = String(q).toLowerCase();
      list = list.filter(f => [f.code, f.name, f.colorName, f.pattern, f.composition, f.supplier, f.location, f.hex].join(' ').toLowerCase().includes(needle));
    }
    list.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    res.json(list.map(publicFabric));
  }));

  // Import many fabrics at once from a list: name + description (colour, pattern, material), the type and, if it fits, the ID.
  // Photos are added afterwards.  Body: { items: [{ code?, category, name, colorName?, pattern?, composition? }], updateExisting?: bool }
  app.post('/api/fabrics/import', wrap(async (req, res) => {
    const items = req.body && req.body.items;
    if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'The list is empty.');
    if (items.length > 500) throw new HttpError(400, 'Too many fabrics in one go (500 max).');
    const updateExisting = !!req.body.updateExisting;
    const byCode = new Map((await store.getAll('fabrics')).map(f => [f.code, f]));
    const added = [], updated = [], skipped = [];
    for (const it of items) {
      const name = str(it && it.name, 80), category = str(it && it.category, 10), rawCode = str(it && it.code, 12).toUpperCase();
      const desc = { colorName: str(it && it.colorName, 40), pattern: str(it && it.pattern, 30), composition: str(it && it.composition, 80) };
      if (!name) { skipped.push({ code: rawCode, reason: 'no name' }); continue; }
      if (!CATEGORIES[category]) { skipped.push({ code: rawCode, reason: 'type must be shirt or trouser' }); continue; }
      const prefix = CATEGORIES[category];
      const m = /^([A-Z]{2})-(\d{1,6})$/.exec(rawCode);
      let code = m && m[1] === prefix ? prefix + '-' + pad(Number(m[2]), 3) : '';
      if (code && byCode.has(code)) {
        if (updateExisting) {   // name always; description only where the list has something
          const patch = { name, updatedAt: now() };
          Object.entries(desc).forEach(([k, v]) => { if (v) patch[k] = v; });
          await store.update('fabrics', 'code', code, patch); updated.push(code);
        }
        else skipped.push({ code, reason: 'ID already exists (' + byCode.get(code).name + ')' });
        continue;
      }
      if (code) await store.ensureSeq('fabric-' + prefix, Number(m[2]));
      else do { code = prefix + '-' + pad(await store.nextSeq('fabric-' + prefix), 3); } while (byCode.has(code));
      const doc = {
        code, category, name, ...desc, hex: '', weightGsm: null, widthCm: null, swatchWidthCm: null,
        supplier: '', pricePerMeter: null, stockMeters: null, location: '', notes: '', image: '', thumb: '',
        archived: false, createdAt: now(), updatedAt: now()
      };
      await store.insert('fabrics', doc); byCode.set(code, doc); added.push(code);
    }
    res.json({ added, updated, skipped });
  }));

  app.get('/api/fabrics/:code', wrap(async (req, res) => {
    const f = await store.getOne('fabrics', 'code', req.params.code.toUpperCase());
    if (!f) throw new HttpError(404, 'Fabric not found');
    res.json(publicFabric(f));
  }));

  app.post('/api/fabrics', upload.fields([{ name: 'image', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]), wrap(async (req, res) => {
    const category = str(req.body.category, 10);
    if (!CATEGORIES[category]) throw new HttpError(400, 'Choose shirt or trouser.');
    const fields = fabricFields(req.body);
    if (!fields.name) throw new HttpError(400, 'Please enter a fabric name.');
    const img = req.files && req.files.image && req.files.image[0];
    if (!img) throw new HttpError(400, 'Please add a fabric photo.');
    checkImage(img); checkImage(req.files.thumb && req.files.thumb[0]);   // before an ID number is used up
    const seq = await store.nextSeq('fabric-' + CATEGORIES[category]);
    const code = CATEGORIES[category] + '-' + pad(seq, 3);
    const imageName = saveUpload(img, FABRIC_DIR, code);
    const thumbName = saveUpload(req.files.thumb && req.files.thumb[0], FABRIC_DIR, code + '-t');
    const doc = { code, category, ...fields, image: imageName, thumb: thumbName || imageName, archived: false, createdAt: now(), updatedAt: now() };
    await store.insert('fabrics', doc);
    res.status(201).json(publicFabric(doc));
  }));

  app.put('/api/fabrics/:code', upload.fields([{ name: 'image', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]), wrap(async (req, res) => {
    const code = req.params.code.toUpperCase();
    const cur = await store.getOne('fabrics', 'code', code);
    if (!cur) throw new HttpError(404, 'Fabric not found');
    const patch = { ...fabricFields(req.body), updatedAt: now() };
    if (!patch.name) throw new HttpError(400, 'Please enter a fabric name.');
    if ('archived' in req.body) patch.archived = req.body.archived === 'true' || req.body.archived === true;
    const img = req.files && req.files.image && req.files.image[0];
    checkImage(img); checkImage(req.files && req.files.thumb && req.files.thumb[0]);
    if (img) {
      patch.image = saveUpload(img, FABRIC_DIR, code);
      patch.thumb = saveUpload(req.files.thumb && req.files.thumb[0], FABRIC_DIR, code + '-t') || patch.image;
    }
    const saved = await store.update('fabrics', 'code', code, patch);
    if (img) { dropFile(FABRIC_DIR, cur.image); if (cur.thumb !== cur.image) dropFile(FABRIC_DIR, cur.thumb); }
    res.json(publicFabric(saved));
  }));

  app.delete('/api/fabrics/:code', wrap(async (req, res) => {
    const code = req.params.code.toUpperCase();
    const cur = await store.getOne('fabrics', 'code', code);
    if (!cur) throw new HttpError(404, 'Fabric not found');
    const designs = await store.getAll('designs');
    const used = designs.filter(d => (d.shirt && d.shirt.code === code) || (d.trouser && d.trouser.code === code)).length;
    if (used) throw new HttpError(409, 'This fabric is used in ' + used + ' saved design(s), so it cannot be deleted. Archive it instead.');
    await store.remove('fabrics', 'code', code);
    dropFile(FABRIC_DIR, cur.image); if (cur.thumb !== cur.image) dropFile(FABRIC_DIR, cur.thumb);
    res.json({ ok: true });
  }));

  // ================= DESIGNS =================
  async function fabricSnapshot(code, category) {
    const f = await store.getOne('fabrics', 'code', str(code, 20).toUpperCase());
    if (!f) throw new HttpError(400, 'Unknown ' + category + ' fabric: ' + code);
    if (f.category !== category) throw new HttpError(400, f.code + ' is not a ' + category + ' fabric.');
    return { code: f.code, name: f.name, hex: f.hex || '', composition: f.composition || '' };
  }
  const designFields = b => {
    const status = str(b.status, 20) || 'Draft';
    if (!STATUSES.includes(status)) throw new HttpError(400, 'Unknown status: ' + status);
    const out = { customerName: str(b.customerName, 80), phone: str(b.phone, 30), notes: str(b.notes, 1000), status };
    if (b.adjust !== undefined) out.adjust = cleanAdjust(b.adjust);
    return out;
  };
  // Studio slider settings saved with a design (so it can be re-opened exactly as it was)
  function cleanAdjust(raw) {
    let a = raw; if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { a = {}; } }
    const n = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v * 10) / 10)) : d; };
    const one = x => { x = x || {}; return { scale: n(x.scale, 10, 500, 100), bright: n(x.bright, -60, 150, 0), warm: n(x.warm, -40, 40, 0), tint: n(x.tint, -40, 40, 0), mirror: x.mirror !== false }; };
    return { shirt: one(a && a.shirt), trouser: one(a && a.trouser) };
  }

  app.get('/api/designs', wrap(async (req, res) => {
    let list = await store.getAll('designs');
    const { q, status } = req.query;
    if (status) list = list.filter(d => d.status === status);
    if (q) {
      const needle = String(q).toLowerCase();
      list = list.filter(d => [d.id, d.customerName, d.phone, d.notes, d.shirt && d.shirt.code, d.shirt && d.shirt.name, d.trouser && d.trouser.code, d.trouser && d.trouser.name].join(' ').toLowerCase().includes(needle));
    }
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json(list.map(publicDesign));
  }));

  app.get('/api/designs/:id', wrap(async (req, res) => {
    const d = await store.getOne('designs', 'id', req.params.id.toUpperCase());
    if (!d) throw new HttpError(404, 'Design not found');
    res.json(publicDesign(d));
  }));

  app.post('/api/designs', upload.single('image'), wrap(async (req, res) => {
    const shirt = await fabricSnapshot(req.body.shirtCode, 'shirt');
    const trouser = await fabricSnapshot(req.body.trouserCode, 'trouser');
    const fields = designFields(req.body); checkImage(req.file);
    const day = new Date(); const stamp = day.getFullYear() + pad(day.getMonth() + 1, 2) + pad(day.getDate(), 2);
    const seq = await store.nextSeq('design-' + stamp);
    const id = 'VT-' + stamp + '-' + pad(seq, 3);
    const doc = { id, ...fields, shirt, trouser, image: saveUpload(req.file, DESIGN_DIR, id) || '', createdAt: now(), updatedAt: now() };
    await store.insert('designs', doc);
    res.status(201).json(publicDesign(doc));
  }));

  app.put('/api/designs/:id', upload.single('image'), wrap(async (req, res) => {
    const id = req.params.id.toUpperCase();
    const cur = await store.getOne('designs', 'id', id);
    if (!cur) throw new HttpError(404, 'Design not found');
    const patch = { ...designFields(req.body), updatedAt: now() };
    checkImage(req.file);
    if (req.body.shirtCode && req.body.shirtCode !== cur.shirt.code) patch.shirt = await fabricSnapshot(req.body.shirtCode, 'shirt');
    if (req.body.trouserCode && req.body.trouserCode !== cur.trouser.code) patch.trouser = await fabricSnapshot(req.body.trouserCode, 'trouser');
    if (req.file) patch.image = saveUpload(req.file, DESIGN_DIR, id);
    const saved = await store.update('designs', 'id', id, patch);
    if (req.file) dropFile(DESIGN_DIR, cur.image);
    res.json(publicDesign(saved));
  }));

  app.delete('/api/designs/:id', wrap(async (req, res) => {
    const id = req.params.id.toUpperCase();
    const cur = await store.getOne('designs', 'id', id);
    if (!cur) throw new HttpError(404, 'Design not found');
    await store.remove('designs', 'id', id);
    dropFile(DESIGN_DIR, cur.image);
    res.json({ ok: true });
  }));

  // ---------- errors ----------
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, req, res, next) => {   // eslint-disable-line no-unused-vars
    if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That picture is too big (8 MB max).' : err.message });
    const status = err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong on the server.' : err.message });
  });

  const server = app.listen(PORT, HOST, () => {
    console.log('\nVirtual Tailor is running');
    console.log('  Open:     http://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT);
    console.log('  Storage:  ' + store.name);
    console.log('  Password: ' + (auth.enabled ? 'on' : 'off (set ADMIN_PASSWORD in .env to turn on)'));
    if (HOST === '0.0.0.0' && !auth.enabled) console.log('  WARNING:  reachable from other devices on your network with NO password.');
  });
  const stop = async () => { server.close(); await store.close(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

main().catch(err => { console.error('\n' + err.message + '\n'); process.exit(1); });
