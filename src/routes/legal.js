'use strict';
const express = require('express');
const router = express.Router();

const pages = {
  'mentions-legales': 'Mentions légales',
  cgv: 'Conditions générales de vente',
  confidentialite: 'Politique de confidentialité',
  cookies: 'Politique de cookies',
};

for (const [slug, title] of Object.entries(pages)) {
  router.get(`/${slug}`, (req, res) => res.render(`legal/${slug}`, { title, updated: slug === 'cookies' ? '8 décembre 2026' : '29 novembre 2026' }));
}

module.exports = router;
