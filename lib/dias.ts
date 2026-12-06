export const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

// Día de la semana de una fecha 'YYYY-MM-DD': 1 = lunes ... 7 = domingo.
export function diaSemana(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}
// Sin días cargados se considera que trabaja todos los días.
export function trabaja(dias: number[] | null | undefined, iso: string): boolean {
  return !dias || dias.length === 0 || dias.includes(diaSemana(iso));
}
export function resumenDias(dias: number[] | null | undefined): string {
  if (!dias || dias.length === 0 || dias.length === 7) return 'todos los días';
  return [...dias].sort().map((d) => DIAS[d - 1]).join(', ');
}
