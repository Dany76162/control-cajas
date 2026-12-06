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

export type DatosVacaciones = { fecha_ingreso: string | null; vacaciones_dias: number | null; vacaciones_inicial: number };

// Días que le corresponden a un empleado en un año. Null si no hay datos para saberlo.
// Antes de su año de ingreso no le corresponde nada; si ingresó en la segunda mitad del año,
// el proporcional no se calcula (va en el saldo de años anteriores) y cuenta como 0.
export function correspondeEn(c: DatosVacaciones, anio: number): number | null {
  if (c.fecha_ingreso && anio < Number(c.fecha_ingreso.slice(0, 4))) return 0;
  if (c.vacaciones_dias !== null) return c.vacaciones_dias;
  if (!c.fecha_ingreso) return null;
  return diasPorAntiguedad(c.fecha_ingreso, anio) ?? 0;
}

// Saldo de un año con lo que viene de años anteriores. Se acumula a partir del año `desde`:
// arrastre = saldo inicial + (corresponden - tomados) de cada año entre `desde` y el anterior al consultado.
// Con `tope`, de un año al siguiente pasan como máximo esos días; el resto vence. Un saldo negativo pasa entero,
// y el saldo inicial que cargó la central no se recorta. Para años anteriores a `desde` no hay arrastre.
// `vencidos` son los días que se perdieron por el tope al entrar al año consultado.
export function saldoAcumulado(c: DatosVacaciones, tomadosPorAnio: Map<number, number>, desde: number, anio: number, tope: number | null = null) {
  const corresponden = correspondeEn(c, anio);
  const usados = tomadosPorAnio.get(anio) ?? 0;
  let arrastre: number | null = anio >= desde ? c.vacaciones_inicial : null;
  let vencidos = 0;
  for (let y = desde; y < anio && arrastre !== null; y++) {
    const k = correspondeEn(c, y);
    if (k === null) { arrastre = null; break; }
    const queda: number = arrastre + k - (tomadosPorAnio.get(y) ?? 0);
    arrastre = tope !== null && queda > tope ? tope : queda;
    vencidos = queda - arrastre;
  }
  const sinDatos = corresponden === null || (anio >= desde && arrastre === null);
  return { arrastre, corresponden, usados, saldo: sinDatos ? null : (arrastre ?? 0) + corresponden! - usados, vencidos: arrastre === null ? 0 : vencidos };
}

// Tope que le toca a un empleado: sin tope si así se marcó, el propio si tiene, o el general.
export function topeDe(c: { vacaciones_tope: number | null; vacaciones_sin_tope: boolean }, general: number | null): number | null {
  if (c.vacaciones_sin_tope) return null;
  return c.vacaciones_tope ?? general;
}
