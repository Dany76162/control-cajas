import { cache } from 'react';
import { q } from './db';

export const NOMBRE_APP = 'Control de cajas';

// Nombre de la empresa y si tiene logo propio. El logo se guarda en la base (PNG en base64, 192 y 512 px)
// para que no dependa del volumen.
export const getMarca = cache(async (): Promise<{ empresa: string; conLogo: boolean; version: string }> => {
  const r = Object.fromEntries((await q(`select clave, valor from config where clave in ('empresa', 'logo_version')`)).map((x) => [x.clave, x.valor]));
  return { empresa: r.empresa ?? '', conLogo: !!r.logo_version, version: r.logo_version ?? '0' };
});
