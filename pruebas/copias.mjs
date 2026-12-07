// Copias de seguridad: la automática, la manual, la descarga y la restauración completa.
import { createRequire } from 'module';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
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
