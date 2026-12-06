import assert from 'node:assert/strict';
import { diasPorAntiguedad, anioVacaciones, diasCorridos } from '../lib/vacaciones';

assert.equal(diasPorAntiguedad(null, 2026), null);
assert.equal(diasPorAntiguedad('2026-03-01', 2026), 14);
assert.equal(diasPorAntiguedad('2026-08-15', 2026), null, 'ingresó en la segunda mitad del año');
assert.equal(diasPorAntiguedad('2021-12-31', 2026), 14, 'exactamente 5 años');
assert.equal(diasPorAntiguedad('2021-12-30', 2026), 21, 'más de 5 años');
assert.equal(diasPorAntiguedad('2016-06-01', 2026), 28);
assert.equal(diasPorAntiguedad('2000-01-10', 2026), 35);
assert.equal(anioVacaciones('2027-01-15'), 2026);
assert.equal(anioVacaciones('2026-12-20'), 2026);
assert.equal(anioVacaciones('2026-05-02'), 2026);
assert.equal(diasCorridos('2026-12-20', '2027-01-02'), 14);
assert.equal(diasCorridos('2026-12-20', '2026-12-20'), 1);
console.log('vacaciones: 12 casos OK');
