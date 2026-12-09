'use strict';
const nodemailer = require('nodemailer');
const config = require('../config');

let transport = null;
if (config.mail.host) {
  transport = nodemailer.createTransport({
    host: config.mail.host,
    port: config.mail.port,
    secure: config.mail.secure,
    auth: config.mail.user ? { user: config.mail.user, pass: config.mail.password } : undefined,
  });
}

async function send({ to, subject, text, html }) {
  if (!to) return;
  if (!transport) {
    console.log(`[mail disabled] to=${to} subject=${subject}`);
    return;
  }
  try {
    await transport.sendMail({ from: config.mail.from, to, subject, text, html });
  } catch (err) {
    console.error('[mail] failed:', err.message);
  }
}

function toAdmin(subject, text) {
  return send({ to: config.mail.adminTo, subject: `[BMGRAPHIC] ${subject}`, text });
}

module.exports = { send, toAdmin };
