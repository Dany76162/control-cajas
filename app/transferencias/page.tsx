import Link from 'next/link';
import { getSesion } from '@/lib/auth';
import { q } from '@/lib/db';
import { hoyAR,hora,fechaCorta } from '@/lib/fecha';
import { formatMonto } from '@/lib/monto';
import { sucursalTransferencia } from '@/lib/transferencias';
import { FormTransferencia } from '@/componentes/FormTransferencia';
import { Actualizar } from '@/componentes/Actualizar';

export default async function Transferencias({searchParams}:{searchParams:Promise<{error?:string;compartido?:string}>}) {
  const u=await getSesion(), hoy=hoyAR(), sp=await searchParams;
  const compartido=typeof sp.compartido==='string'&&/^[a-f0-9-]{36}$/.test(sp.compartido)?sp.compartido:'';
  if(!u||u.rol!=='cajero')return <section className="panel pad col"><h1>Ingresá con tu usuario de empleado</h1><p>El comprobante compartido se conserva temporalmente en este teléfono. Si hay otro usuario, cerrá su sesión primero.</p><Link className="btn" href={'/login'+(compartido?'?compartido='+compartido:'')}>Ingresar</Link></section>;
  const s=await sucursalTransferencia(u);
  const filas=await q("select id,fecha_operacion,creado_at,monto,referencia,estado,nota_revision,sucursal_nombre from transferencias where usuario_id=$1 order by id desc limit 100",[u.id]);
  return <div className="col angosto-m"><Actualizar segundos={20}/><Link href="/caja">Volver a mi caja</Link><h1>Mis transferencias</h1>
    <section className="panel"><h2 className="ph">Registrar transferencia</h2><div className="pad">{s?<FormTransferencia key={u.id+':'+compartido} compartidoId={compartido} usuario={u.id} nombre={u.nombre} sucursal={s.id} sucursalNombre={s.nombre} hoy={hoy} errorCompartir={sp.error==='compartir'}/>:<p>Marcá presente o pedí a central que te asigne una sucursal.</p>}</div></section>
    <section className="panel"><h2 className="ph">Últimos comprobantes enviados</h2><div className="pad col">{filas.length===0&&<p>Todavía no registraste transferencias.</p>}{filas.map(t=><div key={t.id} className="col"><b>{formatMonto(t.monto)} · {fechaCorta(t.fecha_operacion)} · {t.estado}</b><span>{t.sucursal_nombre} · Cargado {hora(t.creado_at)} · Nº {t.referencia}</span><a href={'/transferencias/archivo/'+t.id} target="_blank" rel="noreferrer">Ver comprobante</a>{t.nota_revision&&<p>{t.nota_revision}</p>}</div>)}</div></section>
  </div>;
}
