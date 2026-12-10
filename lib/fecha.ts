const TZ = 'America/Argentina/Buenos_Aires';

export function hoyAR(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
}
export function hora(d: Date | null | undefined): string {
  if (!d) return '';
  return new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}
export function minutosAR(d: Date = new Date()): number {
  const [h, m] = hora(d).split(':').map(Number);
  return (h % 24) * 60 + m;
}
export function fechaCorta(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
// Día y hora juntos: '06/12/2026 a las 10:40'.
export function diaHora(d: Date | null | undefined): string {
  return d ? `${fechaCorta(hoyAR(d))} a las ${hora(d)}` : '';
}
export function fechaLarga(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const s = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function esFecha(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z'); // 30 de febrero y similares no pasan
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
