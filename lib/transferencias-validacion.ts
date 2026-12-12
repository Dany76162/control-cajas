export const MAX_COMPROBANTE = 4 * 1024 * 1024;
export function normalizarReferencia(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 180) return null;
  const ref = raw.trim().toUpperCase().replace(/[\s-]+/g, '');
  return /^[A-Z0-9]{4,100}$/.test(ref) ? ref : null;
}
export function mimeComprobante(b: Uint8Array): string | null {
  if (b.length < 12 || b.length > MAX_COMPROBANTE) return null;
  const s = (i: number, n: number) => String.fromCharCode(...b.slice(i, i+n));
  if (s(0,5) === '%PDF-') return 'application/pdf';
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return 'image/jpeg';
  if ([137,80,78,71,13,10,26,10].every((v,i) => b[i] === v)) return 'image/png';
  if (s(0,4) === 'RIFF' && s(8,4) === 'WEBP') return 'image/webp';
  return null;
}
