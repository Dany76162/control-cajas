import { join } from 'path';
import { readdir, stat, statfs } from 'fs/promises';

// Las fotos van a un volumen para que no se pierdan en cada despliegue. Orden: FOTOS_DIR si está definida;
// si no, el volumen que Railway tenga montado en el servicio (no hace falta ninguna variable); si no, ./datos/fotos.
const volumen = process.env.RAILWAY_VOLUME_MOUNT_PATH;
export const FOTOS_DIR = process.env.FOTOS_DIR || (volumen ? join(volumen, 'fotos') : join(process.cwd(), 'datos', 'fotos'));

// Tamaño de cada foto guardada (nombre de archivo -> bytes) y espacio libre del disco donde están.
export async function espacioFotos(): Promise<{ tam: Map<string, number>; usado: number; libre: number | null }> {
  const tam = new Map<string, number>();
  let usado = 0, libre: number | null = null;
  try {
    for (const n of await readdir(/*turbopackIgnore: true*/ FOTOS_DIR)) {
      try { const s = await stat(join(/*turbopackIgnore: true*/ FOTOS_DIR, n)); if (s.isFile()) { tam.set(n, s.size); usado += s.size; } } catch { /* se borró recién */ }
    }
    const d = await statfs(/*turbopackIgnore: true*/ FOTOS_DIR);
    libre = Number(d.bavail) * Number(d.bsize);
  } catch { /* todavía no hay carpeta de fotos */ }
  return { tam, usado, libre };
}

export function tamano(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(bytes > 0 ? 1 : 0, Math.round(bytes / 1024))} KB`;
}
