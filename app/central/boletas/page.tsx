import { exigir } from '@/lib/auth';
import { q, boletas, boletasPorEmpleado, getConfig } from '@/lib/db';
import { hoyAR, esFecha, fechaCorta, hora } from '@/lib/fecha';
import { formatMonto } from '@/lib/monto';

// Cantidad de boletas que hizo cada empleado, por tipo, en el período elegido (mes o quincena).
export default async function Boletas({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string }> }) {
  await exigir('central');
  const hoy = hoyAR(), sp = await searchParams;
  const mes = hoy.slice(0, 7);
  const desde = esFecha(sp.desde) ? sp.desde : `${mes}-01`;
  const hasta = esFecha(sp.hasta) && sp.hasta >= desde ? sp.hasta : hoy;
  const cfg = await getConfig();
  const filas = await boletas(desde, hasta);
  const emp = boletasPorEmpleado(filas, cfg.precios);
  // Tickets del período, para ver la foto de cada uno debajo del empleado que lo cargó.
  const tickets = await q(`select g.id, g.monto, g.tipo, g.foto, g.creado_at, t.fecha, t.id as turno_id, t.usuario_id from cargas g join turnos t on t.id = g.turno_id
    where g.anulada_at is null and t.fecha between $1 and $2 order by t.fecha desc, g.creado_at desc`, [desde, hasta]);
  const tipos = [...new Set([...cfg.tipos_ticket, ...filas.map((f) => f.tipo)])];
  const hayPrecios = Object.keys(cfg.precios).length > 0;
  const tot = (tipo: string) => emp.reduce((a, e) => a + (e.porTipo[tipo]?.n ?? 0), 0);
  const total = emp.reduce((a, e) => ({ n: a.n + e.n, suma: Math.round((a.suma + e.suma) * 100) / 100, pago: Math.round((a.pago + e.pago) * 100) / 100 }), { n: 0, suma: 0, pago: 0 });
  // Atajos: quincenas del mes en curso y del anterior.
  const d = new Date(hoy + 'T00:00:00Z'); d.setUTCDate(0);
  const ant = d.toISOString().slice(0, 7), finAnt = d.toISOString().slice(0, 10);
  const atajos = [
    ['1ª quincena de este mes', `${mes}-01`, `${mes}-15`], ['2ª quincena de este mes', `${mes}-16`, hoy < `${mes}-16` ? `${mes}-16` : hoy], ['Este mes', `${mes}-01`, hoy],
    ['1ª quincena del mes pasado', `${ant}-01`, `${ant}-15`], ['2ª quincena del mes pasado', `${ant}-16`, finAnt], ['Mes pasado', `${ant}-01`, finAnt],
  ];
  return (
    <div className="col">
      <div className="fila-titulo">
        <div>
          <h1>Boletas por empleado</h1>
          <p className="sub">Del {fechaCorta(desde)} al {fechaCorta(hasta)}</p>
        </div>
        <form method="get" className="en-linea">
          <label htmlFor="desde">Desde<input id="desde" type="date" name="desde" defaultValue={desde} max={hoy} /></label>
          <label htmlFor="hasta">Hasta<input id="hasta" type="date" name="hasta" defaultValue={hasta} max={hoy} /></label>
          <button className="btn sec">Ver</button>
          <a className="btn sec" href={`/central/exportar?desde=${desde}&hasta=${hasta}`}>Descargar Excel</a>
        </form>
      </div>
      <p className="por-tipo">{atajos.map(([t, a, b]) => <a key={t} href={`/central/boletas?desde=${a}&hasta=${b}`}>{t}</a>)}</p>
      <div className="tiles">
        <div className="tile main"><div className="k">Boletas en el período</div><div className="v">{total.n}</div><div className="nota">{formatMonto(total.suma)} cobrados</div></div>
        {tipos.map((t) => <div className="tile" key={t}><div className="k">{t}</div><div className="v">{tot(t)}</div><div className="nota">{formatMonto(Math.round(filas.filter((f) => f.tipo === t).reduce((a, f) => a + f.suma, 0) * 100) / 100)}</div></div>)}
        {hayPrecios && <div className="tile"><div className="k">A pagar por boletas</div><div className="v">{formatMonto(total.pago)}</div></div>}
      </div>
      <section className="panel">
        {emp.length === 0 ? <p className="vacio">No se cargaron boletas en este período.</p> : (
          <div className="tabla-scroll">
            <table className="asist boletas" id="boletas-central">
              <thead><tr><th>Empleado</th>{tipos.map((t) => <th key={t} className="num">{t}</th>)}<th className="num">Total boletas</th><th className="num">Monto cobrado</th>{hayPrecios && <th className="num">A pagar</th>}</tr></thead>
              <tbody>
                {emp.map((e) => (
                  <tr key={e.usuario_id}>
                    <td>{e.nombre}{e.sucursal && <span className="tenue"> · {e.sucursal}</span>}</td>
                    {tipos.map((t) => <td key={t} className="num">{e.porTipo[t]?.n ?? 0}</td>)}
                    <td className="num"><b>{e.n}</b></td><td className="num">{formatMonto(e.suma)}</td>{hayPrecios && <td className="num"><b>{formatMonto(e.pago)}</b></td>}
                  </tr>
                ))}
                <tr className="total"><td><b>Total</b></td>{tipos.map((t) => <td key={t} className="num"><b>{tot(t)}</b></td>)}<td className="num"><b>{total.n}</b></td><td className="num"><b>{formatMonto(total.suma)}</b></td>{hayPrecios && <td className="num"><b>{formatMonto(total.pago)}</b></td>}</tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
      {emp.length > 0 && (
        <section className="panel" id="fotos-boletas">
          <h2 className="ph">Tickets y fotos del período</h2>
          <div className="pad col">
            {emp.map((e) => {
              const suyos = tickets.filter((g) => g.usuario_id === e.usuario_id);
              return (
                <details key={e.usuario_id} className="item" open={emp.length === 1}>
                  <summary><b>{e.nombre}</b> · {suyos.length} ticket{suyos.length === 1 ? '' : 's'} · {suyos.filter((g) => g.foto).length} con foto</summary>
                  <ul className="tickets">
                    {suyos.map((g) => (
                      <li key={g.id}>
                        {g.foto
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <a href={`/fotos/${g.id}`} target="_blank" title="Ver la foto en grande"><img src={`/fotos/${g.id}`} alt="Foto del ticket" loading="lazy" /></a>
                          : <span className="tenue">Sin foto</span>}
                        <span className="t">{fechaCorta(g.fecha)} {hora(g.creado_at)}</span>
                        <span className="m">{formatMonto(g.monto)}</span>
                        {g.tipo && <span className="pill idle">{g.tipo}</span>}
                        {g.foto && <a href={`/fotos/${g.id}`} target="_blank">Ver foto</a>}
                        <a href={`/central/turno/${g.turno_id}`}>Ver turno</a>
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })}
          </div>
        </section>
      )}
      <p className="ayuda">{cfg.pedir_cantidad ? 'La cantidad de boletas es la que cada empleado anota por tipo al cerrar la caja; la central puede corregirla desde el detalle del turno.' : 'Cada ticket cargado cuenta como una boleta.'} {hayPrecios
        ? `"A pagar" multiplica cada boleta por el pago cargado en Administración (${Object.entries(cfg.precios).map(([t, p]) => `${t}: ${formatMonto(p)}`).join(', ')}).`
        : 'Si cargás en Administración cuánto se paga por boleta de cada tipo, acá aparece también el total a pagarle a cada empleado.'} Cada empleado ve sus propias cantidades desde su celular.</p>
    </div>
  );
}
