// Prueba de punta a punta contra la app corriendo (BASE) y su base de datos (DATABASE_URL).
import { createRequire } from 'node:module';
import pg from 'pg';
import ExcelJS from 'exceljs';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:3100';
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const b = await chromium.launch();
let n = 0;
const ok = (m) => console.log(`  ✓ ${++n}. ${m}`);

async function entrar(usuario, pass) {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await p.goto(BASE + '/login');
  await p.fill('#usuario', usuario);
  await p.fill('#password', pass);
  await p.click('button:has-text("Ingresar")');
  return p;
}
const texto = (p) => p.locator('main').innerText();

try {
  // s1c2 queda sin caja fija para probar la elección manual y el cambio de turno
  await db.query(`update config set valor = 'Pago Fácil, Western Union' where clave = 'tipos_ticket'`); // el flujo se prueba con dos tipos
  await db.query(`update usuarios set caja_id = null where usuario = 's1c2'`);
  // Acceso
  let p = await (await b.newContext()).newPage();
  await p.goto(BASE + '/central');
  assert.match(p.url(), /\/login$/); ok('sin sesión, /central manda al ingreso');
  p = await entrar('s1c1', 'incorrecta');
  await p.waitForSelector('.err');
  assert.match(await texto(p), /incorrectos/); ok('contraseña incorrecta: mensaje de error');

  // Cajero A: día completo
  const a = await entrar('s1c1', 'cajero1234');
  await a.waitForURL(/\/caja$/); ok('el cajero entra a su pantalla');
  assert.match(await texto(a), /Sucursal 1, caja 1/); ok('al ingresar ya se identifica su caja asignada');
  await a.goto(BASE + '/central'); await a.waitForURL(/\/caja$/); ok('el cajero no puede ver el panel de la central');
  await a.click('button:has-text("Marcar presente")');
  await a.waitForSelector('#monto-inicial');
  assert.equal(await a.locator('#caja_id').count(), 0); assert.match(await texto(a), /Tu caja: Caja 1/); ok('con caja asignada no hay que elegirla');
  assert.match(await texto(a), /Marcado el \d\d\/\d\d\/\d{4} a las \d\d:\d\d en Sucursal 1/); ok('presente con hora y sucursal');
  assert.equal(await a.inputValue('#monto-inicial'), '5000'); ok('el cambio inicial viene cargado con el valor configurado (5.000)');
  await a.fill('#monto-inicial', 'treinta mil'); await a.click('button:has-text("Abrir caja")');
  await a.waitForSelector('.err'); ok('monto con letras: rechazado');
  await a.fill('#monto-inicial', '30.000'); await a.click('button:has-text("Abrir caja")');
  await a.waitForSelector('#monto-conteo');
  assert.match(await texto(a), /Caja 1 abierta el \d\d\/\d\d\/\d{4} a las \d\d:\d\d con \$\s30\.000/); ok('apertura de caja con día, hora y cambio inicial');

  // Cajero B no puede abrir la misma caja
  const c = await entrar('s1c2', 'cajero1234');
  await c.click('button:has-text("Marcar presente")');
  await c.waitForSelector('#caja_id');
  assert.equal(await c.locator('#caja_id option', { hasText: 'Caja 1 (abierta por Cajero 1-1)' }).evaluate((e) => e.disabled), true); ok('la caja ocupada aparece bloqueada para otro cajero');
  const tb = (await db.query(`select t.id, t.sucursal_id from turnos t join usuarios u on u.id=t.usuario_id where u.usuario='s1c2'`)).rows[0];
  const c1 = (await db.query(`select id from cajas where sucursal_id=$1 and numero=1`, [tb.sucursal_id])).rows[0].id;
  await assert.rejects(db.query(`update turnos set caja_id=$1, apertura_at=now() where id=$2`, [c1, tb.id]), /turnos_caja_abierta/); ok('la base impide dos turnos abiertos en la misma caja');

  await a.fill('#monto-conteo', '850.000,50'); await a.click('button:has-text("Cargar conteo")');
  await a.waitForSelector('text=Cargado a las');
  assert.match(await texto(a), /\$\s850\.000,50 contados/); ok('conteo del mediodía con centavos');
  await a.fill('#monto-cierre-0', '100'); await a.fill('#monto-cierre-1', '0'); await a.fill('#boletas-cierre-0', '20'); await a.fill('#boletas-cierre-1', '3'); await a.check('#confirmo'); await a.click('button:has-text("Cerrar caja")');
  await a.waitForSelector('text=no puede ser menor'); ok('cierre menor que el conteo: rechazado');
  await a.fill('#monto-cierre-0', '1000000'); await a.fill('#monto-cierre-1', '650000'); await a.fill('#boletas-cierre-0', '20'); await a.fill('#boletas-cierre-1', '3'); await a.click('button:has-text("Cerrar caja")');
  await a.waitForSelector('text=Marcá la casilla'); ok('cierre sin confirmar: rechazado');
  await a.fill('#monto-cierre-0', '1.000.000'); await a.fill('#monto-cierre-1', '650.000'); await a.fill('#boletas-cierre-0', '20'); await a.fill('#boletas-cierre-1', '3'); await a.check('#confirmo'); await a.click('button:has-text("Cerrar caja")');
  await a.waitForSelector('text=Tus turnos cerrados de hoy');
  assert.match(await texto(a), /caja 1: de \d\d:\d\d a \d\d:\d\d, \$\s1\.650\.000/); ok('cierre de caja con el total');

  // Cambio de turno: B toma la caja 1
  await c.reload();
  await c.selectOption('#caja_id', { label: 'Caja 1' });
  await c.fill('#monto-inicial', '20000'); await c.click('button:has-text("Abrir caja")');
  await c.waitForSelector('#monto-conteo'); ok('cambio de turno: otro cajero abre la misma caja después del cierre');
  // Tickets uno por uno, con foto, y anulación
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await c.fill('#ticket-monto', '100.000');
  await c.waitForSelector('text=Vas a cargar');
  assert.ok(await c.locator('button:has-text("Cargar ticket")').isDisabled(), 'sin elegir el tipo no se puede cargar');
  await c.check('#ticket-tipo-0');
  await c.setInputFiles('#ticket-foto', { name: 'ticket.png', mimeType: 'image/png', buffer: png });
  await c.click('button:has-text("Cargar ticket")');
  await c.waitForSelector('text=Ticket de Pago Fácil de');
  await c.waitForSelector('text=Llevás 1 ticket por');
  await c.waitForSelector('a:has-text("Ver foto")'); ok('ticket con foto cargado desde el formulario');
  await c.fill('#ticket-monto', '2.000.000'); await c.check('#ticket-tipo-1'); await c.click('button:has-text("Cargar ticket")');
  await c.waitForSelector('text=Llevás 2 tickets por');
  await c.fill('#ticket-monto', '200000'); await c.check('#ticket-tipo-1'); await c.click('button:has-text("Cargar ticket")');
  await c.waitForSelector('text=Llevás 3 tickets por');
  assert.match((await c.locator('.total-turno').innerText()).replace(/\s+/g, ' '), /3 tickets cargados \$\s2\.300\.000/); ok('los tickets se van sumando');
  assert.match((await c.locator('.por-tipo:not(.hoy)').innerText()).replace(/\s+/g, ' '), /Western Union: \$\s2\.200\.000 \(2\).*Pago Fácil: \$\s100\.000 \(1\)/); ok('el cajero ve el total separado por Pago Fácil y Western Union');
  const malo = c.locator('.tickets li', { hasText: '2.000.000' });
  await malo.locator('summary').click();
  await malo.locator('input[name=motivo]').fill('Puse un cero de más');
  await malo.locator('button').click();
  await c.waitForSelector('text=Anulado: Puse un cero de más');
  assert.match((await c.locator('.total-turno').innerText()).replace(/\s+/g, ' '), /2 tickets cargados \$\s300\.000/); ok('ticket anulado: queda a la vista y sale de la suma');
  await c.fill('#monto-conteo', '300000'); await c.click('button:has-text("Cargar conteo")');
  await c.waitForSelector('text=Cargado a las');

  // Presente y salida sin caja
  const d = await entrar('s2c1', 'cajero1234');
  await d.click('button:has-text("Marcar presente")');
  await d.click('button:has-text("Registrar salida sin abrir caja")');
  await d.waitForSelector('text=sin caja'); ok('presente y salida sin abrir caja');

  // Turno viejo sin cerrar
  await db.query(`insert into turnos (fecha, usuario_id, sucursal_id, caja_id, presente_at, apertura_at, monto_inicial)
    select current_date - 2, u.id, u.sucursal_id, c.id, now() - interval '2 days', now() - interval '2 days', 10000
    from usuarios u join cajas c on c.sucursal_id = u.sucursal_id and c.numero = 4 where u.usuario = 's3c4'`);
  const v = await entrar('s3c4', 'cajero1234');
  await v.waitForSelector('.aviso.crit'); assert.match(await texto(v), /quedó abierto desde el/); ok('el cajero ve el aviso de turno sin cerrar de otro día');

  // Central
  const m = await entrar('central', 'central1234');
  await m.waitForURL(/\/central$/);
  let t = await texto(m);
  assert.match(t, /Recaudado hoy\s+\$\s1\.950\.000/); ok('la central ve el total: 1.650.000 cerrado + 300.000 en tickets');
  assert.match(t, /Turnos sin cerrar de días anteriores/); ok('la central ve el aviso del turno sin cerrar');
  const fila = (await m.locator('summary', { hasText: 'Sucursal 1' }).innerText()).replace(/\s+/g, ' ');
  assert.match(fila, /Olavarría 400, Villa Celina 2 1 \/ 8 2 \$\s1\.950\.000/); ok('fila de la sucursal: presentes, cajas abiertas, tickets y recaudado');

  // Excel
  const hoy = (await db.query(`select (now() at time zone 'America/Argentina/Buenos_Aires')::date::text as h`)).rows[0].h;
  const r = await m.context().request.get(`${BASE}/central/exportar?desde=${hoy}&hasta=${hoy}`);
  assert.equal(r.status(), 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await r.body());
  const ws = wb.getWorksheet('Turnos');
  assert.equal(ws.rowCount, 4);
  assert.equal(ws.getRow(2).getCell(13).value, 1650000);
  assert.equal(wb.getWorksheet('Resumen por sucursal').getRow(2).getCell(6).value, 1950000); assert.equal(wb.getWorksheet('Tickets').rowCount, 4);
  const hp = wb.getWorksheet('Presentismo');
  assert.equal(hp.rowCount, 49); assert.equal(hp.getRow(49).getCell(6).value, 'Sin marcar'); ok('Excel: 3 turnos del día, sus tickets y resumen por sucursal');
  const sin = await (await b.newContext()).request.get(`${BASE}/central/exportar?desde=${hoy}&hasta=${hoy}`);
  assert.equal(sin.status(), 401); ok('Excel sin sesión: no autorizado');

  // Descarga del día: carpeta con Excel y fotos
  const z = await m.context().request.get(`${BASE}/central/descargar?fecha=${hoy}`);
  assert.equal(z.status(), 200);
  const zb = await z.body();
  assert.equal(zb.subarray(0, 2).toString(), 'PK');
  const nombres = zb.toString('latin1');
  assert.ok(nombres.includes(`Cajas ${hoy}/Resumen ${hoy}.xlsx`));
  assert.match(nombres, /Fotos\/Sucursal 1\/Caja 1\/\d\d\.\d\d - \$100000 - ticket \d+\.jpg/); ok('descarga del día: Excel y fotos ordenadas por sucursal y caja');
  assert.equal((await a.context().request.get(`${BASE}/central/descargar?fecha=${hoy}`)).status(), 401); ok('descarga del día: solo la central');

  // Presentismo
  await m.goto(BASE + '/central/presentismo');
  t = (await texto(m)).replace(/\s+/g, ' ');
  assert.match(t, /Marcaron presente 3 /); assert.match(t, /Sin marcar 45 /);
  assert.match(t, /Cajero 1-1 \d\d:\d\d \d\d:\d\d Caja 1 Se retiró/);
  assert.match(t, /Cajero 1-2 \d\d:\d\d — Caja 1 Trabajando/);
  assert.match(t, /Cajero 2-1 \d\d:\d\d \d\d:\d\d — Se retiró/);
  assert.match(t, /Cajero 1-3 — — — Sin marcar/); ok('presentismo: entrada, salida, caja y quién falta marcar');
  // Días de trabajo: quien no trabaja hoy figura de franco, no como faltante
  const nDia = new Date(hoy + 'T00:00:00Z').getUTCDay() || 7;
  await m.goto(BASE + '/central/admin');
  const c13 = m.locator('details.item:has(> summary:has-text("Cajero 1-3 ·"))');
  await c13.locator('summary').click();
  await c13.locator(`input[name=dia${nDia}]`).uncheck();
  await c13.locator('button:has-text("Guardar")').click();
  await c13.locator('text=Usuario guardado').waitFor();
  await m.goto(BASE + '/central/presentismo');
  t = (await texto(m)).replace(/\s+/g, ' ');
  assert.match(t, /Sin marcar 44 /); assert.match(t, /De franco 1 /); assert.match(t, /Cajero 1-3 — — — Franco/); ok('días de trabajo: el que tiene franco hoy no cuenta como faltante');

  // Vacaciones y licencias
  await m.goto(BASE + '/central/licencias');
  await m.selectOption('#lic-usuario', { label: 'Cajero 1-4 · Sucursal 1' });
  await m.selectOption('#lic-tipo', 'Vacaciones');
  await m.click('button:has-text("Cargar")');
  await m.waitForSelector('text=Vacaciones de Cajero 1-4 cargada');
  await m.selectOption('#lic-usuario', { label: 'Cajero 1-4 · Sucursal 1' });
  await m.click('button:has-text("Cargar")');
  await m.waitForSelector('text=ya tiene cargado'); ok('licencias: se carga un período y no deja superponer otro');
  await m.goto(BASE + '/central/presentismo');
  t = (await texto(m)).replace(/\s+/g, ' ');
  assert.match(t, /Sin marcar 43 /); assert.match(t, /Con licencia 1 /); assert.match(t, /Cajero 1-4 — — — Vacaciones/); ok('presentismo: el que está de vacaciones no cuenta como faltante');
  const xl = new ExcelJS.Workbook(); await xl.xlsx.load(await (await m.context().request.get(`${BASE}/central/exportar?desde=${hoy}&hasta=${hoy}`)).body());
  const estados = []; xl.getWorksheet('Presentismo').eachRow((r) => estados.push(`${r.getCell(3).value}:${r.getCell(6).value}`));
  assert.ok(estados.includes('Cajero 1-4:Vacaciones')); assert.ok(!estados.some((e) => e.startsWith('Cajero 1-3:'))); ok('Excel: la licencia figura con su tipo y el franco no aparece como ausencia');
  await m.goto(BASE + '/central/licencias');
  await m.locator('tr', { hasText: 'Cajero 1-4' }).locator('button:has-text("Quitar")').click();
  await m.locator('table.asist:not(.saldos):not(.feriados) tr', { hasText: 'Cajero 1-4' }).waitFor({ state: 'detached' });
  await m.goto(BASE + '/central/presentismo');
  assert.match((await texto(m)).replace(/\s+/g, ' '), /Sin marcar 44 /); ok('al quitar la licencia vuelve a contar');

  // Feriados
  await m.goto(BASE + '/central/licencias');
  await m.fill('#fer-nombre', 'Día de prueba'); await m.click('button:has-text("Cargar feriado")');
  await m.waitForSelector('td:has-text("Día de prueba")');
  await m.goto(BASE + '/central/presentismo');
  t = (await texto(m)).replace(/\s+/g, ' ');
  assert.match(t, /Feriado: Día de prueba\./); assert.match(t, /Sin marcar 0 /); assert.match(t, /Cajero 1-5 — — — Feriado/); assert.match(t, /Cajero 1-3 — — — Franco/); ok('feriado: nadie cuenta como faltante y los presentes siguen figurando');
  const xf = new ExcelJS.Workbook(); await xf.xlsx.load(await (await m.context().request.get(`${BASE}/central/exportar?desde=${hoy}&hasta=${hoy}`)).body());
  const ef = []; xf.getWorksheet('Presentismo').eachRow((r) => ef.push(`${r.getCell(3).value}:${r.getCell(6).value}`));
  assert.ok(ef.includes('Cajero 1-5:Feriado: Día de prueba')); assert.ok(!ef.some((e) => e.endsWith(':Sin marcar'))); ok('Excel: el feriado figura en lugar de la ausencia');
  await m.goto(BASE + '/central/licencias');
  await m.locator('tr', { hasText: 'Día de prueba' }).locator('button:has-text("Quitar")').click();
  await m.waitForSelector('text=Ningún feriado cargado');
  await m.goto(BASE + '/central/presentismo');
  assert.match((await texto(m)).replace(/\s+/g, ' '), /Sin marcar 44 /); ok('al quitar el feriado vuelve a contar');
  await m.goto(BASE + '/central/licencias');
  await m.fill('#fer-nombre', 'Fiesta patronal'); await m.selectOption('#fer-sucursal', { label: 'Solo Sucursal 2' }); await m.click('button:has-text("Cargar feriado")');
  await m.waitForSelector('td:has-text("Fiesta patronal")');
  await m.goto(BASE + '/central/presentismo');
  t = (await texto(m)).replace(/\s+/g, ' ');
  assert.match(t, /Sin marcar 37 /); assert.match(t, /Feriado en esta sucursal: Fiesta patronal/);
  assert.match(t, /Cajero 2-2 — — — Feriado/); assert.match(t, /Cajero 1-5 — — — Sin marcar/); ok('feriado de una sola sucursal: no afecta a las demás');
  await m.goto(BASE + '/central/licencias');
  await m.locator('tr', { hasText: 'Fiesta patronal' }).locator('button:has-text("Quitar")').click();
  await m.waitForSelector('text=Ningún feriado cargado');

  // Saldo de vacaciones
  const [hy, hm] = hoy.split('-').map(Number);
  const anioV = hm <= 4 ? hy - 1 : hy;
  const mas4 = new Date(Date.parse(hoy) + 4 * 86400000).toISOString().slice(0, 10);
  await m.goto(BASE + '/central/admin');
  const c14 = m.locator('details.item:has(> summary:has-text("Cajero 1-4 ·"))');
  await c14.locator('summary').click();
  await c14.locator('input[name=fecha_ingreso]').fill(`${anioV - 6}-03-01`);
  await c14.locator('button:has-text("Guardar")').click();
  await c14.locator('text=Usuario guardado').waitFor();
  await m.goto(BASE + '/central/licencias');
  await m.selectOption('#lic-usuario', { label: 'Cajero 1-4 · Sucursal 1' });
  await m.fill('#lic-hasta', mas4);
  await m.click('button:has-text("Cargar")');
  await m.waitForSelector('text=Vacaciones de Cajero 1-4 cargada');
  const filaSaldo = async () => (await m.locator('table.saldos tr', { hasText: 'Cajero 1-4' }).innerText()).replace(/\s+/g, ' ');
  assert.match(await filaSaldo(), new RegExp(`01/03/${anioV - 6} 0 21 5 16$`)); ok('saldo de vacaciones: 21 días por antigüedad, 5 tomados, quedan 16');
  assert.match((await m.locator('table.saldos tr', { hasText: 'Cajero 1-5' }).innerText()).replace(/\s+/g, ' '), /— 0 Falta cargar 0 —$/); ok('sin fecha de ingreso avisa que falta cargar');
  await m.goto(BASE + '/central/admin');
  await c14.locator('summary').click();
  await c14.locator('input[name=vacaciones_dias]').fill('3');
  await c14.locator('button:has-text("Guardar")').click();
  await c14.locator('text=Usuario guardado').waitFor();
  await m.goto(`${BASE}/central/licencias?anio=${anioV}`);
  assert.match(await filaSaldo(), / 0 3 · fijado a mano 5 -2$/); ok('días fijados a mano: reemplazan la escala y el saldo puede quedar negativo');
  const xs = new ExcelJS.Workbook(); await xs.xlsx.load(await (await m.context().request.get(`${BASE}/central/exportar?desde=${hoy}&hasta=${hoy}`)).body());
  const filasSaldo = []; xs.getWorksheet('Saldo de vacaciones').eachRow((r) => filasSaldo.push([1, 3, 5, 6, 7, 8, 9].map((i) => r.getCell(i).value ?? '').join('|')));
  assert.ok(filasSaldo.includes(`${anioV}|Cajero 1-4|0|3|5|-2|Días fijados a mano`)); assert.ok(filasSaldo.includes(`${anioV}|Cajero 1-5|0||0||Falta cargar ingreso o días`)); assert.equal(filasSaldo.length, 49); ok('Excel: hoja con el saldo de vacaciones de cada empleado');
  await m.goto(`${BASE}/central/licencias?anio=${anioV - 1}`);
  assert.match(await filaSaldo(), / — 3 · fijado a mano 0 3$/); ok('el saldo se consulta por año');
  await m.goto(`${BASE}/central/licencias?anio=${anioV + 1}`);
  assert.match(await filaSaldo(), / -2 3 · fijado a mano 0 1$/); ok('el saldo pasa al año siguiente, también si quedó negativo');
  await m.goto(BASE + '/central/admin');
  await c14.locator('summary').click();
  await c14.locator('input[name=vacaciones_inicial]').fill('10');
  await c14.locator('button:has-text("Guardar")').click();
  await c14.locator('text=Usuario guardado').waitFor();
  await m.goto(`${BASE}/central/licencias?anio=${anioV + 1}`);
  assert.match(await filaSaldo(), / 8 3 · fijado a mano 0 11$/); ok('los días que traía de antes se suman al acumulado');
  await m.goto(BASE + '/central/admin');
  await m.fill('#cfg-vac-tope', '5'); await m.click('button:has-text("Guardar configuración")');
  await m.waitForSelector('text=Configuración guardada');
  await m.goto(`${BASE}/central/licencias?anio=${anioV + 1}`);
  assert.match(await filaSaldo(), / 5 · vencieron 3 3 · fijado a mano 0 8$/); ok('con tope de 5 días: pasan 5, vencen 3');
  await m.goto(`${BASE}/central/licencias?anio=${anioV}`);
  assert.match(await filaSaldo(), / 10 3 · fijado a mano 5 8$/); ok('el tope no recorta los días que traía cargados');
  const fin = `${anioV + 1}-12-31`;
  const xt = new ExcelJS.Workbook(); await xt.xlsx.load(await (await m.context().request.get(`${BASE}/central/exportar?desde=${fin}&hasta=${fin}`)).body());
  const ft = []; xt.getWorksheet('Saldo de vacaciones').eachRow((r) => ft.push([3, 5, 8, 9].map((i) => r.getCell(i).value ?? '').join('|')));
  assert.ok(ft.includes('Cajero 1-4|5|8|Días fijados a mano. Vencieron 3 días por el tope')); ok('Excel: el saldo respeta el tope y avisa los días vencidos');
  await m.goto(BASE + '/central/admin');
  await c14.locator('summary').click();
  await c14.locator('input[name=vacaciones_tope]').fill('6');
  await c14.locator('button:has-text("Guardar")').click();
  await c14.locator('text=Usuario guardado').waitFor();
  await m.goto(`${BASE}/central/licencias?anio=${anioV + 1}`);
  assert.match(await filaSaldo(), / 6 · vencieron 2 · tope propio de 6 3 · fijado a mano 0 9$/); ok('tope propio del empleado: reemplaza al general');
  await m.goto(BASE + '/central/admin');
  await c14.locator('summary').click();
  await c14.locator('input[name=vacaciones_sin_tope]').check();
  await c14.locator('button:has-text("Guardar")').click();
  await c14.locator('text=Usuario guardado').waitFor();
  await m.goto(`${BASE}/central/licencias?anio=${anioV + 1}`);
  assert.match(await filaSaldo(), / 8 · sin tope 3 · fijado a mano 0 11$/); ok('empleado sin tope: le pasa todo el saldo aunque haya tope general');
  await m.goto(BASE + '/central');

  // Corrección
  await m.locator('summary', { hasText: 'Sucursal 1' }).click();
  await m.locator('details', { hasText: 'Sucursal 1' }).locator('tr', { hasText: 'Cajero 1-2' }).locator('a').click();
  await m.waitForURL(/\/central\/turno\/\d+$/);
  await m.fill('#monto_conteo', '310.000'); await m.fill('#motivo', 'Contó mal un fajo');
  await m.click('button:has-text("Guardar corrección")');
  await m.waitForSelector('text=Contó mal un fajo');
  assert.match(await texto(m), /cambió Conteo del mediodía de \$\s300\.000 a \$\s310\.000/); ok('corrección de la central, con historial');
  // Fotos: la central las ve, otro cajero no
  const src = await m.locator('.tickets img').first().getAttribute('src');
  const f1 = await m.context().request.get(BASE + src);
  assert.equal(f1.status(), 200); assert.equal(f1.headers()['content-type'], 'image/jpeg'); ok('la central ve la foto del ticket');
  assert.equal((await a.context().request.get(BASE + src)).status(), 404);
  assert.equal((await (await b.newContext()).request.get(BASE + src)).status(), 401); ok('la foto no la puede ver otro cajero ni alguien sin sesión');

  // En vivo: un ticket nuevo aparece solo en el panel
  await m.goto(BASE + '/central');
  await c.fill('#ticket-monto', '10000'); await c.check('#ticket-tipo-0'); await c.click('button:has-text("Cargar ticket")');
  await c.waitForSelector('text=Llevás 3 tickets por');
  await m.waitForSelector('text=1.960.000', { timeout: 30000 }); ok('el panel de la central se actualiza solo con el ticket nuevo');
  assert.match((await m.locator('.tile.main').innerText()).replace(/\s+/g, ' '), /Western Union: \$\s200\.000 · Pago Fácil: \$\s110\.000/); ok('el panel de la central separa lo recaudado por tipo de ticket');

  // Cierre que no coincide con los tickets
  // (por tipo: Pago Fácil 110.000 y Western Union 200.000; un error que se compensa en el total igual se detecta)
  await c.fill('#monto-cierre-0', '120000'); await c.fill('#monto-cierre-1', '190000'); await c.fill('#boletas-cierre-0', '20'); await c.fill('#boletas-cierre-1', '3'); await c.check('#confirmo'); await c.click('button:has-text("Cerrar caja")');
  await c.waitForSelector('text=Lo contado no coincide con tus tickets');
  assert.match(await texto(c), /Pago Fácil: contaste \$\s120\.000 y los tickets suman \$\s110\.000.*Western Union: contaste \$\s190\.000 y los tickets suman \$\s200\.000/s);
  ok('cierre por tipo: detecta la diferencia de cada tipo aunque el total coincida');
  await c.fill('#monto-cierre-0', '110000'); await c.fill('#monto-cierre-1', '210000'); await c.fill('#boletas-cierre-0', '20'); await c.fill('#boletas-cierre-1', '3'); await c.check('#confirmo'); await c.check('#con_diferencia'); await c.click('button:has-text("Cerrar caja")');
  await c.waitForSelector('text=Tus turnos cerrados de hoy');
  await m.goto(BASE + '/central');
  assert.match(await texto(m), /Cerrado con diferencia/); ok('la central ve el turno cerrado con diferencia');
  await m.locator('tr:has-text("Cerrado con diferencia") a:has-text("Detalle")').first().click();
  await m.waitForSelector('text=Cierre de Western Union');
  assert.match((await texto(m)).replace(/\s+/g, ' '), /Cierre de Pago Fácil contado \$\s110\.000 · tickets \$\s110\.000 Cierre de Western Union contado \$\s210\.000 · tickets \$\s200\.000 · sobran \$\s10\.000/);
  ok('el detalle del turno muestra el cierre de cada tipo y dónde está la diferencia');
  // La central corrige lo contado de un tipo: la diferencia desaparece.
  await m.fill('#cierre_tipo_1', '200000'); await m.fill('#motivo', 'Contó mal Western Union'); await m.click('button:has-text("Guardar corrección")');
  await m.waitForSelector('.okmsg');
  assert.match((await texto(m)).replace(/\s+/g, ' '), /cambió Cierre de Western Union de \$\s210\.000 a \$\s200\.000/);
  assert.doesNotMatch(await m.locator('.sub').innerText(), /con diferencia/);
  await m.fill('#cierre_tipo_1', '210000'); await m.fill('#motivo', 'Vuelve a como estaba'); await m.click('button:has-text("Guardar corrección")');
  await m.locator('.sub:has-text("con diferencia")').waitFor();
  ok('la central corrige lo contado de un tipo y queda en el historial');
  assert.match(await m.locator('#boletas-declaradas').innerText(), /Pago Fácil: 20 · Western Union: 3/);
  await m.fill('#boletas_tipo_1', '5'); await m.fill('#motivo', 'Eran cinco de Western'); await m.click('button:has-text("Guardar corrección")');
  await m.locator('#boletas-declaradas:has-text("Western Union: 5")').waitFor();
  assert.match((await texto(m)).replace(/\s+/g, ' '), /cambió Boletas de Western Union de 3 a 5/); ok('el cajero declara las boletas por tipo al cerrar y la central puede corregirlas');
  await m.goto(BASE + '/central');

  // Cierre desde la central del turno viejo
  await m.click('text=Revisar y cerrar');
  await m.fill('#cierre_tipo_0', '300000'); await m.fill('#cierre_tipo_1', '200000'); await m.fill('#motivo', 'Se olvidó de cerrar');
  await m.click('button:has-text("Guardar corrección")');
  await m.waitForSelector('.okmsg');
  await m.goto(BASE + '/central');
  assert.doesNotMatch(await texto(m), /Turnos sin cerrar de días anteriores/); ok('la central cierra un turno olvidado');

  // Administración
  await m.goto(BASE + '/central/admin');
  await m.fill('#cfg-inicial', '8.000'); await m.click('button:has-text("Guardar configuración")');
  await m.waitForSelector('text=Configuración guardada');
  assert.equal((await db.query(`select valor from config where clave='monto_inicial'`)).rows[0].valor, '8000'); ok('la central cambia el cambio inicial');
  await m.click('summary:has-text("Agregar sucursal")');
  await m.fill('#sn-nueva', 'Sucursal 7'); await m.fill('#sd-nueva', 'Av. Mosconi 900'); await m.fill('#sl-nueva', 'Ciudad Evita'); await m.fill('#sc-nueva', '3');
  await m.click('button:has-text("Crear sucursal")');
  await m.waitForSelector('summary:has-text("Sucursal 7")');
  assert.match(await texto(m), /Sucursal 7 · Av\. Mosconi 900, Ciudad Evita · 3 cajas/); ok('alta de sucursal con sus cajas');
  await m.click('summary:has-text("Agregar usuario")');
  await m.fill('#un-nuevo', 'Laura Paz'); await m.fill('#uu-nuevo', 'lpaz'); await m.fill('#ut-nuevo', '011 5555-1234');
  await m.selectOption('#us-nuevo', { label: 'Sucursal 7' });
  await m.click('button:has-text("Crear usuario")');
  await m.waitForSelector('summary:has-text("Laura Paz")');
  // Acceso por WhatsApp: enlace de un solo uso para elegir la contraseña
  const item = m.locator('details.item', { hasText: 'Laura Paz' });
  await item.locator('summary').click();
  await item.locator('button:has-text("Mandar acceso por WhatsApp")').click();
  const wa = await item.locator('a:has-text("Abrir WhatsApp")').getAttribute('href');
  assert.match(wa, /^https:\/\/wa\.me\/5491155551234\?text=/);
  const mensaje = decodeURIComponent(wa.split('text=')[1]);
  assert.match(mensaje, /Hola Laura Paz/); assert.match(mensaje, /Tu usuario es: lpaz/); ok('WhatsApp: enlace al celular del usuario con el mensaje armado');
  const enlace = mensaje.match(/https?:\/\/\S+\/acceso\/[0-9a-f]+/)[0].replace(/^https?:\/\/[^/]+/, BASE);
  const l = await (await b.newContext()).newPage();
  await l.goto(enlace);
  await l.fill('#password', 'clave-larga-1'); await l.fill('#password2', 'otra-distinta-1'); await l.click('button:has-text("Guardar e ingresar")');
  await l.waitForSelector('text=no coinciden');
  await l.fill('#password', 'clave-larga-1'); await l.fill('#password2', 'clave-larga-1'); await l.click('button:has-text("Guardar e ingresar")');
  await l.waitForURL(/\/caja$/); ok('el empleado abre el enlace, elige su contraseña y entra');
  const otra = await (await b.newContext()).newPage();
  await otra.goto(enlace); await otra.waitForSelector('text=Enlace vencido'); ok('el enlace no sirve por segunda vez');
  await (await entrar('lpaz', 'clave-larga-1')).waitForURL(/\/caja$/); ok('después ingresa normalmente con su usuario y contraseña');
  assert.equal(await l.locator('#sucursal_id').inputValue(), String((await db.query(`select id from sucursales where nombre='Sucursal 7'`)).rows[0].id)); ok('alta de usuario: entra y tiene su sucursal preseleccionada');

  // Baja de usuario corta la sesión
  await m.locator('details.item', { hasText: 'Laura Paz' }).locator('input[name=activo]').uncheck();
  await m.locator('details.item', { hasText: 'Laura Paz' }).locator('button:has-text("Guardar")').click();
  await m.waitForSelector('text=Dado de baja');
  await l.goto(BASE + '/caja'); await l.waitForURL(/\/login$/); ok('usuario dado de baja: pierde el acceso');

  // Presente solo desde equipos habilitados
  await m.check('#cfg-presente'); await m.click('button:has-text("Guardar configuración")');
  await m.waitForSelector('text=Configuración guardada');
  const e = await entrar('s5c1', 'cajero1234');
  await e.waitForSelector('text=equipo habilitado de la sucursal');
  assert.equal(await e.locator('button:has-text("Marcar presente")').count(), 0); ok('con la restricción activa, un equipo sin habilitar no puede marcar presente');
  const s5 = m.locator('details.item:has(> summary:has-text("Sucursal 5 · Av"))');
  await s5.locator('summary').click();
  await s5.locator('input[name=nombre]').last().fill('PC caja 1');
  await s5.locator('button:has-text("Generar enlace")').click();
  const enlaceEq = (await s5.locator('[data-enlace]').innerText()).replace(/^https?:\/\/[^/]+/, BASE);
  await e.goto(enlaceEq);
  await e.click('button:has-text("Habilitar este equipo")');
  await e.waitForSelector('text=Equipo habilitado'); ok('la central genera el enlace y el equipo de la sucursal queda habilitado');
  const e2 = await (await b.newContext()).newPage();
  await e2.goto(enlaceEq); await e2.waitForSelector('text=Enlace vencido'); ok('el enlace de habilitación no sirve en un segundo equipo');
  await e.goto(BASE + '/caja');
  assert.deepEqual(await e.locator('#sucursal_id option:not([disabled])').allInnerTexts(), ['Sucursal 5 · Av. Rivadavia 14500, Ramos Mejía']);
  await e.click('button:has-text("Marcar presente")');
  await e.waitForSelector('#monto-inicial'); ok('desde el equipo habilitado se marca presente, solo en su sucursal');
  const otroCajero = await entrar('s5c2', 'cajero1234');
  await otroCajero.waitForSelector('text=equipo habilitado de la sucursal'); ok('otro cajero desde su propio equipo sigue sin poder marcar');
  await m.reload();
  await m.locator('details.item:has(> summary:has-text("Sucursal 5 · Av"))').locator('summary').click();
  await m.locator('details.item:has(> summary:has-text("Sucursal 5 · Av"))').locator('button:has-text("Quitar")').click();
  await m.waitForFunction(() => !document.body.innerText.includes('PC caja 1'));
  await e.click('button:has-text("Registrar salida sin abrir caja")');
  await e.waitForSelector('text=equipo habilitado de la sucursal'); ok('al quitar el equipo, deja de poder marcar presente');

  // Auditoría: turnos que quedaron abiertos de un día anterior.
  await db.query(`update config set valor = '0' where clave = 'presente_restringido'`);
  const { rows: [libre] } = await db.query(`select u.id, u.usuario, c.id as caja, c.sucursal_id from usuarios u join cajas c on c.sucursal_id = u.sucursal_id
    where u.rol = 'cajero' and u.activo and u.usuario ~ '^s[0-9]+c[0-9]+$' and c.activa and (u.caja_id is null or u.caja_id = c.id)
      and not exists (select 1 from turnos t where t.cierre_at is null and (t.usuario_id = u.id or t.caja_id = c.id)) limit 1`);
  const { rows: [sinCaja] } = await db.query(`insert into turnos (fecha, usuario_id, sucursal_id, presente_at) values (current_date - 3, $1, $2, now() - interval '3 days') returning id`, [libre.id, libre.sucursal_id]);
  await m.goto(BASE + '/central/turno/' + sinCaja.id);
  await m.click('button:has-text("Registrar salida ahora")'); await m.waitForSelector('text=Salida registrada');
  assert.ok((await db.query(`select cierre_at from turnos where id = $1`, [sinCaja.id])).rows[0].cierre_at); ok('la central registra la salida de un turno sin caja que quedó abierto');
  const { rows: [viejo] } = await db.query(`insert into turnos (fecha, usuario_id, sucursal_id, caja_id, presente_at, apertura_at, monto_inicial) values (current_date - 2, $1, $2, $3, now() - interval '2 days', now() - interval '2 days', 5000) returning id`, [libre.id, libre.sucursal_id, libre.caja]);
  const cv = await entrar(libre.usuario, 'cajero1234');
  await cv.fill('#ticket-monto', '1234'); await cv.check('#ticket-tipo-0'); await cv.click('button:has-text("Cargar ticket")');
  await cv.waitForSelector('text=quedó abierto de un día anterior');
  assert.equal((await db.query(`select count(*)::int as n from cargas where turno_id = $1`, [viejo.id])).rows[0].n, 0); ok('en un turno de un día anterior no se pueden cargar tickets: hay que cerrarlo primero');
  await db.query(`update turnos set cierre_at = now(), monto_cierre = 0 where id = $1`, [viejo.id]);
  await db.query(`update config set valor = '1' where clave = 'presente_restringido'`);

  // Boletas por empleado: el cajero ve lo suyo y la central ve a todos, con lo que hay que pagar.
  const { rows: [top] } = await db.query(`select u.usuario, u.id, sum(g.cantidad)::int as n, coalesce(sum(g.cantidad) filter (where g.tipo = 'Western Union'), 0)::int as wu from boletas_turno g join turnos t on t.id = g.turno_id join usuarios u on u.id = t.usuario_id
    where to_char(t.fecha, 'YYYY-MM') = to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM') group by 1, 2 order by 3 desc limit 1`);
  const { rows: [{ n: totalMes }] } = await db.query(`select sum(g.cantidad)::int as n from boletas_turno g join turnos t on t.id = g.turno_id
    where to_char(t.fecha, 'YYYY-MM') = to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM')`);
  const cb = await entrar(top.usuario, 'cajero1234');
  await cb.waitForSelector('#total-hoy');
  assert.equal(await cb.locator('#boletas-mes tr.total td').nth(3).innerText(), String(top.n));
  assert.equal(await cb.locator('#boletas-mes tr:has(td:text-is("Western Union")) td').nth(3).innerText(), String(top.wu)); assert.ok(top.n >= 23, 'se suman las boletas declaradas al cierre'); ok('el cajero ve en su pantalla sus boletas del mes, por tipo y por quincena');
  await m.goto(BASE + '/central/boletas');
  assert.equal(await m.locator('#boletas-central tr.total td').nth(-2).innerText(), String(totalMes));
  assert.equal(await m.locator('#boletas-central th:has-text("A pagar")').count(), 0); assert.ok(await m.locator('#fotos-boletas details.item').count() >= 1);
  await m.locator('#fotos-boletas details.item summary').first().click();
  assert.ok(await m.locator('#fotos-boletas .tickets li').count() >= 1); ok('la central ve las boletas de todos los empleados por tipo');
  await m.goto(BASE + '/central/admin');
  await m.fill('#cfg-tipos', 'Pago Fácil, Western Union, Envíos por QR');
  await m.fill('#cfg-precio-1', '100');
  await m.click('button:has-text("Guardar configuración")'); await m.waitForSelector('text=Configuración guardada');
  await m.goto(BASE + '/central/boletas');
  await m.waitForSelector('#boletas-central th:has-text("Envíos por QR")');
  const { rows: [{ n: wuMes }] } = await db.query(`select coalesce(sum(g.cantidad), 0)::int as n from boletas_turno g join turnos t on t.id = g.turno_id
    where g.tipo = 'Western Union' and to_char(t.fecha, 'YYYY-MM') = to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM')`);
  assert.match((await m.locator('#boletas-central tr.total td').last().innerText()).replace(/\D/g, ''), new RegExp('^' + wuMes * 100)); ok('con el pago por boleta cargado, la central ve cuánto pagarle a cada uno, y se agrega Envíos por QR');
  await m.goto(BASE + '/central/admin');
  await m.fill('#cfg-tipos', 'Pago Fácil, Western Union'); await m.fill('#cfg-precio-1', '');
  await m.click('button:has-text("Guardar configuración")'); await m.waitForSelector('text=Configuración guardada');

  // Salir
  await m.click('button:has-text("Salir")'); await m.waitForURL(/\/login$/);
  await m.goto(BASE + '/central'); await m.waitForURL(/\/login$/); ok('salir cierra la sesión');
  console.log(`\nFlujo completo: ${n} verificaciones OK`);
} finally {
  await b.close(); await db.end();
}
