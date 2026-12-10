// Segundo paso de la central: activarlo con el QR, entrar con contraseña + código, y que sin el código no se entre.
import { createRequire } from 'module';
import assert from 'assert';
import { createHmac } from 'crypto';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { Client } = require('pg');

const BASE = process.env.BASE ?? 'http://localhost:3100';
let n = 0; const ok = (t) => console.log(`  ✓ ${++n}. ${t}`);
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function codigo(secreto, paso) {
  let bits = ''; for (const c of secreto) bits += ABC.indexOf(c).toString(2).padStart(5, '0');
  const k = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(paso));
  const h = createHmac('sha1', k).update(m).digest(), o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const paso = () => Math.floor(Date.now() / 30000);

const db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
const entrar = async () => { await p.goto(BASE + '/login'); await p.fill('#usuario', 'central'); await p.fill('#password', 'central1234'); await p.click('button:has-text("Ingresar")'); };
try {
  await db.query(`update usuarios set totp_activo = false, totp_secreto = null, totp_ultimo = null`);
  await entrar(); await p.waitForURL(/\/central/);
  await p.goto(BASE + '/central/admin');
  await p.click('#segundo-paso button:has-text("Activar el segundo paso")');
  await p.waitForSelector('#segundo-paso .qr svg');
  const { rows: [u] } = await db.query(`select totp_secreto, totp_activo from usuarios where usuario = 'central'`);
  assert.match(u.totp_secreto, /^[A-Z2-7]{32}$/); assert.equal(u.totp_activo, false);
  assert.equal((await p.locator('.clave-app').innerText()).replace(/\s/g, ''), u.totp_secreto); ok('muestra el QR y la clave para la app; todavía no queda activado');
  await p.fill('#activar-codigo', '000000'); await p.click('#segundo-paso button:has-text("Activar")');
  await p.waitForSelector('#segundo-paso .err'); ok('con un código equivocado no se activa');
  await p.fill('#activar-codigo', codigo(u.totp_secreto, paso())); await p.click('#segundo-paso button:has-text("Activar")');
  await p.waitForSelector('text=✔ Activado en este usuario');
  assert.equal((await db.query(`select totp_activo from usuarios where usuario = 'central'`)).rows[0].totp_activo, true); ok('con el código correcto queda activado');

  await p.click('button:has-text("Salir")'); await p.waitForURL(/login/);
  await entrar(); await p.waitForURL(/login\/codigo/); ok('con la contraseña bien, pide el código del celular');
  await p.goto(BASE + '/central'); await p.waitForURL(/login/); assert.ok(!/\/central/.test(p.url())); ok('sin el código no se puede abrir el panel');
  await p.goto(BASE + '/login/codigo');
  await p.fill('#codigo', '123456'); await p.click('button:has-text("Entrar")'); await p.waitForSelector('.err'); ok('un código equivocado no deja entrar');
  await db.query(`update usuarios set totp_ultimo = null where usuario = 'central'`);
  const bueno = codigo(u.totp_secreto, paso());
  await p.fill('#codigo', bueno); await p.click('button:has-text("Entrar")'); await p.waitForURL(/\/central/); ok('con el código correcto entra');

  await p.click('button:has-text("Salir")'); await p.waitForURL(/login/);
  await entrar(); await p.waitForURL(/login\/codigo/);
  await p.fill('#codigo', bueno); await p.click('button:has-text("Entrar")'); await p.waitForSelector('.err'); ok('el mismo código no sirve dos veces');
  for (let i = 0; i < 4; i++) { await p.fill('#codigo', '111111'); await p.click('button:has-text("Entrar")'); await p.waitForTimeout(400); }
  await p.fill('#codigo', '111111'); await p.click('button:has-text("Entrar")'); await p.waitForURL(/\/login$/); ok('después de 5 códigos equivocados hay que empezar de nuevo con la contraseña');

  await db.query(`update usuarios set totp_ultimo = null where usuario = 'central'`);
  await entrar(); await p.waitForURL(/login\/codigo/);
  await p.fill('#codigo', codigo(u.totp_secreto, paso())); await p.click('button:has-text("Entrar")'); await p.waitForURL(/\/central/);
  await p.goto(BASE + '/central/admin'); await p.click('#segundo-paso summary:has-text("Desactivar")');
  await p.fill('#quitar-codigo', '000000'); await p.click('#segundo-paso button:has-text("Desactivar")'); await p.waitForSelector('#segundo-paso .err'); ok('para desactivarlo también pide un código válido');
  await db.query(`update usuarios set totp_ultimo = null where usuario = 'central'`);
  await p.fill('#quitar-codigo', codigo(u.totp_secreto, paso())); await p.click('#segundo-paso button:has-text("Desactivar")');
  await p.waitForSelector('#segundo-paso button:has-text("Activar el segundo paso")');
  await p.click('button:has-text("Salir")'); await p.waitForURL(/login/); await entrar(); await p.waitForURL(/\/central/); ok('desactivado, vuelve a entrar solo con la contraseña');
  console.log(`Segundo paso: ${n} verificaciones OK`);
} finally {
  await db.query(`update usuarios set totp_activo = false, totp_secreto = null, totp_ultimo = null`);
  await db.end(); await b.close();
}
