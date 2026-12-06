import { exigir } from '@/lib/auth';
import { q } from '@/lib/db';
import { hoyAR, fechaCorta } from '@/lib/fecha';
import { TIPOS_LICENCIA } from '@/lib/licencias';
import { FormAccion } from '@/componentes/FormAccion';
import { guardarLicencia, quitarLicencia, guardarFeriado, quitarFeriado } from '../../acciones';

export default async function Licencias() {
  await exigir('central');
  const hoy = hoyAR();
  const cajeros = await q(`select u.id, u.nombre, s.nombre as sucursal from usuarios u left join sucursales s on s.id = u.sucursal_id where u.rol = 'cajero' and u.activo order by s.nombre nulls last, u.nombre`);
  const lic = await q(
    `select l.id, l.tipo, l.desde::text, l.hasta::text, l.nota, u.nombre, s.nombre as sucursal from licencias l join usuarios u on u.id = l.usuario_id
     left join sucursales s on s.id = u.sucursal_id where l.hasta >= ($1::date - 60) order by l.desde desc, u.nombre`, [hoy]);
  const feriados = await q(`select f.id, f.fecha::text, f.nombre, s.nombre as sucursal from feriados f left join sucursales s on s.id = f.sucursal_id where f.fecha >= ($1::date - 60) order by f.fecha, s.nombre nulls first`, [hoy]);
  const sucs = await q(`select id, nombre from sucursales where activa order by nombre`);
  const fila = (l: any) => (
    <tr key={l.id}>
      <td>{l.nombre}<span className="tenue"> · {l.sucursal ?? 'sin sucursal'}</span></td>
      <td>{l.tipo}</td>
      <td>{l.desde === l.hasta ? fechaCorta(l.desde) : `${fechaCorta(l.desde)} al ${fechaCorta(l.hasta)}`}</td>
      <td>{l.nota ?? '—'}</td>
      <td>
        <FormAccion accion={quitarLicencia} boton="Quitar" secundario clase="en-linea">
          <input type="hidden" name="licencia_id" value={l.id} />
        </FormAccion>
      </td>
    </tr>
  );
  const grupos: [string, any[]][] = [
    ['En curso', lic.filter((l) => l.desde <= hoy && l.hasta >= hoy)],
    ['Próximas', lic.filter((l) => l.desde > hoy).reverse()],
    ['Terminadas en los últimos 60 días', lic.filter((l) => l.hasta < hoy)],
  ];
  return (
    <div className="col">
      <div>
        <h1>Licencias y feriados</h1>
        <p className="sub">En los días cargados acá, los empleados no cuentan como ausentes en el presentismo.</p>
      </div>
      <section className="panel">
        <h2 className="ph">Cargar vacaciones o licencia de un empleado</h2>
        <div className="pad">
          <FormAccion accion={guardarLicencia} boton="Cargar" clase="form rejilla">
            <label htmlFor="lic-usuario">Empleado
              <select id="lic-usuario" name="usuario_id" defaultValue="" required>
                <option value="" disabled>Elegí el empleado</option>
                {cajeros.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {c.sucursal ?? 'sin sucursal'}</option>)}
              </select>
            </label>
            <label htmlFor="lic-tipo">Tipo<select id="lic-tipo" name="tipo" defaultValue={TIPOS_LICENCIA[0]}>{TIPOS_LICENCIA.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label htmlFor="lic-desde">Desde<input id="lic-desde" name="desde" type="date" defaultValue={hoy} required /></label>
            <label htmlFor="lic-hasta">Hasta (incluido)<input id="lic-hasta" name="hasta" type="date" defaultValue={hoy} required /></label>
            <label htmlFor="lic-nota">Nota (opcional)<input id="lic-nota" name="nota" maxLength={200} placeholder="Ej.: presentó certificado" /></label>
          </FormAccion>
        </div>
      </section>
      {grupos.map(([titulo, filas]) => (
        <section className="panel" key={titulo}>
          <h2 className="ph">{titulo}</h2>
          {filas.length === 0 ? <p className="vacio">Ninguna.</p> : (
            <div className="scroll">
              <table className="asist">
                <thead><tr><th>Empleado</th><th>Tipo</th><th>Período</th><th>Nota</th><th></th></tr></thead>
                <tbody>{filas.map(fila)}</tbody>
              </table>
            </div>
          )}
        </section>
      ))}
      <section className="panel">
        <h2 className="ph">Feriados</h2>
        <div className="pad">
          <FormAccion accion={guardarFeriado} boton="Cargar feriado" clase="form rejilla">
            <label htmlFor="fer-fecha">Fecha<input id="fer-fecha" name="fecha" type="date" defaultValue={hoy} required /></label>
            <label htmlFor="fer-nombre">Nombre<input id="fer-nombre" name="nombre" maxLength={80} placeholder="Ej.: Navidad" required /></label>
            <label htmlFor="fer-sucursal">Sucursal
              <select id="fer-sucursal" name="sucursal_id" defaultValue="">
                <option value="">Todas las sucursales</option>
                {sucs.map((s) => <option key={s.id} value={s.id}>Solo {s.nombre}</option>)}
              </select>
            </label>
          </FormAccion>
        </div>
        {feriados.length === 0 ? <p className="vacio" style={{ borderTop: '1px solid var(--line)' }}>Ningún feriado cargado.</p> : (
          <div className="scroll">
            <table className="asist feriados">
              <thead><tr><th>Fecha</th><th>Nombre</th><th>Sucursal</th><th></th></tr></thead>
              <tbody>
                {feriados.map((f) => (
                  <tr key={f.id}>
                    <td>{fechaCorta(f.fecha)}{f.fecha === hoy && <span className="tenue"> · hoy</span>}</td><td>{f.nombre}</td><td>{f.sucursal ?? 'Todas'}</td>
                    <td><FormAccion accion={quitarFeriado} boton="Quitar" secundario clase="en-linea"><input type="hidden" name="feriado_id" value={f.id} /></FormAccion></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
