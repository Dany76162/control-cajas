import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigir } from '@/lib/auth';
import { q, TICKETS_SQL, ticketsPorTipo, cierrePorTipo, boletasTurno, getConfig } from '@/lib/db';
import { hora, hoyAR, fechaCorta, diaHora } from '@/lib/fecha';
import { formatMonto } from '@/lib/monto';
import { estadoTurno, diferencia, type Turno } from '@/lib/estado';
import { FormAccion } from '@/componentes/FormAccion';
import { corregirTurno, cerrarPresencia, anularTicket } from '../../../acciones';

const NOMBRES: Record<string, string> = { monto_inicial: 'Cambio inicial', monto_conteo: 'Conteo del mediodía', monto_cierre: 'Total de cierre' };

export default async function TurnoDetalle({ params }: { params: Promise<{ id: string }> }) {
  await exigir('central');
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [t] = await q<Turno & { sucursal: string; direccion: string }>(
    `select t.*, ${TICKETS_SQL}, u.nombre as cajero, c.numero, s.nombre as sucursal, s.direccion from turnos t join usuarios u on u.id = t.usuario_id
     join sucursales s on s.id = t.sucursal_id left join cajas c on c.id = t.caja_id where t.id = $1`, [id]);
  if (!t) notFound();
  const corr = await q(`select c.*, u.nombre as quien from correcciones c join usuarios u on u.id = c.usuario_id where turno_id = $1 order by c.creado_at desc`, [id]);
  const cargas = await q(`select g.*, u.nombre as anulo from cargas g left join usuarios u on u.id = g.anulada_por where turno_id = $1 order by g.creado_at desc`, [id]);
  const porTipo = await ticketsPorTipo('t.id = $1', [id]);
  const cierre = t.caja_id ? await cierrePorTipo(id, (await getConfig()).tipos_ticket) : [];
  const declaradas = await boletasTurno(id);
  const tiposBoletas = cierre.length ? cierre.map((x) => x.tipo) : ['Sin tipo'];
  const pideCantidad = (await getConfig()).pedir_cantidad;
  const cerradoPorTipo = cierre.some((x) => x.contado !== null);
  const usaTipos = cerradoPorTipo || (!t.cierre_at && cierre.length > 1);
  const e = estadoTurno(t, hoyAR());
  const dif = diferencia(t);
  return (
    <div className="col angosto-m">
      <p><Link href={`/central?fecha=${t.fecha}`}>← Volver al panel del {fechaCorta(t.fecha)}</Link></p>
      <div>
        <h1>{t.sucursal}{t.numero ? `, caja ${t.numero}` : ''}</h1>
        <p className="sub">{t.cajero} · {fechaCorta(t.fecha)} · <span className={`pill ${e.tono}`}>{e.texto}</span></p>
      </div>
      <section className="panel">
        <dl className="datos">
          <dt>Presente</dt><dd>{diaHora(t.presente_at)}</dd>
          <dt>Apertura</dt><dd>{t.apertura_at ? `${diaHora(t.apertura_at)} · cambio inicial ${formatMonto(t.monto_inicial)}` : '—'}</dd>
          <dt>Conteo del mediodía</dt><dd>{t.conteo_at ? `${diaHora(t.conteo_at)} · ${formatMonto(t.monto_conteo)}` : '—'}</dd>
          <dt>Cierre</dt><dd>{t.cierre_at ? `${diaHora(t.cierre_at)}${t.caja_id ? ` · ${formatMonto(t.monto_cierre)}` : ''}` : '—'}</dd>
          <dt>Tickets</dt><dd>{t.tickets_n ? `${t.tickets_n} · suma ${formatMonto(t.tickets_suma)}` : 'Ninguno'}</dd>
          {porTipo.length > 0 && !(porTipo.length === 1 && porTipo[0].tipo === 'Sin tipo') && porTipo.map((x) => <span key={x.tipo} style={{ display: 'contents' }}><dt>· {x.tipo}</dt><dd>{x.n} · {formatMonto(x.suma)}</dd></span>)}
          {cerradoPorTipo && cierre.map((x) => {
            const d = Math.round(((x.contado ?? 0) - x.suma) * 100) / 100;
            return <span key={`c${x.tipo}`} style={{ display: 'contents' }}><dt>Cierre de {x.tipo}</dt><dd className={d && t.tickets_n ? 'err' : ''}>contado {formatMonto(x.contado ?? 0)} · tickets {formatMonto(x.suma)}{d && t.tickets_n ? ` · ${d > 0 ? 'sobran' : 'faltan'} ${formatMonto(Math.abs(d))}` : ''}</dd></span>;
          })}
          {Object.keys(declaradas).length > 0 && <><dt>Boletas declaradas</dt><dd id="boletas-declaradas">{Object.entries(declaradas).map(([tp, n]) => `${tp === 'Sin tipo' ? '' : tp + ': '}${n}`).join(' · ')}</dd></>}
          {dif !== null && dif !== 0 && <><dt>Diferencia</dt><dd className="err">El cajero declaró {formatMonto(Math.abs(dif))} {dif > 0 ? 'más' : 'menos'} que la suma de tickets</dd></>}
        </dl>
      </section>
      {cargas.length > 0 && (
        <section className="panel">
          <h2 className="ph" style={{ borderBottom: 0 }}>Tickets cargados</h2>
          <ul className="tickets">
            {cargas.map((g) => (
              <li key={g.id} className={g.anulada_at ? 'anulado' : ''}>
                {g.foto ? <a href={`/fotos/${g.id}`} target="_blank"><img src={`/fotos/${g.id}`} alt={`Foto del ticket de ${formatMonto(g.monto)}`} loading="lazy" /></a> : <span className="tenue">Sin foto</span>}
                <span className="t">{hora(g.creado_at)}</span>
                <span className="m">{formatMonto(g.monto)}</span>
                {g.tipo && <span className="pill idle">{g.tipo}</span>}
                {g.anulada_at
                  ? <span className="pill idle fin">Anulado por {g.anulo}: {g.anulada_motivo}</span>
                  : <details>
                      <summary>Anular este ticket</summary>
                      <FormAccion accion={anularTicket} boton="Anular ticket" secundario>
                        <input type="hidden" name="carga_id" value={g.id} />
                        <label htmlFor={`mot${g.id}`}>Motivo<input id={`mot${g.id}`} name="motivo" required minLength={5} /></label>
                      </FormAccion>
                    </details>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!t.caja_id && !t.cierre_at && (
        <section className="panel">
          <h2 className="ph">Registrar la salida</h2>
          <div className="pad">
            <FormAccion accion={cerrarPresencia} boton="Registrar salida ahora">
              <input type="hidden" name="turno_id" value={t.id} />
              <p className="ayuda">El empleado marcó presente y no registró la salida. Con esto el turno queda cerrado con la hora actual.</p>
            </FormAccion>
          </div>
        </section>
      )}
      {t.caja_id && (
        <section className="panel">
          <h2 className="ph">{t.cierre_at ? 'Corregir montos' : 'Corregir montos o cerrar el turno'}</h2>
          <div className="pad">
            <FormAccion accion={corregirTurno} boton="Guardar corrección">
              <input type="hidden" name="turno_id" value={t.id} />
              <p className="ayuda">Completá solo lo que quieras cambiar. {!t.cierre_at && (usaTipos ? 'Si cargás lo contado al cierre de cada tipo, el turno queda cerrado con la hora actual. ' : 'Si cargás el total de cierre, el turno queda cerrado con la hora actual. ')}Cada cambio queda registrado con tu usuario.</p>
              <label htmlFor="monto_inicial">Cambio inicial ($)<input id="monto_inicial" name="monto_inicial" inputMode="decimal" autoComplete="off" placeholder={formatMonto(t.monto_inicial)} /></label>
              <label htmlFor="monto_conteo">Conteo del mediodía ($)<input id="monto_conteo" name="monto_conteo" inputMode="decimal" autoComplete="off" placeholder={formatMonto(t.monto_conteo)} /></label>
              {usaTipos
                ? cierre.map((x, i) => <label key={x.tipo} htmlFor={`cierre_tipo_${i}`}>Contado al cierre de {x.tipo} ($)<input type="hidden" name={`nombre_tipo_${i}`} value={x.tipo} /><input id={`cierre_tipo_${i}`} name={`cierre_tipo_${i}`} inputMode="decimal" autoComplete="off" placeholder={x.contado === null ? '' : formatMonto(x.contado)} /></label>)
                : <label htmlFor="monto_cierre">Total de cierre ($)<input id="monto_cierre" name="monto_cierre" inputMode="decimal" autoComplete="off" placeholder={formatMonto(t.monto_cierre)} /></label>}
              {(pideCantidad || Object.keys(declaradas).length > 0) && tiposBoletas.map((tp, i) => <label key={`b${tp}`} htmlFor={`boletas_tipo_${i}`}>Cantidad de boletas{tp === 'Sin tipo' ? '' : ` de ${tp}`}<input type="hidden" name={`nombre_boletas_${i}`} value={tp} /><input id={`boletas_tipo_${i}`} name={`boletas_tipo_${i}`} inputMode="numeric" autoComplete="off" placeholder={declaradas[tp] === undefined ? '' : String(declaradas[tp])} /></label>)}
              <label htmlFor="motivo">Motivo<input id="motivo" name="motivo" required minLength={5} placeholder="Ej.: el cajero cargó un cero de más" /></label>
            </FormAccion>
          </div>
        </section>
      )}
      <section className="panel">
        <h2 className="ph">Historial de correcciones</h2>
        {corr.length === 0 ? <p className="vacio">Este turno no tiene correcciones.</p> : (
          <ul className="lista">
            {corr.map((c) => <li key={c.id}>{fechaCorta(hoyAR(c.creado_at))} {hora(c.creado_at)} · {c.quien} cambió {NOMBRES[c.campo] ?? (c.campo.startsWith('cierre:') ? `Cierre de ${c.campo.slice(7)}` : c.campo.startsWith('boletas:') ? `Boletas de ${c.campo.slice(8)}` : c.campo)} de {c.campo.startsWith('boletas:') ? (c.anterior ?? '—') : formatMonto(c.anterior)} a <b>{c.campo.startsWith('boletas:') ? c.nuevo : formatMonto(c.nuevo)}</b>. Motivo: {c.motivo}</li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
