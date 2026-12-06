// Instalación desde cero: sin ADMIN_USUARIO ni ADMIN_PASSWORD, el primer ingreso crea el usuario de la central.
import { createRequire } from 'module';
import assert from 'node:assert';
const { chromium } = createRequire(import.meta.url)('playwright');
const B = process.env.BASE || 'http://localhost:3101';
const b = await chromium.launch();
const p = await b.newPage();
await p.goto(B + '/');
await p.waitForURL('**/instalar');
await p.fill('#nombre', 'Dueña'); await p.fill('#usuario', 'central');
await p.fill('#password', 'clave-segura-1'); await p.fill('#password2', 'otra-clave-22');
await p.click('button.btn');
await p.waitForSelector('text=no coinciden');
// El formulario se vacía después de un error: se completa de nuevo.
await p.fill('#nombre', 'Dueña'); await p.fill('#usuario', 'central');
await p.fill('#password', 'clave-segura-1'); await p.fill('#password2', 'clave-segura-1');
await p.click('button.btn');
await p.waitForURL('**/central/admin');
// Ya instalado: la pantalla no se puede volver a usar.
const p2 = await (await b.newContext()).newPage();
await p2.goto(B + '/instalar');
await p2.waitForURL('**/login');
await p2.fill('#usuario', 'central'); await p2.fill('#password', 'clave-segura-1');
await p2.click('button.btn');
await p2.waitForURL('**/central');
assert.ok(true);
await b.close();
console.log('Instalación desde cero: OK');
