import { exigir } from '@/lib/auth';
import { q } from '@/lib/db';
import { hora, hoyAR, fechaLarga, esFecha } from '@/lib/fecha';
import { Actualizar } from '@/componentes/Actualizar';
import { trabaja } from '@/lib/dias';

type Fila = { usuario_id: number; nombre: string; entrada: Date; salida: Date | null; abierto: boolean; cajas: string[]; habitual: string | null; franco: boolean; licencia: string | null };

export default async function Presentismo({ searchParams }: { searchParams: Promise<{ fecha?: string }> }) {
  await exigir('central');
  const hoy = hoyAR(), ahora = new Date();
  const sp = await searchParams;
  const fecha = esFecha(sp.fecha) && sp.fecha <= hoy ? sp.fecha : hoy;
  const esHoy = fecha === hoy;
  const [sucs, turnos, cajeros, licencias, feriados] = await Promise.all([
    q(`select * from sucursales s where activa or exists (select 1 from turnos t where t.sucursal_id = s.id and t.fecha = $1) order by nombre`, [fecha]),
    q(`select t.usuario_id, t.sucursal_id, t.presente_at, t.cierre_at, c.numero, u.nombre, u.dias, u.sucursal_id as habitual_id, h.nombre as habitual
       from turnos t join usuarios u on u.id = t.usuario_id left join cajas c on c.id = t.caja_id left join sucursales h on h.id = u.sucursal_id
       where t.fecha = $1 order by t.presente_at`, [fecha]),
    q(`select id, nombre, sucursal_id, dias from usuarios where rol = 'cajero' and activo and sucursal_id is not null
       and (creado_at at time zone 'America/Argentina/Buenos_Aires')::date <= $1 order by nombre`, [fecha]),
    q(`select usuario_id, tipo from licencias where desde <= $1 and hasta >= $1`, [fecha]),
    q(`select nombre, sucursal_id from feriados where fecha = $1`, [fecha]),
  ]);
  const lic = new Map<number, string>(licencias.map((l) => [l.usuario_id, l.tipo]));
  const vinieron = new Map<number, string[]>(); // usuario -> sucursales donde marcó
  const porSuc = new Map<number, Map<number, Fila>>();
  for (const t of turnos) {
    const m = porSuc.get(t.sucursal_id) ?? new Map<number, Fila>();
    const f: Fila = m.get(t.usuario_id) ?? { usuario_id: t.usuario_id, nombre: t.nombre, entrada: t.presente_at, salida: null, abierto: false, cajas: [], habitual: t.habitual_id !== t.sucursal_id ? t.habitual : null, franco: !trabaja(t.dias, fecha), licencia: lic.get(t.usuario_id) ?? null };
    if (!t.cierre_at) f.abierto = true; else if (!f.salida || t.cierre_at > f.salida) f.salida = t.cierre_at;
    if (t.numero && !f.cajas.includes(`Caja ${t.numero}`)) f.cajas.push(`Caja ${t.numero}`);
    m.set(t.usuario_id, f);
    porSuc.set(t.sucursal_id, m);
    const nombreSuc: string = sucs.find((s) => s.id === t.sucursal_id)?.nombre ?? '';
    vinieron.set(t.usuario_id, [...new Set<string>([...(vinieron.get(t.usuario_id) ?? []), nombreSuc])]);
  }
  const totalPresentes = vinieron.size;
  const conLicencia = cajeros.filter((c) => !vinieron.has(c.id) && lic.has(c.id));
  // Feriado general (todas las sucursales) y feriados de una sucursal en particular.
  const feriado: string | null = feriados.find((f) => !f.sucursal_id)?.nombre ?? null;
  const feriadoDe = (sucursalId: number): string | null => feriados.find((f) => f.sucursal_id === sucursalId)?.nombre ?? feriado;
  const leTocaba = cajeros.filter((c) => !vinieron.has(c.id) && !lic.has(c.id) && trabaja(c.dias, fecha));
  const sinMarcar = leTocaba.filter((c) => !feriadoDe(c.sucursal_id));
  const porFeriado = leTocaba.filter((c) => feriadoDe(c.sucursal_id));
  const francos = cajeros.filter((c) => !vinieron.has(c.id) && !lic.has(c.id) && !trabaja(c.dias, fecha));

  return (
    <div className="col">
      {esHoy && <Actualizar segundos={30} />}
      <div className="fila-titulo">
        <div>
          <h1>Presentismo</h1>
          <p className="sub">{fechaLarga(fecha)}{esHoy ? ` · se actualiza solo · última vez ${hora(ahora)}` : ''}</p>
        </div>
        <form method="get" className="en-linea">
          <label htmlFor="fecha">Ver otro día<input id="fecha" type="date" name="fecha" defaultValue={fecha} max={hoy} /></label>
          <button className="btn sec">Ver</button>
        </form>
      </div>
      {feriado && <div className="aviso info" role="status"><b>Feriado: {feriado}.</b> Quienes no marcaron no cuentan como ausentes.</div>}
      <div className="tiles">
        <div className="tile main"><div className="k">Marcaron presente</div><div className="v">{totalPresentes}</div><div className="nota">Empleados con presente en el día</div></div>
        <div className="tile"><div className="k">{esHoy ? 'Sin marcar' : 'Ausentes'}</div><div className={`v ${sinMarcar.length ? 'crit' : 'ok'}`}>{sinMarcar.length}</div><div className="nota">Les tocaba trabajar y no marcaron en ninguna sucursal</div></div>
        <div className="tile"><div className="k">De franco</div><div className="v">{francos.length}</div><div className="nota">No trabajan este día de la semana</div></div>
        <div className="tile"><div className="k">Con licencia</div><div className="v">{conLicencia.length}</div><div className="nota">Vacaciones o licencia cargada</div></div>
      </div>
      {sucs.map((s) => {
        const filas = [...(porSuc.get(s.id)?.values() ?? [])];
        const faltan = sinMarcar.filter((c) => c.sucursal_id === s.id);
        const libres = francos.filter((c) => c.sucursal_id === s.id);
        const deLicencia = conLicencia.filter((c) => c.sucursal_id === s.id);
        const deFeriado = porFeriado.filter((c) => c.sucursal_id === s.id);
        const enOtra = cajeros.filter((c) => c.sucursal_id === s.id && vinieron.has(c.id) && !porSuc.get(s.id)?.has(c.id));
        return (
          <section className="panel" key={s.id}>
            <h2 className="ph">{s.nombre} <span className="tenue" style={{ fontWeight: 400 }}>· {s.direccion}, {s.localidad}{!feriado && feriadoDe(s.id) ? ` · Feriado en esta sucursal: ${feriadoDe(s.id)}` : ''} · {filas.length} presente{filas.length === 1 ? '' : 's'}{faltan.length ? `, ${faltan.length} ${esHoy ? 'sin marcar' : faltan.length === 1 ? 'ausente' : 'ausentes'}` : ''}{libres.length ? `, ${libres.length} de franco` : ''}{deLicencia.length ? `, ${deLicencia.length} con licencia` : ''}</span></h2>
            {filas.length + faltan.length + enOtra.length + libres.length + deLicencia.length + deFeriado.length === 0 ? <p className="vacio">Sin empleados asignados ni presentes.</p> : (
              <div className="scroll">
                <table className="asist">
                  <thead><tr><th>Empleado</th><th>Entrada</th><th>Salida</th><th>Caja</th><th>Estado</th></tr></thead>
                  <tbody>
                    {filas.map((f) => (
                      <tr key={f.usuario_id}>
                        <td>{f.nombre}{f.habitual && <span className="tenue"> · habitual de {f.habitual}</span>}{f.franco && <span className="tenue"> · vino en su franco</span>}{f.licencia && <span className="tenue"> · tenía cargado: {f.licencia}</span>}</td>
                        <td>{hora(f.entrada)}</td><td>{f.abierto ? '—' : hora(f.salida)}</td><td>{f.cajas.join(', ') || '—'}</td>
                        <td><span className={`pill ${f.abierto ? 'ok' : 'idle'}`}>{f.abierto ? 'Trabajando' : 'Se retiró'}</span></td>
                      </tr>
                    ))}
                    {faltan.map((c) => (
                      <tr key={c.id}><td>{c.nombre}</td><td>—</td><td>—</td><td>—</td><td><span className={`pill ${esHoy ? 'warn' : 'crit'}`}>{esHoy ? 'Sin marcar' : 'Ausente'}</span></td></tr>
                    ))}
                    {deFeriado.map((c) => (
                      <tr key={c.id}><td className="tenue">{c.nombre}</td><td>—</td><td>—</td><td>—</td><td><span className="pill idle">Feriado</span></td></tr>
                    ))}
                    {deLicencia.map((c) => (
                      <tr key={c.id}><td className="tenue">{c.nombre}</td><td>—</td><td>—</td><td>—</td><td><span className="pill idle">{lic.get(c.id)}</span></td></tr>
                    ))}
                    {libres.map((c) => (
                      <tr key={c.id}><td className="tenue">{c.nombre}</td><td>—</td><td>—</td><td>—</td><td><span className="pill idle">Franco</span></td></tr>
                    ))}
                    {enOtra.map((c) => (
                      <tr key={c.id}><td>{c.nombre}</td><td>—</td><td>—</td><td>—</td><td><span className="pill idle">Marcó en {vinieron.get(c.id)!.join(', ')}</span></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
