import Link from 'next/link';
import { exigir } from '@/lib/auth';
import { q, TICKETS_SQL, ticketsPorTipo } from '@/lib/db';
import { Actualizar } from '@/componentes/Actualizar';
import { Avisos } from '@/componentes/Avisos';
import { clavesPush } from '@/lib/push';
import { guardarAviso, quitarAviso, probarAviso } from '../acciones';
import { hora, hoyAR, fechaCorta, fechaLarga, esFecha } from '@/lib/fecha';
import { formatMonto } from '@/lib/monto';
import { estadoTurno, recaudado, type Turno } from '@/lib/estado';

export default async function Central({ searchParams }: { searchParams: Promise<{ fecha?: string }> }) {
  await exigir('central');
  const hoy = hoyAR(), ahora = new Date();
  const sp = await searchParams;
  const fecha = esFecha(sp.fecha) && sp.fecha <= hoy ? sp.fecha : hoy;
  const esHoy = fecha === hoy;

  const [sucs, cajas, turnos, viejos] = await Promise.all([
    q(`select * from sucursales s where activa or exists (select 1 from turnos t where t.sucursal_id = s.id and t.fecha = $1) order by nombre`, [fecha]),
    q(`select * from cajas c where activa or exists (select 1 from turnos t where t.caja_id = c.id and t.fecha = $1) order by numero`, [fecha]),
    q<Turno>(`select t.*, ${TICKETS_SQL}, u.nombre as cajero, c.numero from turnos t join usuarios u on u.id = t.usuario_id left join cajas c on c.id = t.caja_id where t.fecha = $1 order by t.presente_at`, [fecha]),
    q<Turno & { sucursal: string }>(`select t.*, ${TICKETS_SQL}, u.nombre as cajero, c.numero, s.nombre as sucursal from turnos t join usuarios u on u.id = t.usuario_id join sucursales s on s.id = t.sucursal_id left join cajas c on c.id = t.caja_id where t.cierre_at is null and t.fecha < $1 order by t.fecha`, [hoy]),
  ]);

  const est = (t: Turno) => estadoTurno(t, hoy, ahora);
  const total = Math.round(turnos.reduce((a, t) => a + recaudado(t), 0) * 100) / 100;
  const presentes = new Set(turnos.map((t) => t.usuario_id)).size;
  const abiertas = turnos.filter((t) => t.caja_id && !t.cierre_at).length;
  const conCaja = turnos.filter((t) => t.caja_id);
  const conteos = conCaja.filter((t) => t.conteo_at).length;
  const cerrados = conCaja.filter((t) => t.cierre_at).length;
  const pendientes = turnos.filter((t) => est(t).pendiente).length + (esHoy ? viejos.length : 0);
  const totalTickets = turnos.reduce((a, t) => a + (t.tickets_n ?? 0), 0);
  const totalCajas = cajas.filter((c) => c.activa).length;
  const porTipo = (await ticketsPorTipo('t.fecha = $1', [fecha]));
  const [transferencias] = await q<{ n: number; total: number; pendientes: number }>(
    "select count(*) filter (where estado<>'anulada')::int as n, coalesce(sum(monto) filter (where estado<>'anulada'),0) as total, count(*) filter (where estado = 'informada')::int as pendientes from transferencias where fecha_operacion = $1", [fecha]);
  const [pendientesTransferencias]=await q<{n:number}>("select count(*)::int as n from transferencias where estado in ('informada','observada')");
  const verTipos = porTipo.some((x) => x.tipo !== 'Sin tipo');

  const celda = (h: Date | null, m: number | null) => (h ? <><span className="t">{hora(h)}</span>{formatMonto(m)}</> : '—');

  return (
    <div className="col">
      {esHoy && <Actualizar segundos={20} />}
      {esHoy && <Avisos clave={(await clavesPush()).publica} guardar={guardarAviso} quitar={quitarAviso} probar={probarAviso} soloInvitar />}
      <div className="fila-titulo">
        <div>
          <h1>Panel de la central</h1>
          <p className="sub">{fechaLarga(fecha)}{esHoy ? ` · se actualiza solo · última vez ${hora(ahora)}` : ''}</p>
        </div>
        <div className="herramientas">
          <form method="get" className="en-linea">
            <label htmlFor="fecha">Ver otro día<input id="fecha" type="date" name="fecha" defaultValue={fecha} max={hoy} /></label>
            <button className="btn sec">Ver</button>
          </form>
          <a className="btn sec" href={`/central/descargar?fecha=${fecha}`} style={{ alignSelf: 'flex-end', textDecoration: 'none' }}>Descargar el día</a>
          <form method="get" action="/central/exportar" className="en-linea">
            <label htmlFor="desde">Excel desde<input id="desde" type="date" name="desde" defaultValue={fecha} max={hoy} required /></label>
            <label htmlFor="hasta">hasta<input id="hasta" type="date" name="hasta" defaultValue={fecha} max={hoy} required /></label>
            <button className="btn sec">Descargar</button>
          </form>
        </div>
      </div>

      {esHoy && viejos.length > 0 && (
        <div className="aviso crit" role="alert">
          <b>Turnos sin cerrar de días anteriores</b>
          <ul>
            {viejos.map((t) => (
              <li key={t.id}>{fechaCorta(t.fecha)} · {t.sucursal}{t.numero ? `, caja ${t.numero}` : ''} · {t.cajero} · <Link href={`/central/turno/${t.id}`}>Revisar y cerrar</Link></li>
            ))}
          </ul>
        </div>
      )}

      <div className="tiles">
        <div className="tile main"><div className="k">Recaudado {esHoy ? 'hoy' : 'en el día'}</div><div className="v">{formatMonto(total)}</div><div className="nota">{totalTickets} {totalTickets === 1 ? 'ticket cargado' : 'tickets cargados'}</div>{verTipos && <div className="nota">{porTipo.map((x) => `${x.tipo}: ${formatMonto(x.suma)}`).join(' · ')}</div>}</div>
        <div className="tile"><div className="k">Empleados presentes</div><div className="v">{presentes}</div><div className="nota">{abiertas} de {totalCajas} cajas abiertas{esHoy ? ' ahora' : ''}</div></div>
        <div className="tile"><div className="k">Conteos del mediodía</div><div className="v">{conteos}</div><div className="nota">{cerrados} {cerrados === 1 ? 'turno de caja cerrado' : 'turnos de caja cerrados'}</div></div>
        <div className="tile"><div className="k">Requieren atención</div><div className={`v ${pendientes ? 'crit' : 'ok'}`}>{pendientes}</div><div className="nota">Sin cerrar, sin conteo, con diferencia o presente sin caja</div></div>
      </div>

      <section className="panel">
        <h2 className="ph">Transferencias {esHoy ? 'de hoy' : 'del día'}</h2>
        <div className="pad col">
          <p><b>{transferencias.n} operaciones · {formatMonto(transferencias.total)}</b> informados en la cuenta compartida. {transferencias.pendientes} por revisar.</p>
          <p><Link href="/central/transferencias?pendientes=1">{pendientesTransferencias.n} transferencias pendientes de resolver (todos los días)</Link></p>
          <Link href={'/central/transferencias?fecha=' + fecha} className="btn sec">Ver comprobantes y empleados</Link>
        </div>
      </section>
      <section className="panel">
        <h2 className="ph">Sucursales</h2>
        {sucs.length === 0 && <p className="vacio">Todavía no hay sucursales. Cargalas en <Link href="/central/admin">Administración</Link>.</p>}
        <div className="scroll">
          <div className="sucs">
            {sucs.length > 0 && <div className="grilla cab"><span>Sucursal</span><span className="num">Presentes</span><span className="num">Cajas abiertas</span><span className="num">Tickets</span><span className="num">Recaudado</span><span>Estado</span></div>}
            {sucs.map((s) => {
              const ts = turnos.filter((t) => t.sucursal_id === s.id);
              const cs = cajas.filter((c) => c.sucursal_id === s.id);
              const p = ts.filter((t) => est(t).pendiente).length;
              const sinCaja = ts.filter((t) => !t.caja_id);
              return (
                <details key={s.id} open={p > 0}>
                  <summary className="grilla">
                    <span><b>{s.nombre}</b><small>{s.direccion}, {s.localidad}</small></span>
                    <span className="num">{new Set(ts.map((t) => t.usuario_id)).size}</span>
                    <span className="num">{ts.filter((t) => t.caja_id && !t.cierre_at).length} / {cs.filter((c) => c.activa).length}</span>
                    <span className="num">{ts.reduce((a, t) => a + (t.tickets_n ?? 0), 0)}</span>
                    <span className="num"><b>{formatMonto(ts.reduce((a, t) => a + recaudado(t), 0))}</b></span>
                    <span><span className={`pill ${p ? 'warn' : ts.length ? 'ok' : 'idle'}`}>{p ? `${p} pendiente${p > 1 ? 's' : ''}` : ts.length ? 'Al día' : 'Sin actividad'}</span></span>
                  </summary>
                  <table>
                    <thead><tr><th>Caja</th><th>Cajero</th><th>Presente</th><th>Apertura</th><th className="num">Tickets</th><th>Conteo mediodía</th><th>Cierre</th><th className="num">Recaudado</th><th>Estado</th><th></th></tr></thead>
                    <tbody>
                      {cs.flatMap((c) => {
                        const tc = ts.filter((t) => t.caja_id === c.id);
                        if (!tc.length) return [<tr key={`c${c.id}`}><td>Caja {c.numero}</td><td colSpan={7} className="tenue">Sin movimientos</td><td><span className="pill idle">Sin abrir</span></td><td></td></tr>];
                        return tc.map((t) => {
                          const e = est(t);
                          return (
                            <tr key={t.id}>
                              <td>Caja {c.numero}</td><td>{t.cajero}</td><td>{hora(t.presente_at)}</td>
                              <td>{celda(t.apertura_at, t.monto_inicial)}</td><td className="num">{t.tickets_n ? <>{t.tickets_n} · {formatMonto(t.tickets_suma)}</> : '—'}</td><td>{celda(t.conteo_at, t.monto_conteo)}</td><td>{celda(t.cierre_at, t.monto_cierre)}</td>
                              <td className="num">{formatMonto(recaudado(t))}</td>
                              <td><span className={`pill ${e.tono}`}>{e.texto}</span></td>
                              <td><Link href={`/central/turno/${t.id}`}>Detalle</Link></td>
                            </tr>
                          );
                        });
                      })}
                      {sinCaja.map((t) => {
                        const e = est(t);
                        return (
                          <tr key={t.id}>
                            <td className="tenue">Sin caja</td><td>{t.cajero}</td><td>{hora(t.presente_at)}</td><td>—</td><td className="num">—</td><td>—</td>
                            <td>{t.cierre_at ? <span className="t">{hora(t.cierre_at)}</span> : '—'}</td><td className="num">—</td>
                            <td><span className={`pill ${e.tono}`}>{e.texto}</span></td><td></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </details>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
