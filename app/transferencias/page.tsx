import Link from 'next/link';
import { exigir } from '@/lib/auth';
import { q } from '@/lib/db';
import { hoyAR,hora,fechaCorta } from '@/lib/fecha';
import { formatMonto } from '@/lib/monto';
import { sucursalTransferencia } from '@/lib/transferencias';
import { FormTransferencia } from '@/componentes/FormTransferencia';
import { Actualizar } from '@/componentes/Actualizar';

export default async function Transferencias({searchParams}:{searchParams:Promise<{error?:string}>}) {
  const u=await exigir('cajero'), hoy=hoyAR(), sp=await searchParams;
  const s=await sucursalTransferencia(u);
  const filas=await q("select id,fecha_operacion,creado_at,monto,referencia,estado,nota_revision,sucursal_nombre from transferencias where usuario_id=$1 order by id desc limit 100",[u.id]);
  return <div className="col angosto-m"><Actualizar segundos={20}/><Link href="/caja">Volver a mi caja</Link><h1>Mis transferencias</h1>
    <section className="panel"><h2 className="ph">Registrar transferencia</h2><div className="pad">{s?<FormTransferencia usuario={u.id} nombre={u.nombre} sucursal={s.id} sucursalNombre={s.nombre} hoy={hoy} errorCompartir={sp.error==='compartir'}/>:<p>Marcá presente o pedí a central que te asigne una sucursal.</p>}</div></section>
    <section className="panel"><h2 className="ph">Últimos comprobantes enviados</h2><div className="pad col">{filas.length===0&&<p>Todavía no registraste transferencias.</p>}{filas.map(t=><div key={t.id} className="col"><b>{formatMonto(t.monto)} · {fechaCorta(t.fecha_operacion)} · {t.estado}</b><span>{t.sucursal_nombre} · Cargado {hora(t.creado_at)} · Nº {t.referencia}</span><a href={'/transferencias/archivo/'+t.id} target="_blank" rel="noreferrer">Ver comprobante</a>{t.nota_revision&&<p>{t.nota_revision}</p>}</div>)}</div></section>
  </div>;
}
