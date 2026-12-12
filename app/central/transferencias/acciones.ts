'use server';
import { getSesion } from '@/lib/auth';
import { pool } from '@/lib/db';
import { parseMonto } from '@/lib/monto';
import { normalizarReferencia } from '@/lib/transferencias-validacion';
import { esFecha,hoyAR } from '@/lib/fecha';
import { revalidatePath } from 'next/cache';
import type { Resultado } from '@/app/acciones';
export async function revisarTransferencia(_:Resultado,f:FormData):Promise<Resultado>{
  const u=await getSesion();if(!u||u.rol!=='central')return {error:'Sin permiso.'};
  const id=Number(f.get('id')),estado=f.get('estado'),motivo=String(f.get('nota')??'').trim().slice(0,500);
  const monto=parseMonto(f.get('monto')), referencia=normalizarReferencia(f.get('referencia')),fecha=f.get('fecha'),responsable=Number(f.get('responsable'));
  const version=String(f.get('version')??'');
  if(!Number.isInteger(id)||id<1||id>2147483647||!['informada','verificada','observada','anulada'].includes(String(estado))||motivo.length<5||monto===null||monto<=0||!referencia||!esFecha(fecha)||fecha>hoyAR()||!Number.isInteger(responsable)||responsable<1||responsable>2147483647)return {error:'Completá los datos válidos y un motivo de al menos cinco caracteres.'};
  const cli=await pool.connect();
  try{
    await cli.query('begin');
    const campos='id,usuario_id,empleado_nombre,sucursal_id,sucursal_nombre,responsable_id,responsable_nombre,monto,referencia,fecha_operacion,estado,nota_revision,revisado_por,revisado_at';
    const {rows:[t]}=await cli.query('select '+campos+' from transferencias where id=$1 for update',[id]);
    if(!t||(t.revisado_at?.toISOString()??'')!==version){await cli.query('rollback');return {error:'El registro cambió. Actualizá la página.'};}
    const {rows:[r]}=await cli.query("select id,nombre from usuarios where id=$1 and rol='cajero'",[responsable]);
    if(!r){await cli.query('rollback');return {error:'Empleado no válido.'};}
    const {rows:[nuevo]}=await cli.query('update transferencias set monto=$2,referencia=$3,fecha_operacion=$4,responsable_id=$5,responsable_nombre=$6,estado=$7,nota_revision=$8,revisado_por=$9,revisado_at=now() where id=$1 returning '+campos,[id,monto,referencia,fecha,r.id,r.nombre,estado,motivo,u.id]);
    await cli.query('insert into transferencias_historial(transferencia_id,central_id,central_nombre,motivo,antes,despues) values($1,$2,$3,$4,$5,$6)',[id,u.id,u.nombre,motivo,JSON.stringify(t),JSON.stringify(nuevo)]);
    await cli.query('commit');
  }catch(err){await cli.query('rollback').catch(()=>{});if((err as {code?:string}).code==='23505')return {error:'El número de operación pertenece a otro registro.'};console.error(err);return {error:'No se pudo guardar la revisión.'};}
  finally{cli.release();}
  revalidatePath('/central/transferencias');revalidatePath('/central');revalidatePath('/transferencias');return {ok:'Revisión guardada con historial.'};
}
