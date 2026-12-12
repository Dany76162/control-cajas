import webpush from 'web-push';
import { q } from './db';

// Claves propias de cada instalación para firmar los avisos. Se generan solas la primera vez.
export async function clavesPush(): Promise<{ publica: string; privada: string }> {
  const leer = async () => Object.fromEntries((await q(`select clave, valor from config where clave in ('vapid_publica', 'vapid_privada')`)).map((x) => [x.clave, x.valor]));
  let r = await leer();
  if (!r.vapid_publica || !r.vapid_privada) {
    const k = webpush.generateVAPIDKeys();
    await q(`insert into config (clave, valor) values ('vapid_publica', $1), ('vapid_privada', $2) on conflict do nothing`, [k.publicKey, k.privateKey]);
    r = await leer();
  }
  return { publica: r.vapid_publica, privada: r.vapid_privada };
}

type Sub = { id: number; endpoint: string; p256dh: string; auth: string };

async function enviar(s: Sub, datos: object, claves: { publica: string; privada: string }, origen: string): Promise<boolean> {
  const d = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(datos),
    { vapidDetails: { subject: origen, publicKey: claves.publica, privateKey: claves.privada }, TTL: 3600, urgency: 'high' });
  const cab = { ...(d.headers as Record<string, string>) };
  delete cab['Content-Length'];
  try {
    const r = await fetch(d.endpoint, { method: 'POST', headers: cab, body: new Uint8Array(d.body as Buffer), signal: AbortSignal.timeout(10000) });
    // El equipo desactivó los avisos o desinstaló la app: ese registro ya no sirve.
    if (r.status === 404 || r.status === 410) await q(`delete from push_subs where id = $1`, [s.id]);
    else if (!r.ok) console.log(`Aviso no entregado (${r.status}).`);
    return r.ok;
  } catch (e) {
    console.log('Aviso no entregado:', (e as Error).message);
    return false;
  }
}

// Manda un aviso a todos los equipos de la central que los activaron (o solo a los de un usuario). Devuelve cuántos se entregaron.
export async function avisarCentral(titulo: string, cuerpo: string, url = '/central', soloUsuario?: number, tag?: string): Promise<number> {
  const subs = await q<Sub>(`select p.id, p.endpoint, p.p256dh, p.auth from push_subs p join usuarios u on u.id = p.usuario_id
    where u.rol = 'central' and u.activo and ($1::int is null or u.id = $1)`, [soloUsuario ?? null]);
  if (!subs.length) return 0;
  const claves = await clavesPush();
  const [o] = await q(`select valor from config where clave = 'push_origen'`);
  const origen = o?.valor?.startsWith('https://') ? o.valor : 'https://controldecajas.app';
  const r = await Promise.all(subs.map((s) => enviar(s, { titulo, cuerpo, url, tag }, claves, origen)));
  return r.filter(Boolean).length;
}
