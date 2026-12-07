// Copias de seguridad: la automática, la manual, la descarga y la restauración completa.
import { createRequire } from 'module';
import assert from 'node:assert';
import { execFileSync, execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createServer } from 'node:http';
const req = createRequire(import.meta.url);
const { chromium } = req('playwright');
const pg = req(process.cwd() + '/node_modules/pg');
const B = process.env.BASE || 'http://localhost:3100';
const DIR = process.cwd() + '/datos/copias';
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const archivo = `copia_${hoy}.jsonl.gz`;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const uno = async (sql) => (await db.query(sql)).rows[0];
let n = 0; const ok = (m) => console.log(`  ✓ ${++n}. ${m}`);

// La automática corre sola a los 30 segundos de arrancar.
for (let i = 0; i < 45 && !existsSync(`${DIR}/${archivo}`); i++) await new Promise((r) => setTimeout(r, 1000));
assert.ok(existsSync(`${DIR}/${archivo}`), 'la copia automática existe');
ok('la copia automática se hizo sola al arrancar');

assert.equal((await fetch(`${B}/central/copia?archivo=${archivo}`)).status, 401);
ok('sin sesión de la central no se puede descargar');

const b = await chromium.launch();
const p = await b.newPage();
await p.goto(B + '/login');
await p.fill('#usuario', 'central'); await p.fill('#password', 'central1234'); await p.click('main button.btn');
await p.waitForURL('**/central');
await p.goto(B + '/central/admin');
await p.waitForSelector('text=Copias de seguridad');
// Un dato nuevo y después copia manual: tiene que quedar adentro.
await db.query(`insert into feriados (fecha, nombre) values ('2031-01-01', 'Feriado de prueba')`);
await p.click('text=Hacer una copia ahora');
await p.waitForSelector('text=Copia hecha.');
const href = await p.getAttribute('a:has-text("Descargar")', 'href');
const r = await p.context().request.get(B + href);
assert.equal(r.status(), 200);
const lineas = gunzipSync(await r.body()).toString().trim().split('\n').map((l) => JSON.parse(l));
assert.equal(lineas[0].copia, 1);
assert.ok(lineas.some((l) => l.t === 'feriados' && l.f.some((f) => f.nombre === 'Feriado de prueba')));
assert.ok(!lineas.some((l) => l.t === 'sesiones'), 'las sesiones no se copian');
assert.equal((await p.context().request.get(`${B}/central/copia?archivo=../../etc/passwd`)).status(), 400);
ok('la copia manual incluye lo último cargado, se descarga y no deja pedir otros archivos');

// Envío a Drive, contra un Google simulado que se comporta como la aplicación web de Apps Script.
const clave = (await uno(`select valor from config where clave = 'drive_clave'`)).valor;
const recibidos = []; let modo = 'bien';
const falso = createServer((q, r) => {
  let c = ''; q.on('data', (x) => (c += x)); q.on('end', () => {
    const d = JSON.parse(c);
    r.setHeader('Content-Type', 'application/json');
    if (modo === 'caido') { r.statusCode = 500; return r.end('x'); }
    if (d.clave !== clave) return r.end(JSON.stringify({ ok: false, error: 'clave' }));
    if (d.nombre) recibidos.push({ nombre: d.nombre, datos: Buffer.from(d.datos, 'base64') });
    r.end(JSON.stringify({ ok: true }));
  });
}).listen(3199);
assert.match(await p.inputValue('#drive-codigo'), new RegExp(`CLAVE = '${clave}'`));
await p.fill('#drive-url', 'https://ejemplo.com/cualquiera'); await p.click('text=Conectar Drive');
await p.waitForSelector('text=Esa no es la dirección de la aplicación web');
ok('no acepta una dirección que no sea la de la aplicación de Google');
await p.fill('#drive-url', 'http://localhost:3199/exec'); await p.click('text=Conectar Drive');
await p.waitForSelector('text=Drive conectado');
assert.equal(recibidos.length, 1); assert.equal(recibidos[0].nombre, archivo);
assert.equal(JSON.parse(gunzipSync(recibidos[0].datos).toString().split('\n')[0]).copia, 1);
ok('al conectar Drive se manda la última copia, completa y legible');
await p.reload(); await p.waitForSelector('text=Conectado. Cada copia nueva se manda sola');
await p.click('text=Hacer una copia ahora'); await p.waitForSelector('text=Copia hecha y enviada a Drive.');
assert.equal(recibidos.length, 2);
ok('cada copia nueva se manda a Drive');
modo = 'caido';
await p.click('text=Hacer una copia ahora'); await p.waitForSelector('text=La copia se hizo, pero no se pudo mandar a Drive');
await p.reload(); await p.waitForSelector('text=La última copia no se pudo mandar a Drive');
ok('si Google falla, la copia local se hace igual y el aviso queda a la vista');
modo = 'bien';
await new Promise((res, rej) => execFile('npx', ['tsx', '-e', "import('./lib/copias').then(async (m) => { await m.enviarPendienteADrive(); process.exit(0); })"], { env: { ...process.env, COOKIE_INSEGURA: '1' } }, (e) => (e ? rej(e) : res())));
assert.equal(recibidos.length, 3);
assert.equal((await uno(`select valor from config where clave = 'drive_error'`)).valor, '');
ok('el reintento automático manda la copia que había quedado pendiente');
await p.reload(); await p.fill('#drive-url', ''); await p.click('section:has-text("Copias de seguridad") >> button:text-is("Guardar")');
await p.waitForSelector('text=Envío a Drive desconectado.');
await p.click('text=Hacer una copia ahora'); await p.waitForSelector('text=Copia hecha.');
assert.equal(recibidos.length, 3);
ok('desconectado, deja de mandar');
falso.close();
await b.close();

