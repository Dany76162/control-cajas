import Link from 'next/link';
import { exigir } from '@/lib/auth';
import { q } from '@/lib/db';
import { hoyAR,esFecha,diaHora,fechaLarga } from '@/lib/fecha';
import { formatMonto } from '@/lib/monto';
import { Actualizar } from '@/componentes/Actualizar';
import { FormAccion } from '@/componentes/FormAccion';
import { revisarTransferencia } from './acciones';
export default async function CentralTransferencias({searchParams}:{searchParams:Promise<{fecha?:string}>}) {
  await exigir('central');
  const hoy=hoyAR(), sp=await searchParams, fecha=esFecha(sp.fecha)&&sp.fecha<=hoy?sp.fecha:hoy;
  const filas=await q("select t.id,t.fecha_operacion,t.creado_at,t.monto,t.referencia,t.estado,t.empleado_nombre,t.sucursal_nombre,t.nota_revision,t.revisado_at,u.nombre as revisor from transferencias t left join usuarios u on u.id=t.revisado_por where t.fecha_operacion=$1 order by t.creado_at desc",[fecha]);
  const total=(estado?:string)=>filas.filter(t=>!estado||t.estado===estado).reduce((a,t)=>a+t.monto,0);
  return <div className="col"><Actualizar segundos={20}/><h1>Transferencias de la cuenta compartida</h1><p className="sub">{fechaLarga(fecha)} · Actualización automática</p>
    <form method="get" className="en-linea"><label>Fecha de la operación<input type="date" name="fecha" max={hoy} defaultValue={fecha}/></label><button className="btn sec">Ver</button><Link href="/central/transferencias">Hoy</Link></form>
    <div className="tiles"><div className="tile main"><div className="k">Total informado ({filas.length})</div><div className="v">{formatMonto(total())}</div></div><div className="tile"><div className="k">Por revisar</div><div className="v">{formatMonto(total('informada'))}</div></div><div className="tile"><div className="k">Verificado manualmente</div><div className="v">{formatMonto(total('verificada'))}</div></div><div className="tile"><div className="k">Observado</div><div className="v">{formatMonto(total('observada'))}</div></div></div>
    <p className="ayuda">Los importes son transferencias informadas, no recaudación de caja. Verificá cada una contra el banco.</p>
    <section className="panel"><h2 className="ph">Comprobantes por empleado y sucursal</h2><div className="pad col">{filas.length===0&&<p>No hay transferencias registradas para este día.</p>}{filas.map(t=><article className="panel pad col" key={t.id}><h3>{formatMonto(t.monto)} · {t.empleado_nombre}</h3><p>{t.sucursal_nombre} · Recibido {diaHora(t.creado_at)} · Operación Nº {t.referencia}</p><p><b>Estado: {t.estado}</b> · <a href={'/transferencias/archivo/'+t.id} target="_blank" rel="noreferrer">Descargar comprobante</a></p>{t.estado==='informada'?<FormAccion accion={revisarTransferencia} boton="Guardar revisión" secundario><input type="hidden" name="id" value={t.id}/><label>Revisión<select name="estado" required defaultValue=""><option value="" disabled>Seleccioná</option><option value="verificada">Verificada en el banco</option><option value="observada">Observada</option></select></label><label>Nota (obligatoria si observás)<input name="nota" maxLength={500}/></label></FormAccion>:<p>Revisó {t.revisor} · {diaHora(t.revisado_at)} {t.nota_revision}</p>}</article>)}</div></section></div>;
}
