import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

// Segundo paso para entrar: códigos de 6 números que cambian cada 30 segundos (estándar TOTP, RFC 6238),
// los mismos que generan Google Authenticator, Microsoft Authenticator o Authy.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function nuevoSecreto(): string {
  let s = '';
  for (const b of randomBytes(32)) s += ABC[b & 31];
  return s;
}

function bytes(secreto: string): Buffer {
  let bits = '';
  for (const c of secreto.toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += ABC.indexOf(c).toString(2).padStart(5, '0');
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

export const pasoActual = (ms: number = Date.now()) => Math.floor(ms / 30_000);

export function codigoEn(secreto: string, paso: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(paso));
  const h = createHmac('sha1', bytes(secreto)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

// Devuelve el paso al que corresponde el código, o null si no vale. Acepta el de 30 segundos antes y después
// (relojes desparejos) y nunca un paso ya usado: el mismo código no sirve dos veces.
export function verificarCodigo(secreto: string, codigo: string, ultimoUsado: number | null, ms: number = Date.now()): number | null {
  const limpio = codigo.replace(/\s/g, '');
  if (!/^\d{6}$/.test(limpio)) return null;
  const ahora = pasoActual(ms);
  for (const paso of [ahora, ahora - 1, ahora + 1]) {
    if (ultimoUsado !== null && paso <= ultimoUsado) continue;
    if (timingSafeEqual(Buffer.from(codigoEn(secreto, paso)), Buffer.from(limpio))) return paso;
  }
  return null;
}

// Lo que lee la app del celular al escanear el código QR.
export function enlaceApp(secreto: string, usuario: string, empresa: string): string {
  const emisor = empresa.replace(/:/g, ' ').trim() || 'Control de cajas';
  return `otpauth://totp/${encodeURIComponent(`${emisor}:${usuario}`)}?secret=${secreto}&issuer=${encodeURIComponent(emisor)}&algorithm=SHA1&digits=6&period=30`;
}

export const enGrupos = (secreto: string) => secreto.replace(/(.{4})/g, '$1 ').trim();
