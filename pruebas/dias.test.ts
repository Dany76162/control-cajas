import assert from 'node:assert/strict';
import { diaSemana, trabaja, resumenDias } from '../lib/dias';

assert.equal(diaSemana('2026-12-06'), 7); // domingo
assert.equal(diaSemana('2026-12-07'), 1); // lunes
assert.equal(diaSemana('2026-12-12'), 6); // sábado
assert.equal(trabaja(null, '2026-12-06'), true);
assert.equal(trabaja([1, 2, 3, 4, 5, 6], '2026-12-06'), false);
assert.equal(trabaja([1, 2, 3, 4, 5, 6], '2026-12-07'), true);
assert.equal(resumenDias(null), 'todos los días');
assert.equal(resumenDias([6, 1, 3]), 'Lun, Mié, Sáb');
console.log('dias: 8 casos OK');
