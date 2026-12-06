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

import { correspondeEn, saldoAcumulado } from '../lib/vacaciones';
const emp = { fecha_ingreso: '2020-03-01', vacaciones_dias: null, vacaciones_inicial: 4 };
assert.equal(correspondeEn(emp, 2019), 0, 'antes de ingresar');
assert.equal(correspondeEn(emp, 2026), 21);
assert.equal(correspondeEn({ ...emp, fecha_ingreso: '2026-09-01' }, 2026), 0, 'proporcional: va en el saldo inicial');
assert.equal(correspondeEn({ ...emp, fecha_ingreso: null }, 2026), null);
assert.equal(correspondeEn({ ...emp, vacaciones_dias: 30 }, 2026), 30);
const tomados = new Map([[2026, 10], [2027, 25]]);
assert.deepEqual(saldoAcumulado(emp, tomados, 2026, 2026), { arrastre: 4, corresponden: 21, usados: 10, saldo: 15, vencidos: 0 });
assert.deepEqual(saldoAcumulado(emp, tomados, 2026, 2027), { arrastre: 15, corresponden: 21, usados: 25, saldo: 11, vencidos: 0 });
assert.deepEqual(saldoAcumulado(emp, tomados, 2026, 2028), { arrastre: 11, corresponden: 21, usados: 0, saldo: 32, vencidos: 0 });
assert.deepEqual(saldoAcumulado(emp, tomados, 2026, 2025), { arrastre: null, corresponden: 21, usados: 0, saldo: 21, vencidos: 0 }, 'antes del año de inicio no acumula');
assert.equal(saldoAcumulado({ ...emp, fecha_ingreso: null }, tomados, 2026, 2027).saldo, null);
assert.equal(saldoAcumulado({ ...emp, vacaciones_inicial: -3 }, new Map(), 2026, 2026).saldo, 18, 'saldo inicial negativo');
console.log('vacaciones acumuladas: 11 casos OK');

// Con tope de 7 días: de 2026 quedan 15, pasan 7 y vencen 8.
assert.deepEqual(saldoAcumulado(emp, tomados, 2026, 2027, 7), { arrastre: 7, corresponden: 21, usados: 25, saldo: 3, vencidos: 8 });
assert.deepEqual(saldoAcumulado(emp, tomados, 2026, 2028, 7), { arrastre: 3, corresponden: 21, usados: 0, saldo: 24, vencidos: 0 }, 'por debajo del tope pasa entero');
assert.deepEqual(saldoAcumulado(emp, tomados, 2026, 2026, 0), { arrastre: 4, corresponden: 21, usados: 10, saldo: 15, vencidos: 0 }, 'el saldo inicial no se recorta');
assert.equal(saldoAcumulado(emp, tomados, 2026, 2027, 0).arrastre, 0, 'tope 0: no pasa nada');
assert.equal(saldoAcumulado({ ...emp, vacaciones_inicial: -30 }, new Map(), 2026, 2027, 7).arrastre, -9, 'lo negativo pasa entero');
console.log('vacaciones con tope: 5 casos OK');

import { topeDe } from '../lib/vacaciones';
assert.equal(topeDe({ vacaciones_tope: null, vacaciones_sin_tope: false }, 7), 7);
assert.equal(topeDe({ vacaciones_tope: null, vacaciones_sin_tope: false }, null), null);
assert.equal(topeDe({ vacaciones_tope: 10, vacaciones_sin_tope: false }, 7), 10);
assert.equal(topeDe({ vacaciones_tope: 0, vacaciones_sin_tope: false }, 7), 0);
assert.equal(topeDe({ vacaciones_tope: 10, vacaciones_sin_tope: true }, 7), null);
console.log('tope por empleado: 5 casos OK');
