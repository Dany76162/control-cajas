import bcrypt from 'bcryptjs';
import { q } from './db';
// Límite persistente y atómico por empleado, incluso con varios procesos.
export async function confirmarIdentidad(id:number, clave:unknown):Promise<'ok'|'error'|'bloqueada'> {
  if(typeof clave!=='string'||!clave||clave.length>200)return 'error';
  const [i]=await q<{intentos:number}>(`insert into transferencias_intentos(usuario_id,intentos,vence_at)
    values($1,1,now()+interval '5 minutes') on conflict(usuario_id) do update
    set intentos=case when transferencias_intentos.vence_at<=now() then 1 else transferencias_intentos.intentos+1 end,
        vence_at=case when transferencias_intentos.vence_at<=now() then now()+interval '5 minutes' else transferencias_intentos.vence_at end
    where transferencias_intentos.vence_at<=now() or transferencias_intentos.intentos<5 returning intentos`,[id]);
  if(!i)return 'bloqueada';
  const [u]=await q<{password_hash:string}>("select password_hash from usuarios where id=$1 and activo and rol='cajero'",[id]);
  if(!u||!await bcrypt.compare(clave,u.password_hash))return 'error';
  await q('delete from transferencias_intentos where usuario_id=$1',[id]);
  return 'ok';
}
