import { exigir } from '@/lib/auth';
import { q, getConfig, TICKETS_SQL, ticketsPorTipo, cierrePorTipo, boletas, type BoletasFila } from '@/lib/db';
import { esMes, nombreMes } from '@/lib/informe';
import { hora, hoyAR, fechaCorta, fechaLarga, diaHora } from '@/lib/fecha';
import { formatMonto } from '@/lib/monto';
import { recaudado, type Turno } from '@/lib/estado';
import { FormAccion } from '@/componentes/FormAccion';
import { FormTicket } from '@/componentes/FormTicket';
import { equipoActual } from '@/lib/equipo';
import { marcarPresente, abrirCaja, cargarConteo, cerrarCaja, registrarSalida, cargarTicket, anularTicket } from '../acciones';

export default async function Caja({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const u = await exigir('cajero');
  const hoy = hoyAR();
  const sp = await searchParams;
  const mes = esMes(sp.mes) && sp.mes <= hoy.slice(0, 7) ? sp.mes : hoy.slice(0, 7);
  const [anio, nm] = mes.split('-').map(Number);
  const finMes = `${mes}-${String(new Date(Date.UTC(anio, nm, 0)).getUTCDate()).padStart(2, '0')}`;
  const [bHoy, bQ1, bQ2] = await Promise.all([boletas(hoy, hoy, u.id), boletas(`${mes}-01`, `${mes}-15`, u.id), boletas(`${mes}-16`, finMes, u.id)]);
  const tiposMes = [...new Set([...bQ1, ...bQ2, ...bHoy].map((x) => x.tipo))];
  const de = (l: BoletasFila[], tipo?: string) => l.filter((x) => !tipo || x.tipo === tipo).reduce((a, x) => ({ n: a.n + x.n, suma: a.suma + x.suma }), { n: 0, suma: 0 });
  const bMes = [...bQ1, ...bQ2];
  const cfg = await getConfig();
  const [t] = await q<Turno & { sucursal: string; direccion: string; localidad: string }>(
    `select t.*, ${TICKETS_SQL}, c.numero, s.nombre as sucursal, s.direccion, s.localidad from turnos t
     join sucursales s on s.id = t.sucursal_id left join cajas c on c.id = t.caja_id
     where t.usuario_id = $1 and t.cierre_at is null`, [u.id]);
  const cerrados = await q<Turno & { sucursal: string }>(
    `select t.*, ${TICKETS_SQL}, c.numero, s.nombre as sucursal from turnos t join sucursales s on s.id = t.sucursal_id left join cajas c on c.id = t.caja_id
     where t.usuario_id = $1 and t.fecha = $2 and t.cierre_at is not null order by t.presente_at`, [u.id, hoy]);

  const [mia] = u.caja_id
    ? await q(`select c.id, c.numero, c.sucursal_id, s.nombre as sucursal, s.direccion, s.localidad from cajas c join sucursales s on s.id = c.sucursal_id where c.id = $1 and c.activa and s.activa`, [u.caja_id])
    : [];

  const paso = (n: number, titulo: string, hecho: boolean, actual: boolean, cuerpo: React.ReactNode) => (
    <li className={hecho ? 'hecho' : actual ? 'actual' : ''}>
      <span className="n">{hecho ? '✓' : n}</span>
      <div className="b"><h2>{titulo}</h2>{cuerpo}</div>
    </li>
  );

  let cuerpo: React.ReactNode;
  if (!t) {
    const sucs = await q(`select id, nombre, direccion, localidad from sucursales where activa order by nombre`);
    const equipo = cfg.presente_restringido ? await equipoActual() : null;
    const bloqueado = cfg.presente_restringido && !equipo;
    cuerpo = (
      <section className="panel">
        <ol className="pasos">
          {paso(1, 'Presente', false, true, bloqueado
            ? <p className="err" role="alert">El presente se marca desde un equipo habilitado de la sucursal, y este no lo está. Marcalo desde la computadora de la sucursal; después podés seguir desde tu celular.</p>
            : <FormAccion accion={marcarPresente} boton={cerrados.length ? 'Empezar otro turno' : 'Marcar presente'}>
              <label htmlFor="sucursal_id">Sucursal donde trabajás hoy
                <select id="sucursal_id" name="sucursal_id" defaultValue={equipo?.sucursal_id ?? mia?.sucursal_id ?? u.sucursal_id ?? ''} required>
                  <option value="" disabled>Elegí la sucursal</option>
                  {sucs.filter((s) => !equipo || s.id === equipo.sucursal_id).map((s) => <option key={s.id} value={s.id}>{s.nombre} · {s.direccion}, {s.localidad}</option>)}
                </select>
              </label>
              <p className="ayuda">La hora la registra el sistema.</p>
            </FormAccion>)}
          {paso(2, 'Apertura de caja', false, false, <p className="ayuda">Disponible después de marcar el presente.</p>)}
          {paso(3, 'Tickets', false, false, <p className="ayuda">Disponible con la caja abierta.</p>)}
          {paso(4, 'Conteo del mediodía', false, false, <p className="ayuda">Disponible con la caja abierta.</p>)}
          {paso(5, 'Cierre de caja', false, false, <p className="ayuda">Disponible con la caja abierta.</p>)}
        </ol>
      </section>
    );
  } else if (!t.caja_id) {
    const cajas = await q(
      `select c.id, c.numero, u.nombre as ocupada from cajas c
       left join turnos o on o.caja_id = c.id and o.cierre_at is null left join usuarios u on u.id = o.usuario_id
       where c.sucursal_id = $1 and c.activa order by c.numero`, [t.sucursal_id]);
    const fija = cajas.find((c) => c.id === u.caja_id);
    cuerpo = (
      <section className="panel">
        <ol className="pasos">
          {paso(1, 'Presente', true, false, <p>Marcado el {diaHora(t.presente_at)} en {t.sucursal}</p>)}
          {paso(2, 'Apertura de caja', false, true,
            <>
              {fija && fija.ocupada && <p className="err" role="alert">Tu caja, la {fija.numero}, todavía está abierta por {fija.ocupada}. Pedile que cierre su turno o avisá a la central.</p>}
              <FormAccion accion={abrirCaja} boton={fija ? `Abrir caja ${fija.numero}` : 'Abrir caja'}>
                {fija
                  ? <><input type="hidden" name="caja_id" value={fija.id} /><p className="tu-caja">Tu caja: <b>Caja {fija.numero}</b></p></>
                  : <label htmlFor="caja_id">Caja
                      <select id="caja_id" name="caja_id" defaultValue="" required>
                        <option value="" disabled>Elegí la caja</option>
                        {cajas.map((c) => <option key={c.id} value={c.id} disabled={!!c.ocupada}>Caja {c.numero}{c.ocupada ? ` (abierta por ${c.ocupada})` : ''}</option>)}
                      </select>
                    </label>}
                <label htmlFor="monto-inicial">Cambio inicial en caja ($)<input id="monto-inicial" name="monto" inputMode="decimal" autoComplete="off" defaultValue={String(cfg.monto_inicial)} required /></label>
              </FormAccion>
              <FormAccion accion={registrarSalida} boton="Registrar salida sin abrir caja" secundario />
            </>)}
          {paso(3, 'Tickets', false, false, <p className="ayuda">Disponible con la caja abierta.</p>)}
          {paso(4, 'Conteo del mediodía', false, false, <p className="ayuda">Disponible con la caja abierta.</p>)}
          {paso(5, 'Cierre de caja', false, false, <p className="ayuda">Disponible con la caja abierta.</p>)}
        </ol>
      </section>
    );
  } else {
    const cargas = await q(`select * from cargas where turno_id = $1 order by creado_at desc`, [t.id]);
    const porTipo = await ticketsPorTipo('t.id = $1', [t.id]);
    const cierre = await cierrePorTipo(t.id, cfg.tipos_ticket);
    const hay = (t.tickets_n ?? 0) > 0;
    cuerpo = (
      <section className="panel">
        <ol className="pasos">
          {paso(1, 'Presente', true, false, <p>Marcado el {diaHora(t.presente_at)} en {t.sucursal}</p>)}
          {paso(2, 'Apertura de caja', true, false, <p>Caja {t.numero} abierta el {diaHora(t.apertura_at)} con {formatMonto(t.monto_inicial)} de cambio inicial</p>)}
          {paso(3, 'Tickets', false, true,
            <>
              <div className="total-turno"><span>{t.tickets_n} ticket{t.tickets_n === 1 ? '' : 's'} cargado{t.tickets_n === 1 ? '' : 's'}</span><b>{formatMonto(t.tickets_suma)}</b></div>
              {porTipo.length > 0 && cfg.tipos_ticket.length > 1 && <p className="por-tipo">{porTipo.map((x) => <span key={x.tipo}>{x.tipo}: <b>{formatMonto(x.suma)}</b> ({x.n})</span>)}</p>}
              <FormTicket accion={cargarTicket} fotoObligatoria={cfg.foto_obligatoria} tipos={cfg.tipos_ticket} />
            </>)}
          {paso(4, 'Conteo del mediodía', !!t.conteo_at, false,
            t.conteo_at
              ? <p>Cargado a las {hora(t.conteo_at)}: {formatMonto(t.monto_conteo)} contados</p>
              : <FormAccion accion={cargarConteo} boton="Cargar conteo" secundario>
                  <label htmlFor="monto-conteo">Recaudado contado en caja hasta ahora, sin el cambio inicial ($)<input id="monto-conteo" name="monto" inputMode="decimal" autoComplete="off" placeholder="Ej.: 850000" required /></label>
                </FormAccion>)}
          {paso(5, 'Cierre de caja', false, false,
            <FormAccion accion={cerrarCaja} boton="Cerrar caja" secundario>
              {cierre.length > 1
                ? <>
                    <p className="ayuda">Contá por separado lo de cada tipo, sin el cambio inicial. Si de alguno no hubo, poné 0.</p>
                    {cierre.map((x, i) => (
                      <label key={x.tipo} htmlFor={`monto-cierre-${i}`}>Contado de {x.tipo} ($){hay && <span className="tenue"> · tus tickets suman {formatMonto(x.suma)}</span>}
                        <input type="hidden" name={`nombre_tipo_${i}`} value={x.tipo} /><input type="hidden" name={`nombre_boletas_${i}`} value={x.tipo} />
                        <input id={`monto-cierre-${i}`} name={`monto_tipo_${i}`} inputMode="decimal" autoComplete="off" placeholder="Ej.: 850000" required />
                        {cfg.pedir_cantidad && <><span>Cantidad de boletas de {x.tipo} en el día</span>
                          <input id={`boletas-cierre-${i}`} name={`boletas_tipo_${i}`} inputMode="numeric" autoComplete="off" placeholder="Ej.: 120" required /></>}
                      </label>
                    ))}
                  </>
                : <>
                    <label htmlFor="monto-cierre">Total recaudado contado en caja, sin el cambio inicial ($)<input id="monto-cierre" name="monto" inputMode="decimal" autoComplete="off" placeholder="Ej.: 1650000" required /></label>
                    {hay && <p className="ayuda">Tiene que coincidir con la suma de tus tickets: {formatMonto(t.tickets_suma)}.</p>}
                    {cfg.pedir_cantidad && <label htmlFor="boletas-cierre-0">Cantidad de boletas{cierre.length === 1 ? ` de ${cierre[0].tipo}` : ''} que hiciste en el día<input type="hidden" name="nombre_boletas_0" value={cierre[0]?.tipo ?? 'Sin tipo'} /><input id="boletas-cierre-0" name="boletas_tipo_0" inputMode="numeric" autoComplete="off" placeholder="Ej.: 120" required /></label>}
                  </>}
              <label htmlFor="confirmo" className="check"><input id="confirmo" name="confirmo" type="checkbox" /> Confirmo el cierre. Después solo la central puede corregirlo.</label>
              {hay && <label htmlFor="con_diferencia" className="check"><input id="con_diferencia" name="con_diferencia" type="checkbox" /> Cierro con diferencia (el contado no coincide con los tickets)</label>}
              {!t.conteo_at && <p className="ayuda">Si tu turno termina antes del mediodía o empezó a la tarde, podés cerrar sin cargar el conteo.</p>}
            </FormAccion>)}
        </ol>
        {cargas.length > 0 && (
          <>
            <h2 className="ph" style={{ borderTop: '1px solid var(--line)', borderBottom: 0 }}>Tickets de este turno</h2>
            <ul className="tickets">
              {cargas.map((g) => (
                <li key={g.id} className={g.anulada_at ? 'anulado' : ''}>
                  <span className="t">{hora(g.creado_at)}</span>
                  <span className="m">{formatMonto(g.monto)}</span>
                  {g.tipo && <span className="pill idle">{g.tipo}</span>}
                  {g.foto ? <a href={`/fotos/${g.id}`} target="_blank">Ver foto</a> : <span className="tenue">Sin foto</span>}
                  {g.anulada_at
                    ? <span className="pill idle fin">Anulado: {g.anulada_motivo}</span>
                    : <details>
                        <summary>Me equivoqué, anular este ticket</summary>
                        <FormAccion accion={anularTicket} boton="Anular ticket" secundario>
                          <input type="hidden" name="carga_id" value={g.id} />
                          <label htmlFor={`mot${g.id}`}>Motivo<input id={`mot${g.id}`} name="motivo" required minLength={5} placeholder="Ej.: puse un cero de más" /></label>
                        </FormAccion>
                      </details>}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    );
  }

  return (
    <div className="col angosto-m cajero">
      <div>
        <h1>{u.nombre}</h1>
        <p className="sub">{fechaLarga(hoy)}{t ? ` · ${t.sucursal}${t.numero ? `, caja ${t.numero}` : ''} · ${t.direccion}, ${t.localidad}` : mia ? ` · ${mia.sucursal}, caja ${mia.numero} · ${mia.direccion}, ${mia.localidad}` : ''}</p>
      </div>
      {t && t.fecha < hoy && <div className="aviso crit" role="alert">Este turno quedó abierto desde el {fechaCorta(t.fecha)}. Cerralo para poder empezar el de hoy.</div>}
      <a className="btn" href="/transferencias">Transferencias · subir comprobante</a>
      {cuerpo}
      <section className="panel" id="mis-boletas">
        <h2 className="ph">Tus boletas</h2>
        <div className="pad col">
          <div className="total-hoy" id="total-hoy"><span>Hoy: {de(bHoy).n} boleta{de(bHoy).n === 1 ? '' : 's'}</span><b>{formatMonto(de(bHoy).suma)}</b></div>
          {bHoy.length > 0 && tiposMes.length > 1 && <p className="por-tipo hoy">{bHoy.map((x) => <span key={x.tipo}>{x.tipo}: <b>{x.n}</b> ({formatMonto(x.suma)})</span>)}</p>}
          <form method="get" className="en-linea">
            <label htmlFor="mes">Mes<input id="mes" type="month" name="mes" defaultValue={mes} max={hoy.slice(0, 7)} /></label>
            <button className="btn sec">Ver</button>
          </form>
          {bMes.length === 0 ? <p className="vacio">No cargaste boletas en {nombreMes(mes)}.</p> : (
            <div className="tabla-scroll">
              <h3>{nombreMes(mes).replace(/^./, (x) => x.toUpperCase())}</h3>
              <table className="asist boletas" id="boletas-mes">
                <thead><tr><th>Tipo</th><th className="num">1 al 15</th><th className="num">16 al fin</th><th className="num">Mes</th></tr></thead>
                <tbody>
                  {tiposMes.filter((t) => de(bMes, t).n > 0 || de(bMes, t).suma > 0).map((t) => (
                    <tr key={t}><td>{t}<br /><span className="tenue">{formatMonto(de(bMes, t).suma)}</span></td><td className="num">{de(bQ1, t).n}</td><td className="num">{de(bQ2, t).n}</td><td className="num"><b>{de(bMes, t).n}</b></td></tr>
                  ))}
                  <tr className="total"><td><b>Total</b><br /><b>{formatMonto(de(bMes).suma)}</b></td><td className="num"><b>{de(bQ1).n}</b></td><td className="num"><b>{de(bQ2).n}</b></td><td className="num"><b>{de(bMes).n}</b></td></tr>
                </tbody>
              </table>
            </div>
          )}
          <p className="ayuda">{cfg.pedir_cantidad ? 'La cantidad de boletas es la que anotás al cerrar la caja; las de hoy aparecen cuando cerrás.' : 'Cada ticket cargado cuenta como una boleta.'} Es lo mismo que ve la central.</p>
        </div>
      </section>
      {cerrados.length > 0 && (
        <section className="panel">
          <h2 className="ph">Tus turnos cerrados de hoy</h2>
          <ul className="lista">
            {cerrados.map((c) => (
              <li key={c.id}>
                {c.caja_id
                  ? <>{c.sucursal}, caja {c.numero}: de {hora(c.apertura_at)} a {hora(c.cierre_at)}, <b>{formatMonto(recaudado(c))}</b> recaudados</>
                  : <>{c.sucursal}: presente a las {hora(c.presente_at)}, salida a las {hora(c.cierre_at)}, sin caja</>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
