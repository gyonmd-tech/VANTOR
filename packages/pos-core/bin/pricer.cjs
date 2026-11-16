#!/usr/bin/env node
/**
 * Pricing companion for the Python simulator (spec m8 D3): prices register baskets with exactly
 * the code the register and the API use, so simulated offline receipts never differ from the
 * server's price (POS-R17). Line protocol on stdin/stdout, one JSON object per line:
 *   {"op":"context","key":"<pack id>","products":[…],"prices":{…},"promos":[…],"tax":{…}}  → {"ok":true}
 *   {"op":"price","key":"<pack id>","lines":[{productId,uomCode,qty,discPct}]}            → {"ok":true,"priced":[…],"total":"…"}
 * Errors answer {"ok":false,"error":"…"} and the process keeps running.
 */
const readline = require('node:readline');
const { priceLines, receiptFigures } = require('../dist/index.js');

const contexts = new Map();
const rl = readline.createInterface({ input: process.stdin });
const reply = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

rl.on('line', (line) => {
  if (!line.trim()) return;
  try {
    const m = JSON.parse(line);
    if (m.op === 'context') {
      const products = new Map(m.products.map((p) => [p.id, p]));
      contexts.set(m.key, { products, prices: m.prices, promos: m.promos, tax: m.tax });
      return reply({ ok: true });
    }
    if (m.op === 'price') {
      const c = contexts.get(m.key);
      if (!c) return reply({ ok: false, error: `unknown context ${m.key}` });
      const priced = priceLines(m.lines, { product: (id) => c.products.get(id), price: (p, u) => c.prices[`${p}|${u}`] ?? null, promos: c.promos });
      return reply({ ok: true, priced, ...receiptFigures(priced, c.tax) });
    }
    reply({ ok: false, error: `unknown op ${m.op}` });
  } catch (e) {
    reply({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});
