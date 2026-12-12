// Recibe los avisos de la central (por ejemplo, cuando un empleado marca presente) y los muestra como notificación.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.titulo || 'Control de cajas', { body: d.cuerpo || '', icon: '/icono/192', badge: '/icono/192', data: { url: d.url || '/' },
    // Con sonido y vibración (si el teléfono lo permite), y cada aviso suena aunque haya otro sin leer.
    silent: false, vibrate: [250, 120, 250], tag: 'presente-' + Date.now(), renotify: true, timestamp: Date.now() }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) if ('focus' in c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});

// El archivo compartido queda temporalmente en este dispositivo; nunca se atribuye
// ni se envía hasta que un cajero autenticado confirme la operación.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || url.pathname !== '/transferencias/compartir' || e.request.method !== 'POST') return;
  e.respondWith((async () => {
    const destino = new URL('/transferencias', self.location.origin);
    try {
      const cache = await caches.open('control-cajas-transferencia-temporal-v1');
      await cache.delete(new URL('/transferencias/archivo-temporal', self.location.origin));
      const form = await e.request.formData();
      const files = form.getAll('comprobante');
      const archivo = files[0];
      if (files.length !== 1 || !(archivo instanceof Blob) || archivo.size < 1 || archivo.size > 4194304) throw new Error('archivo');
      await cache.put(new URL('/transferencias/archivo-temporal', self.location.origin), new Response(archivo, {
        headers: { 'Content-Type': archivo.type || 'application/octet-stream', 'X-Compartido-En': String(Date.now()) }
      }));
      destino.searchParams.set('compartido', '1');
    } catch { destino.searchParams.set('error', 'compartir'); }
    return Response.redirect(destino.href, 303);
  })());
});
