'use client';

import { useEffect, useState } from 'react';

type Res = { error?: string; ok?: string } | null;
const aBytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Activa en este equipo los avisos de la central: una notificación cada vez que un empleado marca presente.
export function Avisos({ clave, guardar, quitar, probar, soloInvitar }: { soloInvitar?: boolean; clave: string; guardar: (s: string) => Promise<Res>; quitar: (endpoint: string) => Promise<Res>; probar: () => Promise<Res> }) {
  const [estado, setEstado] = useState<'cargando' | 'no' | 'bloqueado' | 'apagado' | 'activo'>('cargando');
  const [msg, setMsg] = useState<Res>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return setEstado('no');
      if (Notification.permission === 'denied') return setEstado('bloqueado');
      const reg = await navigator.serviceWorker.register('/sw.js');
      setEstado((await reg.pushManager.getSubscription()) ? 'activo' : 'apagado');
    })().catch(() => setEstado('no'));
  }, []);

  const hacer = (f: () => Promise<void>) => async () => {
    setOcupado(true); setMsg(null);
    try { await f(); } catch { setMsg({ error: 'No se pudo. Probá de nuevo.' }); }
    setOcupado(false);
  };
  const activar = hacer(async () => {
    if ((await Notification.requestPermission()) !== 'granted') { setEstado(Notification.permission === 'denied' ? 'bloqueado' : 'apagado'); return; }
    await navigator.serviceWorker.register('/sw.js');
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(clave) }));
    const r = await guardar(JSON.stringify(sub));
    setMsg(r);
    if (!r?.error) setEstado('activo');
  });
  const desactivar = hacer(async () => {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await quitar(sub.endpoint); await sub.unsubscribe(); }
    setEstado('apagado'); setMsg({ ok: 'Avisos desactivados en este equipo.' });
  });

  if (estado === 'cargando') return null;
  // En el Panel solo se invita a activarlos; una vez activados no ocupa lugar (se manejan desde Administración).
  if (soloInvitar && estado !== 'apagado' && !msg) return null;
  return (
    <div className="avisos" id="avisos">
      {estado === 'no' && <p className="ayuda">🔔 Para recibir un aviso cuando alguien marca presente: en iPhone, agregá primero el sistema a la pantalla de inicio (Safari → Compartir → «Agregar a inicio») y abrilo desde ese ícono. En Android o computadora, abrilo con Chrome.</p>}
      {estado === 'bloqueado' && <p className="ayuda">🔕 Las notificaciones están bloqueadas para este sitio. Habilitalas en los ajustes del navegador (ícono a la izquierda de la dirección → Notificaciones → Permitir) y volvé a entrar.</p>}
      {estado === 'apagado' && <><span>🔔 Recibí avisos de presentismo y transferencias en este equipo.</span><button type="button" className="btn chico" disabled={ocupado} onClick={activar}>Activar avisos</button></>}
      {estado === 'activo' && <><span>🔔 Avisos de presentismo y transferencias activados en este equipo.</span>
        <button type="button" className="btn sec chico" disabled={ocupado} onClick={hacer(async () => setMsg(await probar()))}>Enviar aviso de prueba</button>
        <button type="button" className="btn sec chico" disabled={ocupado} onClick={desactivar}>Desactivar</button></>}
      {estado === 'activo' && <p className="ayuda" style={{ flexBasis: '100%' }}>¿Llega sin sonido? En el teléfono: Ajustes → Notificaciones → buscá esta app (o Chrome) → elegí «Con sonido» o «Alertas». El modo silencio o «No molestar» también los calla.</p>}
      {msg?.error && <span className="err" role="alert">{msg.error}</span>}
      {msg?.ok && <span className="okmsg" role="status">{msg.ok}</span>}
    </div>
  );
}
