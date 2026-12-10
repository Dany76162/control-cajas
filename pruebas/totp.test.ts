import assert from 'assert';
import { codigoEn, verificarCodigo, nuevoSecreto, pasoActual, enlaceApp } from '../lib/totp';

// Vectores oficiales del RFC 6238 (SHA1, secreto "12345678901234567890"), recortados a 6 dígitos.
const S = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
assert.equal(codigoEn(S, Math.floor(59 / 30)), '287082');
assert.equal(codigoEn(S, Math.floor(1111111109 / 30)), '081804');
assert.equal(codigoEn(S, Math.floor(1234567890 / 30)), '005924');
assert.equal(codigoEn(S, Math.floor(2000000000 / 30)), '279037');

const ms = 1_700_000_000_000, paso = pasoActual(ms);
assert.equal(verificarCodigo(S, codigoEn(S, paso), null, ms), paso);
assert.equal(verificarCodigo(S, ' ' + codigoEn(S, paso).slice(0, 3) + ' ' + codigoEn(S, paso).slice(3), null, ms), paso, 'acepta espacios');
assert.equal(verificarCodigo(S, codigoEn(S, paso - 1), null, ms), paso - 1, 'acepta 30 segundos antes');
assert.equal(verificarCodigo(S, codigoEn(S, paso + 1), null, ms), paso + 1, 'acepta 30 segundos después');
assert.equal(verificarCodigo(S, codigoEn(S, paso - 5), null, ms), null, 'un código viejo no vale');
assert.equal(verificarCodigo(S, codigoEn(S, paso), paso, ms), null, 'el mismo código no vale dos veces');
assert.equal(verificarCodigo(S, '12345', null, ms), null);
assert.equal(verificarCodigo(S, 'abcdef', null, ms), null);
assert.match(nuevoSecreto(), /^[A-Z2-7]{32}$/);
assert.notEqual(nuevoSecreto(), nuevoSecreto());
assert.ok(enlaceApp(S, 'central', 'DSAI').startsWith('otpauth://totp/DSAI%3Acentral?secret=' + S));
console.log('Segundo paso (códigos): OK');
