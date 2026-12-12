// Recibe los avisos de la central (por ejemplo, cuando un empleado marca presente) y los muestra como notificación.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.titulo || 'Control de cajas', { body: d.cuerpo || '', icon: '/icono/192', badge: '/icono/192', data: { url: d.url || '/' },
    // Con sonido y vibración (si el teléfono lo permite), y cada aviso suena aunque haya otro sin leer.
    silent: false, vibrate: [250, 120, 250], tag: d.tag || 'presente-' + Date.now(), renotify: true, timestamp: Date.now() }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) if ('focus' in c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});

// Cada comprobante tiene una clave propia. No se recupera automáticamente el de otro empleado.
const CACHE_COMPROBANTES='control-cajas-transferencias-v2';
self.addEventListener('activate', e => e.waitUntil(caches.delete('control-cajas-transferencia-temporal-v1')));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || url.pathname !== '/transferencias/compartir' || e.request.method !== 'POST') return;
  e.respondWith((async () => {
    const destino = new URL('/transferencias', self.location.origin);
    try {
      const cache=await caches.open(CACHE_COMPROBANTES);
      for(const k of await cache.keys()){
        const r=await cache.match(k);
        if(!r||Date.now()-Number(r.headers.get('X-Compartido-En'))>900000)await cache.delete(k);
      }
      const form=await e.request.formData(), files=form.getAll('comprobante'), archivo=files[0];
      if(files.length!==1||!(archivo instanceof Blob)||archivo.size<1||archivo.size>4194304)throw new Error('archivo');
      if((await cache.keys()).length>=10)throw new Error('demasiados pendientes');
      const id=crypto.randomUUID(), key=new URL('/transferencias/archivo-temporal/'+id,self.location.origin);
      await cache.put(key,new Response(archivo,{headers:{'Content-Type':archivo.type||'application/octet-stream','X-Compartido-En':String(Date.now())}}));
      destino.searchParams.set('compartido',id);
    }catch{destino.searchParams.set('error','compartir');}
    return Response.redirect(destino.href,303);
  })());
});
