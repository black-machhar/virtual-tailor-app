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
  app.use('/api/customers/import', express.json({ limit: '6mb' }));   // old customer lists can be long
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
    if (b.customerCode !== undefined) out.customerCode = str(b.customerCode, 20).toUpperCase();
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
    const { q, status, customer } = req.query;
    if (status) list = list.filter(d => d.status === status);
    if (customer) {                                   // designs of one customer: linked by code, or by the same phone number
      const c = await store.getOne('customers', 'code', str(customer, 20).toUpperCase());
      const dg = v => String(v || '').replace(/\D/g, '');
      list = list.filter(d => d.customerCode === (c ? c.code : '-') || (c && dg(c.phone).length >= 6 && dg(d.phone) === dg(c.phone)));
    }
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

  // ================= CUSTOMERS (measurement data book) =================
  // Measurement names are the shop's own words (same as the old register). Values are free text up to 25 characters (e.g. 42, 42.5, 24 1/2).
  const SHIRT_KEYS = ['length', 'chest', 'pet', 'sit', 'shoulder', 'bai', 'coller', 'front'];
  const PANT_KEYS = ['kamar', 'sit', 'length', 'moli', 'ghutan', 'galo', 'jhang'];
  const onlyPhone = v => str(v, 20).replace(/[^0-9+\-() ]/g, '');
  const digits = v => String(v || '').replace(/\D/g, '');
  const group = (src, keys) => Object.fromEntries(keys.map(k => [k, str(src && src[k], 25)]).concat([['text', str(src && src.text, 255)]]));
  const customerFields = b => ({
    name: str(b.name, 100), surname: str(b.surname, 100), phone: onlyPhone(b.phone),
    unit: b.unit === 'cm' ? 'cm' : 'in', notes: str(b.notes, 500),
    shirt: group(b.shirt, SHIRT_KEYS), pant: group(b.pant, PANT_KEYS)
  });
  const customerView = c => ({ ...c, hasShirt: SHIRT_KEYS.some(k => c.shirt && c.shirt[k]), hasPant: PANT_KEYS.some(k => c.pant && c.pant[k]) });

  app.get('/api/customers', wrap(async (req, res) => {
    let list = await store.getAll('customers');
    const q = str(req.query.q, 80).toLowerCase();
    if (q) {
      const qd = digits(q);
      const words = q.split(/\s+/).filter(Boolean);
      list = list.filter(c => {
        const hay = [c.code, c.name, c.surname, c.name + ' ' + c.surname].join(' ').toLowerCase();
        if (words.every(w => hay.includes(w))) return true;
        return qd.length >= 3 && digits(c.phone).includes(qd);        // phone search: any part of the number
      });
    }
    list.sort((a, b) => (a.name + ' ' + a.surname).toLowerCase().localeCompare((b.name + ' ' + b.surname).toLowerCase()));
    res.json(list.map(customerView));
  }));

  // Import from the old register (CSV exported from the old database). Body: { items: [ { name, surname, phoneno, kamar, sit, ... } ] }
  app.post('/api/customers/import', wrap(async (req, res) => {
    const items = req.body && req.body.items;
    if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'The list is empty.');
    if (items.length > 5000) throw new HttpError(400, 'Too many rows in one go (5000 max).');
    const existing = await store.getAll('customers');
    const seen = new Set(existing.map(c => [c.name, c.surname, digits(c.phone)].join('|').toLowerCase()));
    let added = 0; const skipped = [];
    items.forEach(x => { if (x) for (const k of Object.keys(x)) { const l = k.toLowerCase().trim(); if (l !== k) { x[l] = x[k]; } } });
    for (let i = 0; i < items.length; i++) {
      const x = items[i] || {};
      const g = k => str(x[k], 255);
      const name = str(g('name'), 100);
      if (!name) { skipped.push({ row: i + 1, reason: 'no name' }); continue; }
      const f = customerFields({
        name, surname: g('surname'), phone: g('phoneno') || g('phone'), unit: 'in',
        shirt: { length: g('length_s'), chest: g('chest_s'), pet: g('pet_s'), sit: g('sit_s'), shoulder: g('shoulder_s'), bai: g('bai_s'), coller: g('coller_s'), front: g('front_s'), text: g('text_s') },
        pant: { kamar: g('kamar'), sit: g('sit'), length: g('length'), moli: g('moli'), ghutan: g('ghutan'), galo: g('galo'), jhang: g('jhang'), text: g('text_p') }
      });
      const key = [f.name, f.surname, digits(f.phone)].join('|').toLowerCase();
      if (seen.has(key)) { skipped.push({ row: i + 1, reason: 'already in the book (' + f.name + ' ' + f.surname + ')' }); continue; }
      seen.add(key);
      const code = 'C-' + pad(await store.nextSeq('customer'), 4);
      await store.insert('customers', { code, ...f, legacyNo: str(g('sno') || g('id'), 20), createdAt: now(), updatedAt: now() });
      added++;
    }
    res.json({ added, skipped });
  }));

  app.get('/api/customers/:code', wrap(async (req, res) => {
    const c = await store.getOne('customers', 'code', req.params.code.toUpperCase());
    if (!c) throw new HttpError(404, 'Customer not found');
    res.json(customerView(c));
  }));

  app.post('/api/customers', wrap(async (req, res) => {
    const f = customerFields(req.body || {});
    if (!f.name) throw new HttpError(400, 'Please enter the customer name.');
    const code = 'C-' + pad(await store.nextSeq('customer'), 4);
    const doc = { code, ...f, createdAt: now(), updatedAt: now() };
    await store.insert('customers', doc);
    res.status(201).json(customerView(doc));
  }));

  app.put('/api/customers/:code', wrap(async (req, res) => {
    const code = req.params.code.toUpperCase();
    if (!(await store.getOne('customers', 'code', code))) throw new HttpError(404, 'Customer not found');
    const f = customerFields(req.body || {});
    if (!f.name) throw new HttpError(400, 'Please enter the customer name.');
    res.json(customerView(await store.update('customers', 'code', code, { ...f, updatedAt: now() })));
  }));

  app.delete('/api/customers/:code', wrap(async (req, res) => {
    const code = req.params.code.toUpperCase();
    if (!(await store.getOne('customers', 'code', code))) throw new HttpError(404, 'Customer not found');
    await store.remove('customers', 'code', code);      // saved designs keep the name and phone they were saved with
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
