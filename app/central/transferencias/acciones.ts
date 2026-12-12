'use server';
import { getSesion } from '@/lib/auth';
import { q } from '@/lib/db';
import { revalidatePath } from 'next/cache';
import type { Resultado } from '@/app/acciones';
export async function revisarTransferencia(_:Resultado, f:FormData):Promise<Resultado> {
  const u=await getSesion();
  if(!u||u.rol!=='central')return {error:'Sin permiso.'};
  const id=Number(f.get('id')), estado=f.get('estado'), nota=String(f.get('nota')??'').trim().slice(0,500);
  if(!Number.isSafeInteger(id)||id<1||id>2147483647||(estado!=='verificada'&&estado!=='observada')||(estado==='observada'&&nota.length<5)) return {error:'Seleccioná un estado y, si observás, explicá el motivo.'};
  const r=await q("update transferencias set estado=$2,nota_revision=$3,revisado_por=$4,revisado_at=now() where id=$1 and estado='informada' returning id",[id,estado,nota||null,u.id]);
  if(!r.length)return {error:'Ya se revisó el registro.'};
  revalidatePath('/central/transferencias');revalidatePath('/central');return {ok:'Revisión registrada.'};
}
