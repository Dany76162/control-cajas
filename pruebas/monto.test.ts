import assert from 'node:assert/strict';
import { parseMonto, formatMonto } from '../lib/monto';

const casos: [string, number | null][] = [
  ['850000', 850000], ['850.000', 850000], ['1.650.000', 1650000], ['850.000,50', 850000.5], ['850000,5', 850000.5],
  ['850000.50', 850000.5], ['$ 1.234', 1234], ['0', 0], ['1.5', 1.5], ['1.500', 1500],
  ['', null], ['abc', null], ['-5', null], ['1,2,3', null], ['12.34.56', null], ['1.234,567', null], ['85 mil', null],
];
for (const [e, s] of casos) assert.equal(parseMonto(e), s, `parseMonto(${JSON.stringify(e)})`);
assert.equal(formatMonto(1650000).replace(/\s/g, ' '), '$ 1.650.000');
assert.equal(formatMonto(850000.5).replace(/\s/g, ' '), '$ 850.000,50');
assert.equal(formatMonto(null), '—');
console.log(`monto: ${casos.length + 3} casos OK`);
