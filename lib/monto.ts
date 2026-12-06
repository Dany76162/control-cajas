// Interpreta montos escritos a la argentina: "850000", "850.000", "850.000,50", "$ 1.234,5".
// También acepta "850000.50" (punto decimal con 1 o 2 dígitos). Devuelve null si no se entiende.
export function parseMonto(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/[\s$]/g, '');
  if (!s || !/^[\d.,]+$/.test(s)) return null;
  const miles = /^\d{1,3}(\.\d{3})+$/;
  let normal: string;
  if (s.includes(',')) {
    const p = s.split(',');
    if (p.length !== 2 || p[1].length < 1 || p[1].length > 2) return null;
    if (!/^\d+$/.test(p[0]) && !miles.test(p[0])) return null;
    normal = p[0].replace(/\./g, '') + '.' + p[1];
  } else if (/^\d+$/.test(s)) normal = s;
  else if (miles.test(s)) normal = s.replace(/\./g, '');
  else if (/^\d+\.\d{1,2}$/.test(s)) normal = s;
  else return null;
  const n = Number(normal);
  if (!isFinite(n) || n < 0 || n > 99_999_999_999) return null;
  return Math.round(n * 100) / 100;
}

export function formatMonto(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const entero = Number.isInteger(n);
  return '$ ' + n.toLocaleString('es-AR', { minimumFractionDigits: entero ? 0 : 2, maximumFractionDigits: 2 });
}
