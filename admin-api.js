'use strict';
/** Admin REST API — every route here requires a signed-in administrator. */
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const { db, getSettings, parseRoom } = require('./db');
const auth = require('./auth');
const bk = require('./booking');
const mailer = require('./mailer');

const router = express.Router();
const UPLOAD_DIR = path.join(__dirname, '..', 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* ---------------- Auth ---------------- */
const loginLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait 15 minutes.' } });

router.post('/login', loginLimiter, (req, res) => {
  const admin = auth.login(req, res, req.body.username, req.body.password);
  if (!admin) return res.status(401).json({ error: 'Incorrect username or password' });
  res.json({ ok: true, admin });
});
router.post('/logout', (req, res) => { auth.logout(req, res); res.json({ ok: true }); });

router.use(auth.requireAdmin);
router.get('/me', (req, res) => res.json({ admin: req.admin, emailEnabled: mailer.enabled() }));
router.post('/password', (req, res) => {
  const err = auth.changePassword(req.admin.id, req.body.current, req.body.next);
  if (err) return res.status(400).json({ error: err });
  auth.logout(req, res);
  res.json({ ok: true });
});

/* ---------------- Overview ---------------- */
router.get('/stats', (req, res) => {
  const today = bk.todayLocal();
  const month = today.slice(0, 7);
  const q = (sql, ...a) => db.prepare(sql).get(...a);
  const in30 = bk.addDays(today, 30);
  const units = q('SELECT COALESCE(SUM(units),0) n FROM rooms WHERE active = 1').n;
  const nightsBooked = db.prepare(`SELECT check_in, check_out FROM bookings WHERE status IN ('pending','confirmed')
                                   AND check_in < ? AND check_out > ?`).all(in30, today)
    .reduce((sum, b) => sum + bk.nightsList(b.check_in < today ? today : b.check_in, b.check_out > in30 ? in30 : b.check_out).length, 0);
  const list = (where, order, ...a) => db.prepare(`SELECT b.*, r.name room_name FROM bookings b JOIN rooms r ON r.id = b.room_id
                                                    WHERE ${where} ORDER BY ${order} LIMIT 8`).all(...a);
  res.json({
    today,
    arrivalsToday: q(`SELECT COUNT(*) n FROM bookings WHERE check_in = ? AND status IN ('pending','confirmed')`, today).n,
    departuresToday: q(`SELECT COUNT(*) n FROM bookings WHERE check_out = ? AND status IN ('confirmed','completed')`, today).n,
    inHouse: q(`SELECT COUNT(*) n FROM bookings WHERE check_in <= ? AND check_out > ? AND status = 'confirmed'`, today, today).n,
    pending: q(`SELECT COUNT(*) n FROM bookings WHERE status = 'pending'`).n,
    revenueMonth: q(`SELECT COALESCE(SUM(total),0) n FROM bookings WHERE status IN ('confirmed','completed') AND substr(check_in,1,7) = ?`, month).n,
    occupancy30: units ? Math.round((nightsBooked / (units * 30)) * 100) : 0,
    unreadMessages: q('SELECT COUNT(*) n FROM messages WHERE is_read = 0').n,
    upcoming: list(`b.check_in >= ? AND b.status IN ('pending','confirmed')`, 'b.check_in ASC', today),
    recent: list('1=1', 'b.created_at DESC'),
    currency: getSettings().currency_symbol,
  });
});

/* ---------------- Bookings ---------------- */
const STATUSES = ['pending', 'confirmed', 'cancelled', 'completed'];

router.get('/bookings', (req, res) => {
  const where = ['1=1']; const args = [];
  if (STATUSES.includes(req.query.status)) { where.push('b.status = ?'); args.push(req.query.status); }
  if (req.query.room) { where.push('b.room_id = ?'); args.push(Number(req.query.room)); }
  if (bk.isValidDate(req.query.from)) { where.push('b.check_out > ?'); args.push(req.query.from); }
  if (bk.isValidDate(req.query.to)) { where.push('b.check_in <= ?'); args.push(req.query.to); }
  if (req.query.q) {
    where.push('(b.name LIKE ? OR b.email LIKE ? OR b.phone LIKE ? OR b.ref LIKE ?)');
    const like = `%${String(req.query.q).slice(0, 80)}%`; args.push(like, like, like, like);
  }
  const order = req.query.sort === 'checkin' ? 'b.check_in ASC' : 'b.created_at DESC';
  res.json(db.prepare(`SELECT b.*, r.name room_name FROM bookings b JOIN rooms r ON r.id = b.room_id
                       WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 1000`).all(...args));
});

router.get('/bookings.csv', (req, res) => {
  const rows = db.prepare(`SELECT b.*, r.name room_name FROM bookings b JOIN rooms r ON r.id = b.room_id ORDER BY b.check_in DESC`).all();
  const cols = ['ref', 'status', 'room_name', 'check_in', 'check_out', 'guests', 'name', 'email', 'phone', 'breakfast', 'spa', 'total', 'source', 'lang', 'message', 'admin_notes', 'created_at'];
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // prevent formula injection in Excel
    return `"${s.replace(/"/g, '""')}"`;
  };
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="bookings-${bk.todayLocal()}.csv"`);
  res.send('﻿' + [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n'));
});

function readBooking(body, existing = {}) {
  const b = { ...existing, ...body };
  return {
    room_id: Number(b.room_id), check_in: String(b.check_in || ''), check_out: String(b.check_out || ''),
    guests: Number(b.guests), name: String(b.name || '').trim().slice(0, 120), email: String(b.email || '').trim().slice(0, 160),
    phone: String(b.phone || '').trim().slice(0, 40), message: String(b.message || '').slice(0, 2000),
    breakfast: b.breakfast ? 1 : 0, spa: b.spa ? 1 : 0,
    status: STATUSES.includes(b.status) ? b.status : 'pending',
    admin_notes: String(b.admin_notes || '').slice(0, 4000),
    lang: b.lang === 'en' ? 'en' : 'ro',
    total: b.total === '' || b.total == null ? null : Number(b.total),
  };
}

function validateAdminBooking(b, excludeId, force) {
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(b.room_id);
  if (!room) return { error: 'Choose a room' };
  const dErr = bk.checkDates(b.check_in, b.check_out, { allowPast: true });
  if (dErr && dErr !== 'min_nights') return { error: 'Check the dates (check-out must be after check-in, max 30 nights)' };
  if (!b.name) return { error: 'Guest name is required' };
  if (!(b.guests >= 1 && b.guests <= 20)) return { error: 'Guests must be between 1 and 20' };
  if (b.guests > room.capacity && !force) return { error: `${room.name} fits up to ${room.capacity} guests`, conflict: true };
  if (['pending', 'confirmed'].includes(b.status) && !bk.isAvailable(room, b.check_in, b.check_out, excludeId) && !force)
    return { error: `${room.name} is fully booked or closed on some of these nights.`, conflict: true };
  return { room };
}

router.post('/bookings', (req, res) => {
  const b = readBooking(req.body);
  const result = db.transaction(() => {
    const v = validateAdminBooking(b, 0, !!req.body.force);
    if (v.error) return v;
    const total = b.total ?? bk.quote(v.room, b.check_in, b.check_out, b.guests, b.breakfast, b.spa).total;
    const ref = bk.newRef();
    const info = db.prepare(`INSERT INTO bookings (ref, room_id, check_in, check_out, guests, name, email, phone, message, breakfast, spa, total, status, source, admin_notes, lang)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'admin',?,?)`).run(ref, b.room_id, b.check_in, b.check_out, b.guests, b.name, b.email, b.phone,
      b.message, b.breakfast, b.spa, total, b.status, b.admin_notes, b.lang);
    return { id: info.lastInsertRowid };
  })();
  if (result.error) return res.status(result.conflict ? 409 : 400).json(result);
  res.json(db.prepare('SELECT * FROM bookings WHERE id = ?').get(result.id));
});

router.put('/bookings/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Booking not found' });
  const b = readBooking(req.body, existing);
  const result = db.transaction(() => {
    const v = validateAdminBooking(b, id, !!req.body.force);
    if (v.error) return v;
    const pricingChanged = ['room_id', 'check_in', 'check_out', 'guests', 'breakfast', 'spa'].some(k => String(b[k]) !== String(existing[k]));
    let total = b.total ?? existing.total;
    if (req.body.recalculate || (pricingChanged && req.body.total === undefined))
      total = bk.quote(v.room, b.check_in, b.check_out, b.guests, b.breakfast, b.spa).total;
    db.prepare(`UPDATE bookings SET room_id=?, check_in=?, check_out=?, guests=?, name=?, email=?, phone=?, message=?, breakfast=?, spa=?,
                total=?, status=?, admin_notes=?, lang=?, updated_at=datetime('now') WHERE id=?`)
      .run(b.room_id, b.check_in, b.check_out, b.guests, b.name, b.email, b.phone, b.message, b.breakfast, b.spa, total, b.status, b.admin_notes, b.lang, id);
    return { ok: true };
  })();
  if (result.error) return res.status(result.conflict ? 409 : 400).json(result);
  const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  if (existing.status !== updated.status && req.body.notifyGuest !== false) {
    if (updated.status === 'confirmed') mailer.guestEmail(updated, 'confirmed');
    if (updated.status === 'cancelled') mailer.guestEmail(updated, 'cancelled');
  }
  res.json(updated);
});

router.delete('/bookings/:id', (req, res) => {
  const info = db.prepare('DELETE FROM bookings WHERE id = ?').run(Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: 'Booking not found' });
  res.json({ ok: true });
});

router.post('/quote', (req, res) => {
  const b = readBooking(req.body);
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(b.room_id);
  if (!room || bk.checkDates(b.check_in, b.check_out, { allowPast: true }) === 'invalid_dates') return res.json({ total: null });
  const exclude = Number(req.body.id || 0);
  res.json({ ...bk.quote(room, b.check_in, b.check_out, b.guests, b.breakfast, b.spa), available: bk.isAvailable(room, b.check_in, b.check_out, exclude) });
});

/* ---------------- Availability calendar ---------------- */
router.get('/calendar', (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : bk.todayLocal().slice(0, 7);
  const start = month + '-01';
  const [y, m] = month.split('-').map(Number);
  const end = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const days = bk.nightsList(start, end);
  const rooms = db.prepare('SELECT * FROM rooms ORDER BY sort, id').all();
  const bookings = db.prepare(`SELECT id, ref, room_id, check_in, check_out, name, status, guests FROM bookings
                               WHERE status IN ('pending','confirmed','completed') AND check_in < ? AND check_out > ?`).all(end, start);
  const blocks = db.prepare('SELECT room_id, date, reason FROM blocks WHERE date >= ? AND date < ?').all(start, end);
  res.json({
    month, days, today: bk.todayLocal(),
    rooms: rooms.map(r => ({
      id: r.id, name: r.name, units: r.units, active: !!r.active,
      cells: days.map(d => {
        const here = bookings.filter(b => b.room_id === r.id && b.check_in <= d && b.check_out > d);
        const block = blocks.find(x => x.room_id === r.id && x.date === d);
        return {
          date: d,
          booked: here.length,
          blocked: !!block, reason: block ? block.reason : '',
          bookings: here.map(b => ({ id: b.id, ref: b.ref, name: b.name, status: b.status, start: b.check_in === d })),
        };
      }),
    })),
  });
});

router.post('/blocks', (req, res) => {
  const { action, reason } = req.body;
  const dates = (Array.isArray(req.body.dates) ? req.body.dates : []).filter(bk.isValidDate).slice(0, 400);
  const roomIds = req.body.room_id === 'all'
    ? db.prepare('SELECT id FROM rooms').all().map(r => r.id)
    : [Number(req.body.room_id)];
  if (!dates.length) return res.status(400).json({ error: 'No dates selected' });
  const block = db.prepare('INSERT OR REPLACE INTO blocks (room_id, date, reason) VALUES (?,?,?)');
  const unblock = db.prepare('DELETE FROM blocks WHERE room_id = ? AND date = ?');
  db.transaction(() => {
    for (const id of roomIds) for (const d of dates)
      action === 'unblock' ? unblock.run(id, d) : block.run(id, d, String(reason || '').slice(0, 200));
  })();
  res.json({ ok: true });
});

/* ---------------- Rooms ---------------- */
function readRoom(b) {
  const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map(s => String(s).trim()).filter(Boolean).slice(0, 20);
  const slug = String(b.slug || b.name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return {
    slug, name: String(b.name || '').trim().slice(0, 120), name_ro: String(b.name_ro || '').trim().slice(0, 120),
    badge: String(b.badge || '').slice(0, 40), badge_ro: String(b.badge_ro || '').slice(0, 40),
    description: String(b.description || '').slice(0, 2000), description_ro: String(b.description_ro || '').slice(0, 2000),
    amenities: JSON.stringify(list(b.amenities)), amenities_ro: JSON.stringify(list(b.amenities_ro)),
    image: String(b.image || '').slice(0, 300),
    capacity: Math.max(1, Math.min(20, Number(b.capacity) || 2)), units: Math.max(1, Math.min(100, Number(b.units) || 1)),
    price: Math.max(0, Number(b.price) || 0), weekend_price: b.weekend_price === '' || b.weekend_price == null ? null : Math.max(0, Number(b.weekend_price)),
    active: b.active ? 1 : 0, sort: Number(b.sort) || 0,
  };
}

router.get('/rooms', (req, res) => res.json(db.prepare('SELECT * FROM rooms ORDER BY sort, id').all().map(parseRoom)));

router.post('/rooms', (req, res) => {
  const r = readRoom({ active: 1, ...req.body });
  if (!r.name || !r.price) return res.status(400).json({ error: 'Name and price are required' });
  if (db.prepare('SELECT 1 FROM rooms WHERE slug = ?').get(r.slug)) r.slug += '-' + crypto.randomBytes(2).toString('hex');
  const info = db.prepare(`INSERT INTO rooms (slug,name,name_ro,badge,badge_ro,description,description_ro,amenities,amenities_ro,image,capacity,units,price,weekend_price,active,sort)
    VALUES (@slug,@name,@name_ro,@badge,@badge_ro,@description,@description_ro,@amenities,@amenities_ro,@image,@capacity,@units,@price,@weekend_price,@active,@sort)`).run(r);
  res.json(parseRoom(db.prepare('SELECT * FROM rooms WHERE id = ?').get(info.lastInsertRowid)));
});

router.put('/rooms/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Room not found' });
  const r = readRoom({ ...parseRoom(existing), ...req.body, slug: existing.slug });
  if (!r.name || !r.price) return res.status(400).json({ error: 'Name and price are required' });
  db.prepare(`UPDATE rooms SET name=@name,name_ro=@name_ro,badge=@badge,badge_ro=@badge_ro,description=@description,description_ro=@description_ro,
    amenities=@amenities,amenities_ro=@amenities_ro,image=@image,capacity=@capacity,units=@units,price=@price,weekend_price=@weekend_price,
    active=@active,sort=@sort WHERE id=${id}`).run(r);
  res.json(parseRoom(db.prepare('SELECT * FROM rooms WHERE id = ?').get(id)));
});

router.delete('/rooms/:id', (req, res) => {
  const id = Number(req.params.id);
  if (db.prepare('SELECT 1 FROM bookings WHERE room_id = ? LIMIT 1').get(id))
    return res.status(409).json({ error: 'This room has bookings. Hide it from the website instead (untick “Visible on website”).' });
  db.prepare('DELETE FROM rooms WHERE id = ?').run(id);
  res.json({ ok: true });
});

/* ---------------- Uploads & gallery ---------------- */
const ALLOWED = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif' };
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, Date.now().toString(36) + '-' + crypto.randomBytes(5).toString('hex') + ALLOWED[file.mimetype]),
  }),
  limits: { fileSize: 12 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => cb(null, !!ALLOWED[file.mimetype]),
});

router.post('/upload', upload.array('files', 20), (req, res) => {
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'Upload JPG, PNG, WebP or AVIF images (max 12 MB each)' });
  res.json({ files: req.files.map(f => '/uploads/' + f.filename) });
});

router.get('/gallery', (req, res) => res.json(db.prepare('SELECT * FROM gallery ORDER BY sort, id').all()));

router.post('/gallery', (req, res) => {
  const srcs = (Array.isArray(req.body.srcs) ? req.body.srcs : [req.body.src]).filter(s => typeof s === 'string' && s.startsWith('/'));
  if (!srcs.length) return res.status(400).json({ error: 'No image' });
  const max = db.prepare('SELECT COALESCE(MAX(sort),0) m FROM gallery').get().m;
  const ins = db.prepare('INSERT INTO gallery (src, title, title_ro, alt, alt_ro, category, sort) VALUES (?,?,?,?,?,?,?)');
  db.transaction(() => srcs.forEach((s, i) => ins.run(s, '', '', '', '', req.body.category || 'Pension', max + i + 1)))();
  res.json({ ok: true });
});

router.put('/gallery/:id', (req, res) => {
  const b = req.body; const s = (v, n = 200) => String(v ?? '').slice(0, n);
  db.prepare('UPDATE gallery SET title=?, title_ro=?, alt=?, alt_ro=?, category=?, visible=? WHERE id=?')
    .run(s(b.title), s(b.title_ro), s(b.alt), s(b.alt_ro), s(b.category, 40), b.visible ? 1 : 0, Number(req.params.id));
  res.json({ ok: true });
});

router.post('/gallery/reorder', (req, res) => {
  const ids = (req.body.ids || []).map(Number);
  const upd = db.prepare('UPDATE gallery SET sort = ? WHERE id = ?');
  db.transaction(() => ids.forEach((id, i) => upd.run(i, id)))();
  res.json({ ok: true });
});

router.delete('/gallery/:id', (req, res) => {
  const g = db.prepare('SELECT * FROM gallery WHERE id = ?').get(Number(req.params.id));
  if (!g) return res.status(404).json({ error: 'Not found' });
  db.prepare('DELETE FROM gallery WHERE id = ?').run(g.id);
  // Remove the uploaded file too, but only if nothing else still uses it.
  if (g.src.startsWith('/uploads/')) {
    const used = db.prepare('SELECT 1 FROM gallery WHERE src = ? UNION SELECT 1 FROM rooms WHERE image = ? UNION SELECT 1 FROM content WHERE value = ?').get(g.src, g.src, g.src);
    if (!used) fs.unlink(path.join(UPLOAD_DIR, path.basename(g.src)), () => {});
  }
  res.json({ ok: true });
});

/* ---------------- Website content ---------------- */
router.get('/content', (req, res) => res.json(db.prepare('SELECT * FROM content ORDER BY sort').all()));

router.put('/content', (req, res) => {
  const upd = db.prepare('UPDATE content SET value = ?, value_ro = ? WHERE key = ?');
  db.transaction(() => (req.body.items || []).forEach(it =>
    upd.run(String(it.value ?? '').slice(0, 20000), String(it.value_ro ?? '').slice(0, 20000), String(it.key))))();
  res.json({ ok: true });
});

/* ---------------- Settings ---------------- */
const SETTING_KEYS = ['currency_symbol', 'breakfast_price', 'spa_price', 'min_nights', 'max_nights', 'checkin_time', 'checkout_time', 'notify_email'];
router.get('/settings', (req, res) => res.json(getSettings()));
router.put('/settings', (req, res) => {
  const upd = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  db.transaction(() => SETTING_KEYS.forEach(k => { if (req.body[k] !== undefined) upd.run(k, String(req.body[k]).slice(0, 200)); }))();
  res.json(getSettings());
});

/* ---------------- Messages ---------------- */
router.get('/messages', (req, res) => res.json(db.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 500').all()));
router.put('/messages/:id', (req, res) => {
  db.prepare('UPDATE messages SET is_read = ? WHERE id = ?').run(req.body.is_read ? 1 : 0, Number(req.params.id));
  res.json({ ok: true });
});
router.delete('/messages/:id', (req, res) => {
  db.prepare('DELETE FROM messages WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Multer / unexpected errors → JSON
router.use((err, req, res, next) => {
  console.error(err);
  res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Image is larger than 12 MB' : 'Server error' });
});

module.exports = router;
