import { exigir } from '@/lib/auth';
import { q } from '@/lib/db';
import { hoyAR, fechaCorta } from '@/lib/fecha';
import { TIPOS_LICENCIA } from '@/lib/licencias';
import { anioVacaciones } from '@/lib/vacaciones';
import { calcularSaldos } from '@/lib/saldos';
import { FormAccion } from '@/componentes/FormAccion';
import { guardarLicencia, quitarLicencia, guardarFeriado, quitarFeriado } from '../../acciones';

export default async function Licencias({ searchParams }: { searchParams: Promise<{ anio?: string }> }) {
  await exigir('central');
  const hoy = hoyAR();
  const pedido = Number((await searchParams).anio);
  const anio = Number.isInteger(pedido) && pedido >= 2000 && pedido <= 2100 ? pedido : anioVacaciones(hoy);
  const cajeros = await q(`select u.id, u.nombre, u.fecha_ingreso::text, u.vacaciones_dias, s.nombre as sucursal from usuarios u left join sucursales s on s.id = u.sucursal_id where u.rol = 'cajero' and u.activo order by s.nombre nulls last, u.nombre`);
  const lic = await q(
    `select l.id, l.tipo, l.anio, l.desde::text, l.hasta::text, l.nota, u.nombre, s.nombre as sucursal from licencias l join usuarios u on u.id = l.usuario_id
     left join sucursales s on s.id = u.sucursal_id where l.hasta >= ($1::date - 60) order by l.desde desc, u.nombre`, [hoy]);
  const feriados = await q(`select f.id, f.fecha::text, f.nombre, s.nombre as sucursal from feriados f left join sucursales s on s.id = f.sucursal_id where f.fecha >= ($1::date - 60) order by f.fecha, s.nombre nulls first`, [hoy]);
  const sucs = await q(`select id, nombre from sucursales where activa order by nombre`);
  const { desde: acumulaDesde, tope, saldos } = await calcularSaldos(anio);
  const fila = (l: any) => (
    <tr key={l.id}>
      <td>{l.nombre}<span className="tenue"> · {l.sucursal ?? 'sin sucursal'}</span></td>
      <td>{l.tipo}{l.anio ? <span className="tenue"> · de {l.anio}</span> : null}</td>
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
            <label htmlFor="lic-anio">Año al que corresponden (solo vacaciones)<input id="lic-anio" name="anio" type="number" min={2000} max={2100} placeholder="Automático" /></label>
            <label htmlFor="lic-nota">Nota (opcional)<input id="lic-nota" name="nota" maxLength={200} placeholder="Ej.: presentó certificado" /></label>
          </FormAccion>
        </div>
      </section>
      <section className="panel">
        <div className="ph fila-titulo">
          <h2>Saldo de vacaciones {anio}</h2>
          <form method="get" className="en-linea">
            <label htmlFor="saldo-anio">Año<input id="saldo-anio" name="anio" type="number" min={2000} max={2100} defaultValue={anio} style={{ width: 100 }} /></label>
            <button className="btn sec">Ver</button>
          </form>
        </div>
        {saldos.length === 0 ? <p className="vacio">No hay empleados cargados.</p> : (
          <div className="scroll">
            <table className="asist saldos">
              <thead><tr><th>Empleado</th><th>Ingreso</th><th className="num">De años anteriores</th><th className="num">Corresponden {anio}</th><th className="num">Tomados</th><th className="num">Saldo</th></tr></thead>
              <tbody>
                {saldos.map((c) => (
                  <tr key={c.id}>
                    <td>{c.nombre}<span className="tenue"> · {c.sucursal ?? 'sin sucursal'}</span></td>
                    <td>{c.fecha_ingreso ? fechaCorta(c.fecha_ingreso) : '—'}</td>
                    <td className="num">{c.arrastre === null ? '—' : c.arrastre}{c.vencidos > 0 && <span className="tenue"> · vencieron {c.vencidos}</span>}{c.topePropio && <span className="tenue"> · {c.topePropio}</span>}</td>
                    <td className="num">{c.corresponden === null ? <span className="pill warn">Falta cargar</span> : <>{c.corresponden}{c.aMano && <span className="tenue"> · fijado a mano</span>}</>}</td>
                    <td className="num">{c.usados}</td>
                    <td className="num">{c.saldo === null ? '—' : <b className={c.saldo < 0 ? 'err' : ''}>{c.saldo}</b>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="ayuda pad" style={{ borderTop: '1px solid var(--line)' }}>Días corridos. El saldo que queda de un año pasa al siguiente, a partir de {acumulaDesde}; lo que cada empleado traía de antes se carga en Administración. {tope === null ? 'No hay tope: pasa todo el saldo.' : `Pasan como máximo ${tope} días por año; el resto vence.`} Un empleado puede tener su propio tope, o ninguno, en Administración. También sale en el Excel. Sin días fijados a mano, se usa la escala por antigüedad al 31/12/{anio}: 14, 21, 28 o 35 días. "Falta cargar": no tiene fecha de ingreso ni días fijados. Si ingresó después del 30 de junio, ese año cuenta 0 y el proporcional se suma a mano en los días que traía.</p>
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
