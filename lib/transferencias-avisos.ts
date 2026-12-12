import { q } from './db';
import { avisarCentral } from './push';
import { formatMonto } from './monto';
import { hora } from './fecha';
type Aviso={id:number;empleado_nombre:string;sucursal_nombre:string;monto:number;creado_at:Date;fecha_operacion:string};
export async function enviarAvisosTransferencias(id?:number) {
  // Reserva cada aviso durante dos minutos: se puede recuperar si el servidor cae.
  const filas=await q<Aviso>(`with pendientes as (select id from transferencias where aviso_enviado_at is null and estado='informada'
    and aviso_proximo_at<=now() and ($1::int is null or id=$1) order by aviso_proximo_at,id limit 10 for update skip locked)
    update transferencias t set aviso_proximo_at=now()+interval '2 minutes', aviso_intentos=aviso_intentos+1 from pendientes p
    where t.id=p.id returning t.id,t.empleado_nombre,t.sucursal_nombre,t.monto,t.creado_at,t.fecha_operacion`,[id??null]);
  for(const t of filas){
    try{
      const n=await avisarCentral('Transferencia informada por '+t.empleado_nombre,t.sucursal_nombre+' · '+formatMonto(t.monto)+' · '+hora(t.creado_at)+' hs','/central/transferencias?fecha='+t.fecha_operacion,undefined,'transferencia-'+t.id);
      if(n>0)await q('update transferencias set aviso_enviado_at=now() where id=$1',[t.id]);
      else await q("update transferencias set aviso_proximo_at=now()+interval '5 minutes' where id=$1",[t.id]);
    }catch(err){console.error('No se pudo enviar el aviso de transferencia',t.id,err);}
  }
}
