// Adds 4 sample fabrics so the app is not empty on first start.  Run once:  npm run seed
// Rename or delete them later inside the app.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { openStore } = require('../src/store');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const DIR = path.join(DATA_DIR, 'uploads', 'fabrics');

const SAMPLES = [
  { code: 'SH-001', category: 'shirt',   name: 'Sample striped shirt fabric',  colorName: 'Stripes',    hex: '__SH-001__' },
  { code: 'SH-002', category: 'shirt',   name: 'Sample charcoal shirt fabric', colorName: 'Charcoal',   hex: '__SH-002__' },
  { code: 'TR-001', category: 'trouser', name: 'Sample navy trouser fabric',   colorName: 'Navy',       hex: '__TR-001__' },
  { code: 'TR-002', category: 'trouser', name: 'Sample light blue trouser fabric', colorName: 'Light blue' }
];

(async () => {
  const store = await openStore({
    mode: (process.env.STORAGE || 'mongo').toLowerCase(),
    mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017',
    mongoDb: process.env.MONGO_DB || 'virtual_tailor',
    dataDir: DATA_DIR
  });
  if ((await store.getAll('fabrics')).length) {
    console.log('The fabric library is not empty, so nothing was added.');
    return store.close();
  }
  fs.mkdirSync(DIR, { recursive: true });
  const hexes = JSON.parse(fs.readFileSync(path.join(__dirname, 'hex.json'), 'utf8'));
  for (const s of SAMPLES) {
    const image = s.code + '-seed.jpg', thumb = s.code + '-t-seed.jpg';
    fs.copyFileSync(path.join(__dirname, s.code + '.jpg'), path.join(DIR, image));
    fs.copyFileSync(path.join(__dirname, s.code + '-t.jpg'), path.join(DIR, thumb));
    await store.insert('fabrics', {
      ...s, hex: hexes[s.code], composition: '', weightGsm: null, widthCm: null, swatchWidthCm: null, supplier: '',
      pricePerMeter: null, stockMeters: null, location: '', notes: 'Sample entry. Edit or delete it.',
      image, thumb, archived: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    });
    await store.nextSeq('fabric-' + s.code.slice(0, 2));   // so the next new fabric gets 002 -> 003
    console.log('Added', s.code, s.name);
  }
  await store.close();
})().catch(e => { console.error(e.message); process.exit(1); });
