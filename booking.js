'use strict';
/**
 * Availability and pricing engine.
 * A booking occupies the nights [check_in, check_out). Pending and confirmed
 * bookings both hold inventory, so two guests can never take the last room.
 */
const crypto = require('crypto');
const { db, getSettings } = require('./db');

const ACTIVE_STATUSES = ['pending', 'confirmed'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function addDays(s, n) {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Today's date in Romania (the guesthouse's local time). */
function todayLocal() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(new Date());
}

function nightsList(checkIn, checkOut) {
  const out = [];
  for (let d = checkIn; d < checkOut; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Occupancy per night for one room type, optionally ignoring one booking (when editing it). */
function occupancy(roomId, checkIn, checkOut, excludeId = 0) {
  const rows = db.prepare(`
    SELECT check_in, check_out FROM bookings
    WHERE room_id = ? AND status IN ('pending','confirmed')
      AND check_in < ? AND check_out > ? AND id != ?`).all(roomId, checkOut, checkIn, excludeId);
  const blocked = new Set(db.prepare('SELECT date FROM blocks WHERE room_id = ? AND date >= ? AND date < ?')
    .all(roomId, checkIn, checkOut).map(r => r.date));
  const nights = nightsList(checkIn, checkOut);
  return nights.map(date => ({
    date,
    booked: rows.filter(b => b.check_in <= date && b.check_out > date).length,
    blocked: blocked.has(date),
  }));
}

function isAvailable(room, checkIn, checkOut, excludeId = 0) {
  return occupancy(room.id, checkIn, checkOut, excludeId)
    .every(n => !n.blocked && n.booked < room.units);
}

/** Friday and Saturday nights use the weekend price when one is set. */
function quote(room, checkIn, checkOut, guests, breakfast, spa) {
  const s = getSettings();
  const nights = nightsList(checkIn, checkOut);
  let roomTotal = 0;
  for (const n of nights) {
    const dow = new Date(n + 'T00:00:00Z').getUTCDay();
    const weekend = (dow === 5 || dow === 6) && room.weekend_price;
    roomTotal += weekend ? room.weekend_price : room.price;
  }
  const breakfastTotal = breakfast ? Number(s.breakfast_price) * guests * nights.length : 0;
  const spaTotal = spa ? Number(s.spa_price) : 0;
  return {
    nights: nights.length,
    roomTotal,
    breakfastTotal,
    spaTotal,
    total: Math.round((roomTotal + breakfastTotal + spaTotal) * 100) / 100,
  };
}

/** Validates stay dates. Returns an error key or null. */
function checkDates(checkIn, checkOut, { allowPast = false } = {}) {
  if (!isValidDate(checkIn) || !isValidDate(checkOut)) return 'invalid_dates';
  if (checkOut <= checkIn) return 'invalid_dates';
  if (!allowPast && checkIn < todayLocal()) return 'past_dates';
  const s = getSettings();
  const n = nightsList(checkIn, checkOut).length;
  if (n < Number(s.min_nights || 1)) return 'min_nights';
  if (n > Number(s.max_nights || 30)) return 'max_nights';
  return null;
}

function newRef() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let ref = 'MP-';
    for (const b of crypto.randomBytes(6)) ref += alphabet[b % alphabet.length];
    if (!db.prepare('SELECT 1 FROM bookings WHERE ref = ?').get(ref)) return ref;
  }
}

module.exports = { ACTIVE_STATUSES, isValidDate, addDays, todayLocal, nightsList, occupancy, isAvailable, quote, checkDates, newRef };
