import Link from 'next/link';
import { exigir } from '@/lib/auth';
import { q } from '@/lib/db';
import { hoyAR,esFecha,diaHora,fechaLarga,fechaCorta } from '@/lib/fecha';
import { formatMonto } from '@/lib/monto';
import { Actualizar } from '@/componentes/Actualizar';
import { FormAccion } from '@/componentes/FormAccion';
import { revisarTransferencia } from './acciones';
import { Avisos } from '@/componentes/Avisos';
import { clavesPush } from '@/lib/push';
import { guardarAviso,quitarAviso,probarAviso } from '@/app/acciones';
export default async function CentralTransferencias({searchParams}:{searchParams:Promise<{fecha?:string;pendientes?:string}>}){
  await exigir('central');
  const hoy=hoyAR(),sp=await searchParams,fecha=esFecha(sp.fecha)&&sp.fecha<=hoy?sp.fecha:hoy,pendientes=sp.pendientes==='1';
  const [filas,empleados,contadores]=await Promise.all([
    q("select id,usuario_id,fecha_operacion,creado_at,monto,referencia,estado,empleado_nombre,sucursal_nombre,responsable_id,responsable_nombre,nota_revision,revisado_at,posible_duplicado,aviso_enviado_at from transferencias where ($2::boolean and estado in ('informada','observada')) or (not $2::boolean and fecha_operacion=$1) order by creado_at desc",[fecha,pendientes]),
    q("select id,nombre from usuarios where rol='cajero' order by nombre"),
    q<{n:number}>("select count(*)::int as n from transferencias where estado in ('informada','observada')")
  ]);
  const historial=filas.length?await q('select transferencia_id,central_nombre,motivo,antes,despues,creado_at from transferencias_historial where transferencia_id=any($1::int[]) order by id desc',[filas.map(t=>t.id)]):[];
  const total=(estado?:string)=>filas.filter(t=>estado?t.estado===estado:t.estado!=='anulada').reduce((a,t)=>a+Math.round(t.monto*100),0)/100;
  return <div className="col"><Actualizar segundos={20}/><Avisos clave={(await clavesPush()).publica} guardar={guardarAviso} quitar={quitarAviso} probar={probarAviso}/><h1>Transferencias de la cuenta compartida</h1><p className="sub">{pendientes?'Pendientes de todos los días':fechaLarga(fecha)} · Actualización automática</p>
  <form method="get" className="en-linea"><label>Fecha<input type="date" name="fecha" max={hoy} defaultValue={fecha}/></label><button className="btn sec">Ver</button><Link href="/central/transferencias">Hoy</Link><Link href="/central/transferencias?pendientes=1">Pendientes ({contadores[0].n})</Link></form>
  <form method="get" action="/central/transferencias/exportar" className="en-linea"><label>Excel desde<input name="desde" type="date" defaultValue={fecha} max={hoy} required/></label><label>Hasta<input name="hasta" type="date" defaultValue={fecha} max={hoy} required/></label><button className="btn sec">Descargar Excel</button></form>
  <div className="tiles"><div className="tile main"><div className="k">Total informado (sin anuladas)</div><div className="v">{formatMonto(total())}</div></div><div className="tile"><div className="k">Por revisar</div><div className="v">{formatMonto(total('informada'))}</div></div><div className="tile"><div className="k">Verificado</div><div className="v">{formatMonto(total('verificada'))}</div></div><div className="tile"><div className="k">Observado</div><div className="v">{formatMonto(total('observada'))}</div></div></div>
  <p className="ayuda">No se suma a la recaudación de caja. Verificá cada operación contra el banco. Las anulaciones conservan el comprobante original.</p>
  <section className="panel"><h2 className="ph">Comprobantes</h2><div className="pad col">{!filas.length&&<p>No hay registros.</p>}{filas.map(t=><article className="panel pad col" key={t.id}>
    <h3>{formatMonto(t.monto)} · {t.responsable_nombre||t.empleado_nombre}</h3><p>Registró: {t.empleado_nombre} · {t.sucursal_nombre} · Operación: {fechaCorta(t.fecha_operacion)} · Recibido: {diaHora(t.creado_at)} · Nº {t.referencia}</p>
    <p><b>{t.estado}</b> · <a href={'/transferencias/archivo/'+t.id}>Descargar comprobante</a> · {t.aviso_enviado_at?'Aviso aceptado por el servicio push':'Sin confirmación de aviso'}</p>
    {t.posible_duplicado&&<p className="aviso">Coincidencia de fecha e importe: verificar que sea una operación distinta.</p>}
    <details><summary>Revisar, corregir o anular</summary><FormAccion accion={revisarTransferencia} boton="Guardar con historial" secundario>
      <input type="hidden" name="id" value={t.id}/><input type="hidden" name="version" value={t.revisado_at?.toISOString()??''}/>
      <label>Importe<input name="monto" defaultValue={String(t.monto)} required/></label><label>Fecha<input type="date" name="fecha" defaultValue={t.fecha_operacion} max={hoy} required/></label><label>Número de operación<input name="referencia" defaultValue={t.referencia} maxLength={180} required/></label>
      <label>Responsable declarado<select name="responsable" defaultValue={t.responsable_id??t.usuario_id}>{empleados.map(u=><option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>
      <label>Estado<select name="estado" defaultValue={t.estado}><option value="informada">Pendiente</option><option value="verificada">Verificada en el banco</option><option value="observada">Observada</option><option value="anulada">Anulada</option></select></label>
      <label>Motivo obligatorio<input name="nota" minLength={5} maxLength={500} required/></label>
    </FormAccion></details>
    {historial.filter(h=>h.transferencia_id===t.id).map((h,i)=><details key={i}><summary>{diaHora(h.creado_at)} · {h.central_nombre} · {h.motivo}</summary><p>Antes: {h.antes.estado} · {formatMonto(Number(h.antes.monto))} · {h.antes.referencia} · {h.antes.fecha_operacion} · {h.antes.responsable_nombre||h.antes.empleado_nombre}</p><p>Después: {h.despues.estado} · {formatMonto(Number(h.despues.monto))} · {h.despues.referencia} · {h.despues.fecha_operacion} · {h.despues.responsable_nombre||h.despues.empleado_nombre}</p></details>)}
  </article>)}</div></section></div>;
}