// Foto del estado, desastre y restauración.
const TABLAS = ['sucursales', 'cajas', 'usuarios', 'turnos', 'cargas', 'correcciones', 'licencias', 'feriados', 'equipos', 'config'];
const huella = async () => Object.fromEntries(await Promise.all(TABLAS.map(async (t) => [t, (await uno(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${t} x`))])));
const antes = await huella();
assert.ok(antes.turnos.n > 0 && antes.cargas.n > 0 && antes.usuarios.n > 5);
await db.query(`truncate cargas, correcciones, turnos, licencias, feriados restart identity cascade`);
await db.query(`update usuarios set nombre = 'ROTO', dias = null`);
await db.query(`update sucursales set nombre = 'ROTA'`);
await db.query(`delete from config where clave = 'monto_inicial'`);
const migrar = (env) => execFileSync('npx', ['tsx', 'scripts/migrar.ts'], { env: { ...process.env, ...env }, encoding: 'utf8' });
let salida = migrar({ RESTAURAR_COPIA: '1999-01-01' });
assert.match(salida, /no existe la copia/);
assert.equal((await uno(`select count(*)::int as n from turnos`)).n, 0);
ok('pedir una copia que no existe no toca nada');
salida = migrar({ RESTAURAR_COPIA: hoy });
assert.match(salida, /restaurada/);
assert.deepEqual(await huella(), antes);
ok(`la restauración deja las ${TABLAS.length} tablas idénticas a como estaban (${antes.turnos.n} turnos, ${antes.cargas.n} tickets)`);
assert.ok(readdirSync(DIR).some((f) => f.startsWith('antes_de_restaurar_')));
ok('antes de restaurar se guarda el estado que había');
const nueva = await uno(`insert into sucursales (nombre, direccion, localidad) values ('Nueva', 'x', 'x') returning id`);
assert.ok(nueva.id > (await uno(`select max(id) as m from sucursales where nombre <> 'Nueva'`)).m);
await db.query(`delete from sucursales where id = ${nueva.id}`);
ok('después de restaurar se pueden seguir cargando datos (los contadores siguen bien)');
await db.query(`update sucursales set nombre = 'CAMBIO POSTERIOR' where id = 1`);
salida = migrar({ RESTAURAR_COPIA: hoy });
assert.match(salida, /ya se restauró/);
assert.equal((await uno(`select nombre from sucursales where id = 1`)).nombre, 'CAMBIO POSTERIOR');
ok('con la variable olvidada, no vuelve a restaurar ni pisa lo nuevo');
await db.end();
console.log(`Copias de seguridad: ${n} verificaciones OK`);
