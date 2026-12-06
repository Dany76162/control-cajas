// Días corridos de vacaciones por año según la antigüedad al 31 de diciembre de ese año
// (escala de la Ley de Contrato de Trabajo: 14, 21, 28 o 35 días).
// Devuelve null si no se puede calcular: sin fecha de ingreso, o si ingresó en la segunda mitad
// de ese año (ahí corresponde un proporcional que se carga a mano).
export function diasPorAntiguedad(ingreso: string | null | undefined, anio: number): number | null {
  if (!ingreso) return null;
  if (ingreso > `${anio}-06-30`) return null;
  if (ingreso < `${anio - 20}-12-31`) return 35;
  if (ingreso < `${anio - 10}-12-31`) return 28;
  if (ingreso < `${anio - 5}-12-31`) return 21;
  return 14;
}

// Las vacaciones de un año se suelen tomar entre octubre de ese año y abril del siguiente:
// un período que empieza de enero a abril se imputa al año anterior, salvo que se indique otro.
export function anioVacaciones(desde: string): number {
  const [y, m] = desde.split('-').map(Number);
  return m <= 4 ? y - 1 : y;
}

export function diasCorridos(desde: string, hasta: string): number {
  return Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000) + 1;
}
