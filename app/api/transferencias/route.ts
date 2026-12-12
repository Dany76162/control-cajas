import { after } from 'next/server';
import { createHash } from 'node:crypto';
import { getSesion } from '@/lib/auth';
import { q } from '@/lib/db';
import { hoyAR, esFecha, hora } from '@/lib/fecha';
import { parseMonto, formatMonto } from '@/lib/monto';
import { avisarCentral } from '@/lib/push';
import { sucursalTransferencia } from '@/lib/transferencias';
import { MAX_COMPROBANTE, mimeComprobante, normalizarReferencia } from '@/lib/transferencias-validacion';

export const runtime = 'nodejs';
const error = (mensaje: string, status = 400) => Response.json({ error: mensaje }, { status });
export async function POST(req: Request) {
  const u = await getSesion();
  if (!u || u.rol !== 'cajero') return error('Ingresá con tu usuario de empleado.', 401);
  if (req.headers.get('x-control-cajas') !== 'transferencia' || req.headers.get('sec-fetch-site') === 'cross-site') return error('Solicitud no permitida.',403);
  const largo = Number(req.headers.get('content-length') || 0);
  if (largo > MAX_COMPROBANTE + 65536) return error('El archivo supera 4 MB.',413);
  const s = await sucursalTransferencia(u);
  if (!s) return error('No hay una sucursal identificada. Marcá presente o consultá a la central.');
  let f: FormData;
  try { f = await req.formData(); } catch { return error('No se pudo leer el comprobante.'); }
  if (f.get('confirmo') !== 'si' || f.get('usuario') !== String(u.id) || f.get('sucursal') !== String(s.id)) return error('Cambió el usuario o la sucursal. Recargá y confirmá tus datos.');
  const fecha = f.get('fecha'), monto = parseMonto(f.get('monto')), referencia = normalizarReferencia(f.get('referencia'));
  if (!esFecha(fecha) || fecha > hoyAR()) return error('La fecha de operación no es válida.');
  if (monto === null || monto <= 0) return error('Ingresá un monto mayor a cero.');
  if (!referencia) return error('Ingresá el número de operación del banco (letras y números).');
  const archivo = f.get('comprobante');
  if (!(archivo instanceof File) || archivo.size > MAX_COMPROBANTE || archivo.size < 1) return error('Adjuntá un comprobante de hasta 4 MB.');
  const bytes = Buffer.from(await archivo.arrayBuffer()), mime = mimeComprobante(bytes);
  if (!mime) return error('Usá un PDF o imagen JPG, PNG o WEBP válida.');
  const huella = createHash('sha256').update(bytes).digest('hex');
  const [fila] = await q<{ id: number; creado_at: Date }>(
    'insert into transferencias (usuario_id,sucursal_id,empleado_nombre,sucursal_nombre,fecha_operacion,monto,referencia,huella,mime,archivo) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing returning id,creado_at',
    [u.id,s.id,u.nombre,s.nombre,fecha,monto,referencia,huella,mime,bytes]);
  if (!fila) return error('Este comprobante o número de operación ya fue registrado en la cuenta compartida. Consultá a la central.',409);
  after(() => avisarCentral('Transferencia informada por '+u.nombre, s.nombre+' · '+formatMonto(monto)+' · '+hora(fila.creado_at)+' hs', '/central/transferencias?fecha='+fecha).catch(console.error));
  return Response.json({ id: fila.id }, { status: 201 });
}
