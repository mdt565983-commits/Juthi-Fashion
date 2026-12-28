import { MongoClient, Binary, ObjectId } from 'mongodb';
import { createHmac, timingSafeEqual } from 'node:crypto';
export const config = { path: '/api' };
let client;
const sign = exp => createHmac('sha256', process.env.ADMIN_PASSWORD).update(String(exp)).digest('hex');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const isAdmin = t => { const [exp, s] = String(t || '').split('.'); return Number(exp) > Date.now() && same(s || '', sign(exp)); };
const fail = m => { throw Object.assign(new Error(m), { user: true }); };
const out = d => ({ ...d, id: d._id });

export default async req => {
  try {
    client ??= new MongoClient(process.env.MONGODB_URI);
    const db = client.db('juthi');
    const img = new URL(req.url).searchParams.get('img');
    if (req.method === 'GET') {
      const f = img && ObjectId.isValid(img) && await db.collection('images').findOne({ _id: new ObjectId(img) });
      return f ? new Response(f.data.buffer, { headers: { 'content-type': f.type, 'cache-control': 'public, max-age=31536000, immutable' } }) : new Response('', { status: 404 });
    }
    const { op, d = {}, t } = await req.json();
    const admin = isAdmin(t);
    const nextId = async name => (await db.collection('counters').findOneAndUpdate({ _id: name }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' })).n;
    const need = () => admin || fail('আবার লগইন করুন');
    let data = null;
    if (op === 'login') {
      if (String(d.email).toLowerCase() !== process.env.ADMIN_EMAIL.toLowerCase() || !same(String(d.password), process.env.ADMIN_PASSWORD)) {
        await new Promise(r => setTimeout(r, 1500)); fail('ইমেইল বা পাসওয়ার্ড ভুল');
      }
      const exp = Date.now() + 7 * 864e5; data = `${exp}.${sign(exp)}`;
    } else if (op === 'is_admin') data = admin;
    else if (op === 'list') {
      if (!['products', 'banners', 'orders'].includes(d.t)) fail('ভুল অনুরোধ');
      if (d.t === 'orders') need();
      data = (await db.collection(d.t).find(d.t === 'products' ? { active: true } : {}).sort({ _id: -1 }).toArray()).map(out);
    } else if (op === 'save') {
      need(); const r = d.row || {}; let row;
      if (d.t === 'banners') row = { img: String(r.img) };
      else if (d.t === 'products') {
        row = {};
        for (const k of ['name', 'cat', 'sizes', 'img']) if (k in r) row[k] = String(r[k]);
        for (const k of ['price', 'stock']) if (k in r) row[k] = Math.max(0, Math.floor(Number(r[k]) || 0));
        if ('active' in r) row.active = !!r.active;
      } else fail('ভুল অনুরোধ');
      if (d.id) await db.collection(d.t).updateOne({ _id: Number(d.id) }, { $set: row });
      else await db.collection(d.t).insertOne({ _id: await nextId(d.t), ...(d.t === 'products' ? { active: true, img: '' } : {}), ...row });
    } else if (op === 'delete') { need(); await db.collection('banners').deleteOne({ _id: Number(d.id) }); }
    else if (op === 'upload') {
      need(); const buf = Buffer.from(String(d.data), 'base64');
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(d.type) || buf.length > 1500000) fail('১.৫ MB এর ছোট JPG, PNG বা WEBP ছবি দিন');
      const res = await db.collection('images').insertOne({ type: d.type, data: new Binary(buf) });
      data = `/api?img=${res.insertedId}`;
    } else if (op === 'place_order') {
      if (!Array.isArray(d.cart) || !d.cart.length || !/^01\d{9}$/.test(d.cphone) || !String(d.addr || '').trim()) fail('তথ্য ঠিক করে দিন');
      if (d.pay === 'bKash' && !String(d.trx || '').trim()) fail('TrxID দিন');
      const id = await nextId('orders');
      await client.withSession(s => s.withTransaction(async () => {
        let total = d.area === 'dhaka' ? 70 : 130; const items = [];
        for (const i of d.cart) {
          const n = Math.floor(Number(i.qty)); if (!(n >= 1)) fail('পরিমাণ ভুল');
          const p = await db.collection('products').findOneAndUpdate({ _id: Number(i.id), active: true, stock: { $gte: n } }, { $inc: { stock: -n } }, { session: s });
          if (!p) fail('পণ্য স্টকে নেই');
          total += n * p.price; items.push({ id: p._id, name: p.name, size: String(i.size || ''), qty: n });
        }
        await db.collection('orders').insertOne({ _id: id, items, total, name: String(d.cname || ''), phone: d.cphone, address: String(d.addr), pay: d.pay === 'bKash' ? 'bKash' : 'COD', trx: String(d.trx || ''), status: 'Pending' }, { session: s });
      }));
      data = id;
    } else if (op === 'set_status') {
      need(); if (!['Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled'].includes(d.s)) fail('ভুল অনুরোধ');
      await client.withSession(s => s.withTransaction(async () => {
        const o = await db.collection('orders').findOneAndUpdate({ _id: Number(d.o), status: { $ne: 'Cancelled' } }, { $set: { status: d.s } }, { session: s });
        if (o && d.s === 'Cancelled') for (const i of o.items) await db.collection('products').updateOne({ _id: i.id }, { $inc: { stock: i.qty } }, { session: s });
      }));
    } else fail('ভুল অনুরোধ');
    return Response.json({ data });
  } catch (e) {
    console.error(e);
    return Response.json({ error: e.user ? e.message : 'সার্ভারে সমস্যা' }, { status: 400 });
  }
};
