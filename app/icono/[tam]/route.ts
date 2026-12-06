import { readFile } from 'fs/promises';
import { join } from 'path';
import { q } from '@/lib/db';

export const dynamic = 'force-dynamic';

// Ícono de la app: el logo de la empresa si se cargó uno, o el ícono por defecto.
export async function GET(_: Request, { params }: { params: Promise<{ tam: string }> }) {
  const tam = (await params).tam === '512' ? '512' : '192';
  const [fila] = await q<{ valor: string }>(`select valor from config where clave = $1`, [`logo_${tam}`]);
  const png = fila?.valor ? Buffer.from(fila.valor, 'base64') : await readFile(join(process.cwd(), 'public', `icono-${tam}.png`));
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' } });
}
