// Storage layer. Two interchangeable back ends:
//   MongoDB  (default)         - uses MONGO_URI / MONGO_DB from .env
//   JSON file (STORAGE=file)   - one file, data/db.json, no database needed
// The rest of the app only uses the small set of functions returned by openStore().

const fs = require('fs');
const path = require('path');

// ---------- JSON file back end ----------
function fileBackend(dataDir) {
  const file = path.join(dataDir, 'db.json');
  let db = { fabrics: [], designs: [], customers: [], counters: {} };
  if (fs.existsSync(file)) db = Object.assign(db, JSON.parse(fs.readFileSync(file, 'utf8')));
  let writing = Promise.resolve();
  const save = () => {
    // write to a temp file first, then replace, so a crash can never leave a half-written database
    const data = JSON.stringify(db, null, 2);
    writing = writing.then(() => fs.promises.writeFile(file + '.tmp', data).then(() => fs.promises.rename(file + '.tmp', file)));
    return writing;
  };
  const clone = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  return {
    name: 'JSON file (' + file + ')',
    async getAll(coll) { return clone(db[coll]); },
    async getOne(coll, key, value) { return clone(db[coll].find(d => d[key] === value) || null); },
    async insert(coll, doc) { db[coll].push(clone(doc)); await save(); return doc; },
    async update(coll, key, value, patch) {
      const d = db[coll].find(x => x[key] === value);
      if (!d) return null;
      Object.assign(d, clone(patch)); await save(); return clone(d);
    },
    async remove(coll, key, value) {
      const n = db[coll].length;
      db[coll] = db[coll].filter(d => d[key] !== value);
      await save(); return n !== db[coll].length;
    },
    async nextSeq(name) { db.counters[name] = (db.counters[name] || 0) + 1; await save(); return db.counters[name]; },
    async ensureSeq(name, atLeast) { db.counters[name] = Math.max(db.counters[name] || 0, atLeast); await save(); },
    async close() { await writing; }
  };
}

// ---------- MongoDB back end ----------
async function mongoBackend(uri, dbName) {
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db(dbName);
  await db.command({ ping: 1 });
  await db.collection('fabrics').createIndex({ code: 1 }, { unique: true });
  await db.collection('designs').createIndex({ id: 1 }, { unique: true });
  await db.collection('customers').createIndex({ code: 1 }, { unique: true });
  const strip = d => { if (d) delete d._id; return d; };
  return {
    name: 'MongoDB (' + uri.replace(/\/\/[^@]*@/, '//***@') + ' / ' + dbName + ')',
    async getAll(coll) { return (await db.collection(coll).find({}, { projection: { _id: 0 } }).toArray()); },
    async getOne(coll, key, value) { return strip(await db.collection(coll).findOne({ [key]: value }, { projection: { _id: 0 } })); },
    async insert(coll, doc) { await db.collection(coll).insertOne({ ...doc }); return doc; },
    async update(coll, key, value, patch) {
      const r = await db.collection(coll).findOneAndUpdate({ [key]: value }, { $set: patch }, { returnDocument: 'after', projection: { _id: 0 } });
      return strip(r && (r.value !== undefined ? r.value : r));
    },
    async remove(coll, key, value) { return (await db.collection(coll).deleteOne({ [key]: value })).deletedCount > 0; },
    async nextSeq(name) {
      const r = await db.collection('counters').findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
      const doc = r && (r.value !== undefined ? r.value : r);
      return doc.seq;
    },
    async ensureSeq(name, atLeast) { await db.collection('counters').updateOne({ _id: name }, { $max: { seq: atLeast } }, { upsert: true }); },
    async close() { await client.close(); }
  };
}

async function openStore({ mode, mongoUri, mongoDb, dataDir }) {
  if (mode === 'file') return fileBackend(dataDir);
  try {
    return await mongoBackend(mongoUri, mongoDb);
  } catch (err) {
    const e = new Error('Could not connect to MongoDB at ' + mongoUri + ' (' + err.message + ').\n' +
      '  - Start the MongoDB service, or\n' +
      '  - set STORAGE=file in the .env file to use a simple data file instead.');
    e.code = 'NO_MONGO';
    throw e;
  }
}

module.exports = { openStore };
