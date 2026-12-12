import { after } from 'next/server';
import { createHash } from 'node:crypto';
import { getSesion } from '@/lib/auth';
import { hoyAR, esFecha } from '@/lib/fecha';
import { parseMonto } from '@/lib/monto';
import { confirmarIdentidad } from '@/lib/transferencias-identidad';
import { enviarAvisosTransferencias } from '@/lib/transferencias-avisos';
import { pool } from '@/lib/db';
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
  const identidad=await confirmarIdentidad(u.id,f.get('clave'));
  if(identidad==='bloqueada')return error('Demasiados intentos. Esperá cinco minutos.',429);
  if(identidad!=='ok')return error('Contraseña incorrecta. Si no es tu usuario, salí e ingresá con el tuyo.',403);
  const fecha = f.get('fecha'), monto = parseMonto(f.get('monto')), referencia = normalizarReferencia(f.get('referencia'));
  if (!esFecha(fecha) || fecha > hoyAR()) return error('La fecha de operación no es válida.');
  if (monto === null || monto <= 0) return error('Ingresá un monto mayor a cero.');
  if (!referencia) return error('Ingresá el número de operación del banco (letras y números).');
  const archivo = f.get('comprobante');
  if (!(archivo instanceof File) || archivo.size > MAX_COMPROBANTE || archivo.size < 1) return error('Adjuntá un comprobante de hasta 4 MB.');
  const bytes = Buffer.from(await archivo.arrayBuffer()), mime = mimeComprobante(bytes);
  if (!mime) return error('Usá un PDF o imagen JPG, PNG o WEBP válida.');
  const huella = createHash('sha256').update(bytes).digest('hex');
  const cli=await pool.connect();
  let id=0;
  try {
    await cli.query('begin');
    // Serializa coincidencias por día e importe; no bloquea operaciones legítimas iguales.
    await cli.query('select pg_advisory_xact_lock(hashtext($1))',[fecha+'|'+monto.toFixed(2)]);
    const repetida=await cli.query('select id,usuario_id,monto,fecha_operacion::text as fecha,referencia,huella,estado from transferencias where referencia=$1 or huella=$2',[referencia,huella]);
    if(repetida.rowCount){
      await cli.query('rollback');
      const t=repetida.rows[0];
      if(repetida.rows.length===1&&t.estado!=='anulada'&&t.usuario_id===u.id&&Number(t.monto)===monto&&t.fecha===fecha&&t.referencia===referencia&&t.huella===huella)return Response.json({id:t.id,repetida:true});
      return error('Este comprobante o número de operación ya fue registrado. Consultá a central.',409);
    }
    const similar=await cli.query("select 1 from transferencias where fecha_operacion=$1 and monto=$2 and estado<>'anulada' limit 1",[fecha,monto]);
    if(similar.rowCount&&f.get('confirmo_similar')!=='si'){
      await cli.query('rollback');
      return Response.json({error:'Ya existe otra transferencia con la misma fecha e importe. Revisá el número de operación y confirmá si realmente es distinta.',similar:true},{status:409});
    }
    const r=await cli.query('insert into transferencias (usuario_id,sucursal_id,empleado_nombre,sucursal_nombre,fecha_operacion,monto,referencia,huella,mime,archivo,posible_duplicado) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict do nothing returning id',[u.id,s.id,u.nombre,s.nombre,fecha,monto,referencia,huella,mime,bytes,!!similar.rowCount]);
    if(!r.rowCount){await cli.query('rollback');return error('El comprobante ya fue registrado.',409);}
    id=r.rows[0].id;
    await cli.query('commit');
  }catch(err){await cli.query('rollback').catch(()=>{});console.error('Error registrando transferencia',err);return error('No se pudo guardar. Reintentá con el mismo comprobante.',503);}
  finally{cli.release();}
  after(()=>enviarAvisosTransferencias(id).catch(console.error));
  return Response.json({id},{status:201});
}
