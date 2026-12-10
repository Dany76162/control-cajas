// Informe mensual para el contador: vista, datos del contador, enlaces de envío y descarga del Excel.
import { createRequire } from 'module';
import assert from 'node:assert';
const req = createRequire(import.meta.url);
const { chromium } = req('playwright');
const ExcelJS = req(process.cwd() + '/node_modules/exceljs');
const B = process.env.BASE || 'http://localhost:3100';
const mes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()).slice(0, 7);
const b = await chromium.launch();
const p = await b.newPage();
assert.equal((await fetch(`${B}/central/informe/descargar?mes=${mes}`)).status, 401);
assert.equal((await fetch(`${B}/informe/no-existe`)).status, 404);
await p.goto(B + '/login');
await p.fill('#usuario', 'central'); await p.fill('#password', 'central1234'); await p.click('main button.btn');
await p.waitForURL('**/central');
await p.click('#menu-lateral >> text=Contador');
await p.waitForURL('**/central/informe');
await p.goto(`${B}/central/informe?mes=${mes}`);
assert.match(await p.textContent('.tile.main'), /Recaudado en el mes/);
assert.ok(await p.locator('text=Recaudación por sucursal').count());
assert.ok((await p.locator('table.asist').first().locator('tbody tr').count()) >= 2, 'hay sucursales con movimientos');
// Sin datos del contador no se puede enviar.
await p.context().request.get(B); // (la prueba parte sin contador cargado)
assert.equal(await p.locator('text=Preparar envío al contador').count(), 0);
await p.fill('#ct-tel', '123'); await p.click('text=Guardar contador');
await p.waitForSelector('text=No se entiende ese celular');
await p.fill('#ct-nombre', 'Marta'); await p.fill('#ct-tel', '11 4444-5555'); await p.fill('#ct-mail', 'marta@estudio.com');
await p.click('text=Guardar contador');
await p.waitForSelector('text=Preparar envío al contador');
await p.click('text=Preparar envío al contador');
const wa = await p.getAttribute('a:has-text("Enviar por WhatsApp")', 'href');
const gmail = await p.getAttribute('a:has-text("Enviar por Gmail")', 'href');
const correo = await p.getAttribute('a:has-text("Otro programa de correo")', 'href');
const enlace = (await p.textContent('.enlace')).trim();
assert.match(wa, /^https:\/\/wa\.me\/5491144445555\?text=Hola%20Marta/);
assert.match(gmail, /^https:\/\/mail\.google\.com\/mail\/\?view=cm&fs=1&to=marta%40estudio\.com&su=Informe%20mensual/);
assert.match(correo, /^mailto:marta@estudio\.com\?subject=/);
assert.ok(decodeURIComponent(wa).includes(enlace) && decodeURIComponent(gmail).includes(enlace));
// El enlace descarga el Excel sin iniciar sesión.
const r = await fetch(enlace);
assert.equal(r.status, 200);
assert.match(r.headers.get('content-disposition'), new RegExp(`informe_contador_${mes}\\.xlsx`));
const wb = new ExcelJS.Workbook();
await wb.xlsx.load(Buffer.from(await r.arrayBuffer()));
assert.deepEqual(wb.worksheets.map((h) => h.name), ['Resumen', 'Recaudación por día', 'Personal', 'Licencias', 'Diferencias de caja', 'Correcciones']);
let detalles = ''; wb.getWorksheet('Diferencias de caja').eachRow((f) => { detalles += ' ' + (f.getCell(8).value ?? ''); });
assert.match(detalles, /Western Union: sobran 10000/, 'la hoja de diferencias dice en qué tipo está la diferencia');
const res = wb.getWorksheet('Resumen');
let total = null; res.eachRow((f) => { if (f.getCell(1).value === 'Total') total = f.getCell(7).value; });
assert.ok(total > 0, 'el total recaudado del mes es mayor que cero');
const enPantalla = (await p.textContent('.tile.main .v')).replace(/[^\d,]/g, '').replace(',', '.');
assert.equal(Number(enPantalla), total, 'el total del Excel coincide con el de la pantalla');
assert.ok(wb.getWorksheet('Personal').rowCount > 40, 'figuran los empleados');
// Con sesión de la central también se descarga directo.
const d = await p.request.get(`${B}/central/informe/descargar?mes=${mes}`);
assert.equal(d.status(), 200);
await b.close();
console.log(`Informe del contador: OK (total del mes ${total})`);
