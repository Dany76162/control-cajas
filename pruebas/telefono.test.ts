import assert from 'node:assert/strict';
import { normalizarTelefono, mostrarTelefono } from '../lib/telefono';

const casos: [string, string | null][] = [
  ['11 5555-1234', '5491155551234'], ['011 5555 1234', '5491155551234'], ['+54 9 11 5555-1234', '5491155551234'],
  ['+54 11 5555 1234', '5491155551234'], ['5491155551234', '5491155551234'], ['2215551234', '5492215551234'],
  ['+598 99 123 456', '59899123456'], ['5555-1234', null], ['', null], ['abc', null], ['11 15 5555 1234', null],
];
for (const [e, s] of casos) assert.equal(normalizarTelefono(e), s, `normalizarTelefono(${JSON.stringify(e)})`);
assert.equal(mostrarTelefono('5491155551234'), '1155551234');
console.log(`telefono: ${casos.length + 1} casos OK`);
