// App instalable: manifiesto, ícono por defecto y nombre y logo de la empresa.
import { createRequire } from 'module';
import assert from 'node:assert';
const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.BASE || 'http://localhost:3100';
const b = await chromium.launch();
const p = await b.newPage();
let man = await (await fetch(B + '/manifest.webmanifest')).json();
assert.equal(man.name, 'Control de cajas'); assert.equal(man.display, 'standalone'); assert.equal(man.icons.length, 2);
const porDefecto = Buffer.from(await (await fetch(B + '/icono/512')).arrayBuffer());
assert.equal(porDefecto.subarray(1, 4).toString(), 'PNG');
await p.goto(B + '/login');
assert.equal(await p.getAttribute('link[rel=manifest]', 'href'), '/manifest.webmanifest');
await p.fill('#usuario', 'central'); await p.fill('#password', 'central1234'); await p.click('main button.btn');
await p.waitForURL('**/central');
await p.goto(B + '/central/admin');
await p.fill('#m-empresa', 'Pagos del Sur');
// Un logo cualquiera: un PNG rojo de 300x120 generado en el navegador.
const png = await p.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 300; c.height = 120;
  const x = c.getContext('2d'); x.fillStyle = '#c00'; x.fillRect(0, 0, 300, 120);
  return c.toDataURL('image/png').split(',')[1];
});
await p.setInputFiles('#m-logo', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
await p.click('text=Guardar empresa');
await p.waitForSelector('text=Empresa guardada.');
await p.reload();
assert.match(await p.title(), /^Pagos del Sur · Control de cajas/);
assert.match(await p.textContent('header .marca'), /Pagos del Sur/);
assert.ok(await p.locator('header .marca img.logo').count());
man = await (await fetch(B + '/manifest.webmanifest')).json();
assert.equal(man.short_name, 'Pagos del Sur');
const logo = Buffer.from(await (await fetch(B + man.icons[1].src)).arrayBuffer());
assert.notEqual(logo.length, porDefecto.length);
assert.equal(logo.readUInt32BE(16), 512); assert.equal(logo.readUInt32BE(20), 512);
// Quitar el logo vuelve al ícono por defecto.
await p.check('#m-quitar'); await p.click('text=Guardar empresa'); await p.waitForSelector('text=Empresa guardada.');
assert.equal(Buffer.from(await (await fetch(B + '/icono/512')).arrayBuffer()).length, porDefecto.length);
await b.close();
console.log('App instalable: OK');
