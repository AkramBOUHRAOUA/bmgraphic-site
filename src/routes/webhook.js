'use strict';
const express = require('express');
const { db } = require('../db');
const { provider } = require('../payments');
const orders = require('../services/orders');

const router = express.Router();

// Mollie posts "id=tr_xxx". We never trust the body: the payment is fetched from Mollie.
router.post('/mollie', async (req, res) => {
  const id = String((req.body && req.body.id) || '');
  if (!/^tr_[A-Za-z0-9]+$/.test(id)) return res.status(200).end();
  try {
    const row = db.prepare('SELECT id FROM orders WHERE payment_id = ?').get(id);
    if (!row) return res.status(200).end();
    const order = orders.getOrderById(row.id);
    const st = await provider().status(id);
    if (st.paid) await orders.markPaid(order, st);
    else if (st.failed && order.status === 'pending_payment') db.prepare("UPDATE orders SET status = 'payment_failed' WHERE id = ?").run(order.id);
    res.status(200).end();
  } catch (err) {
    console.error('[webhook]', err.message);
    res.status(500).end(); // Mollie retries later
  }
});

module.exports = router;
