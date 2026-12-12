'use strict';
/**
 * Admin authentication: bcrypt-hashed passwords, random session tokens stored
 * (hashed) in the database, HttpOnly + SameSite=Strict cookies.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
const { db } = require('./db');

const COOKIE = 'mp_admin';
const SESSION_HOURS = 12;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** First run: create the admin account from env vars, or a random password saved to data/. */
function ensureAdmin() {
  if (db.prepare('SELECT COUNT(*) n FROM admins').get().n > 0) return;
  const username = process.env.ADMIN_USER || 'admin';
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    password = crypto.randomBytes(9).toString('base64url');
    const file = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'FIRST-LOGIN.txt');
    fs.writeFileSync(file, `Admin login for /admin\nUsername: ${username}\nPassword: ${password}\n\nChange this password in Settings after logging in, then delete this file.\n`);
    console.log(`\n  ▸ Admin account created. Username: ${username}  Password: ${password}\n    (also saved to ${file})\n`);
  }
  db.prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)').run(username, bcrypt.hashSync(password, 12));
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function cookieFlags(req) {
  const secure = req.secure || process.env.NODE_ENV === 'production';
  return `Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

function login(req, res, username, password) {
  const admin = db.prepare('SELECT * FROM admins WHERE username = ?').get(String(username || ''));
  // Always run bcrypt so response time does not reveal whether the user exists.
  const ok = bcrypt.compareSync(String(password || ''), admin ? admin.password_hash : '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
  if (!admin || !ok) return null;
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, admin_id, expires_at) VALUES (?,?,?)')
    .run(sha256(token), admin.id, Date.now() + SESSION_HOURS * 3600e3);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; ${cookieFlags(req)}; Max-Age=${SESSION_HOURS * 3600}`);
  return { id: admin.id, username: admin.username };
}

function logout(req, res) {
  const token = parseCookies(req)[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.setHeader('Set-Cookie', `${COOKIE}=; ${cookieFlags(req)}; Max-Age=0`);
}

function currentAdmin(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  return db.prepare(`SELECT a.id, a.username FROM sessions s JOIN admins a ON a.id = s.admin_id
                     WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), Date.now()) || null;
}

/** Middleware: requires a valid session; blocks cross-site state-changing requests. */
function requireAdmin(req, res, next) {
  const admin = currentAdmin(req);
  if (!admin) return res.status(401).json({ error: 'Not signed in' });
  if (req.method !== 'GET') {
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'Bad origin' });
  }
  req.admin = admin;
  next();
}

function changePassword(adminId, current, next) {
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(adminId);
  if (!admin || !bcrypt.compareSync(String(current || ''), admin.password_hash)) return 'Current password is incorrect';
  if (typeof next !== 'string' || next.length < 10) return 'New password must be at least 10 characters';
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(next, 12), adminId);
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(adminId); // sign out other devices
  return null;
}

module.exports = { ensureAdmin, login, logout, currentAdmin, requireAdmin, changePassword };
