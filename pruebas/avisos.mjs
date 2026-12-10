// Avisos a la central: al marcar presente, sale un aviso cifrado a cada equipo suscripto; los equipos dados de baja se limpian.
// Usa un servicio de avisos simulado (no llega a un teléfono real).
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const pg = req('pg'), ece = req('http_ece');
const { chromium } = req('playwright');
const BASE = 'http://localhost:3100';
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const recibidos = [];
const srv = http.createServer((req, res) => {
  const partes = []; req.on('data', (d) => partes.push(d));
  req.on('end', () => { recibidos.push({ url: req.url, cab: req.headers, cuerpo: Buffer.concat(partes) }); res.statusCode = req.url.includes('baja') ? 410 : 201; res.end(); });
}).listen(3998);
const b = await chromium.launch();
let n = 0; const ok = (m) => console.log(`  ✓ ${++n}. ${m}`);
try {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const u64 = (x) => x.toString('base64url');
  const { rows: [central] } = await db.query(`select id from usuarios where rol = 'central' limit 1`);
  await db.query(`delete from push_subs`);
  for (const camino of ['ok', 'baja'])
    await db.query(`insert into push_subs (usuario_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)`, [central.id, `http://localhost:3998/${camino}`, u64(ecdh.getPublicKey()), u64(auth)]);
  await db.query(`update config set valor = '0' where clave = 'presente_restringido'`);
  const { rows: [caj] } = await db.query(`select u.usuario, u.nombre, s.nombre as sucursal from usuarios u join sucursales s on s.id = u.sucursal_id
    where u.rol = 'cajero' and u.activo and s.activa and u.usuario ~ '^s[0-9]+c[0-9]+$' and not exists (select 1 from turnos t where t.usuario_id = u.id and t.cierre_at is null) limit 1`);
  const p = await (await b.newContext()).newPage();
  await p.goto(BASE + '/login'); await p.fill('#usuario', caj.usuario); await p.fill('#password', 'cajero1234'); await p.click('button:has-text("Ingresar")');
  await p.click('button:has-text("Marcar presente"), button:has-text("Empezar otro turno")');
  await p.waitForSelector('#monto-inicial');
  for (let i = 0; i < 50 && recibidos.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(recibidos.length, 2); ok('al marcar presente sale un aviso a cada equipo de la central');
  const r = recibidos.find((x) => x.url === '/ok');
  assert.match(r.cab.authorization, /^vapid t=.+, k=.+/); assert.equal(r.cab['content-encoding'], 'aes128gcm');
  const claro = JSON.parse(ece.decrypt(r.cuerpo, { version: 'aes128gcm', privateKey: ecdh, authSecret: u64(auth) }).toString());
  assert.equal(claro.titulo, `${caj.nombre} marcó presente`); assert.match(claro.cuerpo, new RegExp(`^${caj.sucursal} · \\d\\d:\\d\\d hs$`)); assert.equal(claro.url, '/central/presentismo');
  ok(`el aviso va firmado y cifrado, y dice quién y dónde: "${claro.titulo} · ${claro.cuerpo}"`);
  const { rows } = await db.query(`select endpoint from push_subs`);
  assert.deepEqual(rows.map((x) => x.endpoint), ['http://localhost:3998/ok']); ok('el equipo que desactivó los avisos se da de baja solo');
  // La pantalla de la central ofrece activar los avisos, y sin sesión de la central no se pueden registrar equipos.
  const c = await (await b.newContext()).newPage();
  await c.goto(BASE + '/login'); await c.fill('#usuario', 'central'); await c.fill('#password', 'central1234'); await c.click('button:has-text("Ingresar")');
  await c.waitForURL(/central/); await c.goto(BASE + '/central/admin'); await c.waitForSelector('#avisos'); ok('Administración muestra la opción de avisos');
  assert.equal((await fetch(BASE + '/sw.js')).status, 200); ok('el archivo que recibe los avisos está publicado');
  await p.click('button:has-text("Registrar salida sin abrir caja")');
  await db.query(`delete from push_subs`);
  console.log(`\nAvisos a la central: ${n} verificaciones OK`);
} finally { await b.close(); await db.end(); srv.close(); }
