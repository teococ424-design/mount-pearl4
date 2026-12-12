'use strict';
/**
 * Optional email notifications. Works only when SMTP_* variables are set
 * (see .env.example). Without them the site works normally; emails are skipped.
 */
const nodemailer = require('nodemailer');
const { getContent, getSettings, db } = require('./db');

let transport = null;
if (process.env.SMTP_HOST) {
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}
const FROM = process.env.MAIL_FROM || process.env.SMTP_USER || 'no-reply@mountainpearl.ro';

const T = {
  en: {
    received: (b) => `We received your booking request ${b.ref}`,
    confirmed: (b) => `Your stay is confirmed — ${b.ref}`,
    cancelled: (b) => `Booking ${b.ref} has been cancelled`,
    hello: 'Dear', receivedBody: 'Thank you for choosing Mountain Pearl. We have received your request and will confirm it within 24 hours.',
    confirmedBody: 'Wonderful news — your reservation is confirmed. We look forward to welcoming you.',
    cancelledBody: 'Your reservation has been cancelled. If this is unexpected, please contact us.',
    room: 'Room', dates: 'Dates', guests: 'Guests', total: 'Estimated total', sign: 'Warm regards,\nThe Mountain Pearl team',
  },
  ro: {
    received: (b) => `Am primit cererea de rezervare ${b.ref}`,
    confirmed: (b) => `Sejurul dumneavoastră este confirmat — ${b.ref}`,
    cancelled: (b) => `Rezervarea ${b.ref} a fost anulată`,
    hello: 'Stimate/Stimată', receivedBody: 'Vă mulțumim că ați ales Mountain Pearl. Am primit cererea și o vom confirma în cel mult 24 de ore.',
    confirmedBody: 'Vești minunate — rezervarea dumneavoastră este confirmată. Vă așteptăm cu drag.',
    cancelledBody: 'Rezervarea dumneavoastră a fost anulată. Dacă nu vă așteptați la acest lucru, vă rugăm să ne contactați.',
    room: 'Cameră', dates: 'Perioadă', guests: 'Oaspeți', total: 'Total estimativ', sign: 'Cu drag,\nEchipa Mountain Pearl',
  },
};

function bookingText(b, kind) {
  const lang = b.lang === 'en' ? 'en' : 'ro';
  const t = T[lang];
  const c = getContent(lang);
  const room = db.prepare('SELECT name, name_ro FROM rooms WHERE id = ?').get(b.room_id) || {};
  const s = getSettings();
  const body = [
    `${t.hello} ${b.name},`, '', t[kind + 'Body'], '',
    `${t.room}: ${(lang === 'ro' && room.name_ro) || room.name}`,
    `${t.dates}: ${b.check_in} → ${b.check_out}`,
    `${t.guests}: ${b.guests}`,
    `${t.total}: ${s.currency_symbol}${b.total}`,
    `Ref: ${b.ref}`, '', t.sign, `${c.phone} · ${c.email}`,
  ].join('\n');
  return { subject: t[kind](b), text: body };
}

async function send(to, subject, text) {
  if (!transport || !to) return;
  try { await transport.sendMail({ from: FROM, to, subject, text }); }
  catch (e) { console.error('Email failed:', e.message); }
}

function guestEmail(b, kind) { const m = bookingText(b, kind); return send(b.email, m.subject, m.text); }

function adminAlert(subject, text) {
  const to = getSettings().notify_email || process.env.NOTIFY_EMAIL;
  return send(to, subject, text);
}

module.exports = { guestEmail, adminAlert, enabled: () => !!transport };
