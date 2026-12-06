import { createHash } from 'crypto';
import { q } from '@/lib/db';
import { construirInforme, archivoInforme } from '@/lib/informe';

export const dynamic = 'force-dynamic';

// Descarga del informe mensual con el enlace que se le manda al contador. No pide usuario: vale el enlace, por 30 días.
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const hash = createHash('sha256').update((await params).token).digest('hex');
  const [e] = await q<{ mes: string }>(`select mes from informe_enlaces where token_hash = $1 and expira_at > now()`, [hash]);
  if (!e) return new Response('Este enlace venció o no es válido. Pedí que te manden el informe de nuevo.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(new Uint8Array(await construirInforme(e.mes)), {
    headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${archivoInforme(e.mes)}"`, 'Cache-Control': 'no-store' },
  });
}
