'use client';
import { useEffect } from 'react';
export function RegistroCompartir() {
  useEffect(() => {
    if ('caches' in window) void (async()=>{const c=await caches.open('control-cajas-transferencias-v2');for(const k of await c.keys()){const r=await c.match(k);if(!r||Date.now()-Number(r.headers.get('X-Compartido-En'))>900000)await c.delete(k);}})().catch(()=>{});
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  }, []);
  return null;
}
