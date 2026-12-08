import { exigir } from '@/lib/auth';
import { q } from '@/lib/db';
import { hoyAR } from '@/lib/fecha';
import { formatMonto } from '@/lib/monto';
import { mostrarTelefono } from '@/lib/telefono';
import { datosInforme, esMes, mesAnterior, nombreMes } from '@/lib/informe';
import { FormAccion } from '@/componentes/FormAccion';
import { EnviarInforme } from '@/componentes/EnviarInforme';
import { guardarContador, enviarInforme } from '../../acciones';

export default async function InformeContador({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await exigir('central');
  const actual = hoyAR().slice(0, 7);
  const sp = await searchParams;
  const mes = esMes(sp.mes) && sp.mes <= actual ? sp.mes : mesAnterior();
  const [i, cfg] = await Promise.all([datosInforme(mes), q(`select clave, valor from config where clave like 'contador\\_%'`)]);
  const c = Object.fromEntries(cfg.map((x) => [x.clave, x.valor]));
  const hayContador = !!(c.contador_telefono || c.contador_email);
  return (
    <div className="col">
      <div className="fila-titulo">
        <div>
          <h1>Informe para el contador</h1>
          <p className="sub">{nombreMes(mes).replace(/^./, (x) => x.toUpperCase())}{i.parcial ? ' · mes en curso: datos hasta hoy' : ''}</p>
        </div>
        <form method="get" className="en-linea">
          <label htmlFor="mes">Mes<input id="mes" type="month" name="mes" defaultValue={mes} max={actual} /></label>
          <button className="btn sec">Ver</button>
          <a className="btn sec" href={`/central/informe/descargar?mes=${mes}`}>Descargar Excel</a>
        </form>
      </div>
      <div className="tiles">
        <div className="tile main"><div className="k">Recaudado en el mes</div><div className="v">{formatMonto(i.total.recaudado)}</div><div className="nota">{i.total.tickets} tickets en {i.total.turnos} turnos de caja</div></div>
        <div className="tile"><div className="k">Turnos con diferencia</div><div className={`v ${i.total.conDiferencia ? 'crit' : 'ok'}`}>{i.total.conDiferencia}</div><div className="nota">Suma de diferencias: {formatMonto(i.total.sumaDiferencias)}</div></div>
        <div className="tile"><div className="k">Ausencias</div><div className="v">{i.personal.reduce((n, p) => n + p.ausencias, 0)}</div><div className="nota">Entre {i.personal.length} empleados</div></div>
        <div className="tile"><div className="k">Días de licencia</div><div className="v">{i.personal.reduce((n, p) => n + p.vacaciones + p.medica + p.otras, 0)}</div><div className="nota">Vacaciones, médicas y otras</div></div>
      </div>
      {i.porTipo.some((x) => x.tipo !== 'Sin tipo') && (
        <section className="panel">
          <h2 className="ph">Tickets por tipo</h2>
          <div className="scroll">
            <table className="asist">
              <thead><tr><th>Sucursal</th><th>Tipo</th><th className="num">Tickets</th><th className="num">Monto</th></tr></thead>
              <tbody>
                {i.porTipo.map((x) => <tr key={x.sucursal + x.tipo}><td>{x.sucursal}</td><td>{x.tipo}</td><td className="num">{x.n}</td><td className="num">{formatMonto(x.suma)}</td></tr>)}
                {[...new Set(i.porTipo.map((x) => x.tipo))].map((tp) => <tr key={tp}><td><b>Total</b></td><td><b>{tp}</b></td><td className="num"><b>{i.porTipo.filter((x) => x.tipo === tp).reduce((n, x) => n + x.n, 0)}</b></td><td className="num"><b>{formatMonto(i.porTipo.filter((x) => x.tipo === tp).reduce((n, x) => n + x.suma, 0))}</b></td></tr>)}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="panel">
        <h2 className="ph">Enviar al contador</h2>
        <div className="pad col">
          {hayContador
            ? <EnviarInforme key={mes} accion={enviarInforme} mes={mes} />
            : <p className="ayuda">Cargá abajo el celular o el correo del contador para poder mandarle el informe.</p>}
          <details className="item" open={!hayContador}>
            <summary><b>Datos del contador</b>{hayContador && <> · {c.contador_nombre || 'sin nombre'}{c.contador_telefono ? ` · ${mostrarTelefono(c.contador_telefono)}` : ''}{c.contador_email ? ` · ${c.contador_email}` : ''}</>}</summary>
            <FormAccion accion={guardarContador} boton="Guardar contador" clase="form rejilla">
              <label htmlFor="ct-nombre">Nombre<input id="ct-nombre" name="nombre" maxLength={60} defaultValue={c.contador_nombre ?? ''} /></label>
              <label htmlFor="ct-tel">Celular con WhatsApp<input id="ct-tel" name="telefono" inputMode="tel" placeholder="11 5555-1234" defaultValue={mostrarTelefono(c.contador_telefono)} /></label>
              <label htmlFor="ct-mail">Correo<input id="ct-mail" name="email" type="email" maxLength={120} defaultValue={c.contador_email ?? ''} /></label>
            </FormAccion>
          </details>
        </div>
      </section>
      <section className="panel">
        <h2 className="ph">Recaudación por sucursal</h2>
        {i.sucursales.length === 0 ? <p className="vacio">No hubo movimientos en este mes.</p> : (
          <div className="scroll">
            <table className="asist">
              <thead><tr><th>Sucursal</th><th className="num">Días con caja</th><th className="num">Turnos</th><th className="num">Tickets</th><th className="num">Recaudado</th><th className="num">Con diferencia</th><th className="num">Suma de diferencias</th></tr></thead>
              <tbody>
                {i.sucursales.map((s) => (
                  <tr key={s.id}><td>{s.sucursal}<span className="tenue"> · {s.direccion}, {s.localidad}</span></td><td className="num">{s.dias}</td><td className="num">{s.turnos}</td><td className="num">{s.tickets}</td><td className="num">{formatMonto(s.recaudado)}</td><td className="num">{s.conDiferencia}</td><td className="num">{formatMonto(s.sumaDiferencias)}</td></tr>
                ))}
                <tr><td><b>Total</b></td><td></td><td className="num"><b>{i.total.turnos}</b></td><td className="num"><b>{i.total.tickets}</b></td><td className="num"><b>{formatMonto(i.total.recaudado)}</b></td><td className="num"><b>{i.total.conDiferencia}</b></td><td className="num"><b>{formatMonto(i.total.sumaDiferencias)}</b></td></tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="panel">
        <h2 className="ph">Personal</h2>
        {i.personal.length === 0 ? <p className="vacio">No hay empleados cargados.</p> : (
          <div className="scroll">
            <table className="asist">
              <thead><tr><th>Empleado</th><th className="num">Debía trabajar</th><th className="num">Trabajados</th><th className="num">Ausencias</th><th className="num">Vacaciones</th><th className="num">Lic. médica</th><th className="num">Otras lic.</th><th className="num">Feriados</th><th className="num">Horas</th></tr></thead>
              <tbody>
                {i.personal.map((p) => (
                  <tr key={p.id}><td>{p.nombre}<span className="tenue"> · {p.sucursal || 'sin sucursal'}</span></td><td className="num">{p.debia}</td><td className="num">{p.trabajados}</td><td className="num">{p.ausencias}</td><td className="num">{p.vacaciones}</td><td className="num">{p.medica}</td><td className="num">{p.otras}</td><td className="num">{p.feriados}</td><td className="num">{p.horas.toLocaleString('es-AR')}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="ayuda">El Excel trae además la recaudación día por día, el detalle de licencias, las diferencias de caja y las correcciones del mes. Recaudado es el dinero cobrado en las cajas: no incluye sueldos, gastos ni comisiones.</p>
    </div>
  );
}
