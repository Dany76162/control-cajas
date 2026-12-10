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
