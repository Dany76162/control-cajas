// Deja un celular en el formato que usa WhatsApp (solo dígitos, con código de país).
// Para Argentina: 54 + 9 + código de área + número, sin 0 ni 15. Devuelve null si no se entiende.
export function normalizarTelefono(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const internacional = raw.trim().startsWith('+');
  let d = raw.replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('549') && d.length === 13) return d;
  if (d.startsWith('54') && d.length === 12) return '549' + d.slice(2);
  if (internacional) return d.length >= 8 && d.length <= 15 ? d : null;
  if (d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) return '549' + d;
  return null;
}

export function mostrarTelefono(t: string | null | undefined): string {
  if (!t) return '';
  return t.startsWith('549') && t.length === 13 ? t.slice(3) : '+' + t;
}
