import { exigir } from '@/lib/auth';
import { q, getConfig } from '@/lib/db';
import { FormAccion } from '@/componentes/FormAccion';
import { BotonWhatsApp } from '@/componentes/BotonWhatsApp';
import { FormEquipo } from '@/componentes/FormEquipo';
import { FormMarca } from '@/componentes/FormMarca';
import { getMarca } from '@/lib/marca';
import { diaHora } from '@/lib/fecha';
import { DIAS, resumenDias } from '@/lib/dias';
import { mostrarTelefono } from '@/lib/telefono';
import { randomBytes } from 'crypto';
import { SIN_VOLUMEN, listarCopias, estadoDrive, codigoDrive, fotosPendientes, COPIAS_A_CONSERVAR, CARPETA_DRIVE, VERSION_DRIVE } from '@/lib/copias';
import { guardarSucursal, guardarUsuario, guardarConfig, guardarMarca, generarAcceso, crearEquipo, revocarEquipo, copiaAhora, guardarDrive } from '../../acciones';
import { Clave } from '@/componentes/Clave';
import { Avisos } from '@/componentes/Avisos';
import { clavesPush } from '@/lib/push';
import { guardarAviso, quitarAviso, probarAviso, prepararSegundoPaso, activarSegundoPaso, cancelarSegundoPaso, quitarSegundoPaso } from '../../acciones';
import QRCode from 'qrcode';
import { enlaceApp, enGrupos } from '@/lib/totp';

export default async function Admin() {
  const yo = await exigir('central');
  const [paso2] = await q<{ totp_secreto: string | null; totp_activo: boolean }>(`select totp_secreto, totp_activo from usuarios where id = $1`, [yo.id]);
  const qr = paso2.totp_secreto && !paso2.totp_activo
    ? await QRCode.toString(enlaceApp(paso2.totp_secreto, yo.usuario, (await getMarca()).empresa), { type: 'svg', margin: 1, width: 220 }) : null;
  const sucs = await q(`select s.*, (select count(*)::int from cajas c where c.sucursal_id = s.id and c.activa) as cajas from sucursales s order by activa desc, nombre`);
  const usuarios = await q(`select u.id, u.nombre, u.usuario, u.rol, u.totp_activo, u.sucursal_id, u.caja_id, u.telefono, u.dias, u.fecha_ingreso::text, u.vacaciones_dias, u.vacaciones_inicial, u.vacaciones_tope, u.vacaciones_sin_tope, u.activo, s.nombre as sucursal, c.numero as caja from usuarios u left join sucursales s on s.id = u.sucursal_id left join cajas c on c.id = u.caja_id order by u.activo desc, u.rol, s.nombre nulls first, u.nombre`);
  const cfg = await getConfig();
  const marca = await getMarca();
  const copias = await listarCopias();
  // La clave que comparte esta instalación con la aplicación de Google se crea la primera vez que se abre esta pantalla.
  await q(`insert into config (clave, valor) values ('drive_clave', $1) on conflict do nothing`, [randomBytes(24).toString('hex')]);
  const drive = await estadoDrive();
  const fotosSinEnviar = drive.url ? await fotosPendientes() : 0;
  const peso = (b: number) => b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
  const equipos = await q(`select * from equipos where revocado_at is null and (token_hash is not null or enlace_expira_at > now()) order by creado_at`);
  const cajas = await q(`select id, sucursal_id, numero from cajas where activa order by numero`);
  const opcionesCaja = sucs.filter((s) => s.activa).map((s) => (
    <optgroup key={s.id} label={s.nombre}>{cajas.filter((c) => c.sucursal_id === s.id).map((c) => <option key={c.id} value={c.id}>{s.nombre} · Caja {c.numero}</option>)}</optgroup>
  ));
  const diasCampos = (clave: string | number, dias: number[] | null) => (
    <fieldset className="dias">
      <legend>Días de trabajo</legend>
      {DIAS.map((d, i) => (
        <label key={d} htmlFor={`d${clave}-${i + 1}`} className="check"><input id={`d${clave}-${i + 1}`} name={`dia${i + 1}`} type="checkbox" defaultChecked={!dias || dias.length === 0 || dias.includes(i + 1)} /> {d}</label>
      ))}
    </fieldset>
  );
  const opciones = sucs.filter((s) => s.activa).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>);
  return (
    <div className="col">
      <h1>Administración</h1>
      <section className="panel">
        <h2 className="ph">Configuración</h2>
        <div className="pad">
          <FormAccion accion={guardarConfig} boton="Guardar configuración" clase="form config">
            <div className="campos">
            <label htmlFor="cfg-inicial">Cambio inicial con el que abre cada caja ($)<input id="cfg-inicial" name="monto_inicial" inputMode="decimal" defaultValue={String(cfg.monto_inicial)} required /></label>
            <label htmlFor="cfg-vac-desde">Acumular saldo de vacaciones desde el año<input id="cfg-vac-desde" name="vacaciones_desde" type="number" min={2000} max={2100} defaultValue={cfg.vacaciones_desde} required /></label>
            <label htmlFor="cfg-vac-tope">Máximo de días de vacaciones que pasan al año siguiente (vacío: sin tope)<input id="cfg-vac-tope" name="vacaciones_tope" type="number" min={0} max={400} defaultValue={cfg.vacaciones_tope ?? ''} /></label>
            <label htmlFor="cfg-tipos">Tipos de ticket, separados por coma (vacío: no se distinguen)<input id="cfg-tipos" name="tipos_ticket" defaultValue={cfg.tipos_ticket.join(', ')} placeholder="Pago Fácil, Western Union, Envíos por QR" /></label>
            {cfg.tipos_ticket.map((t, i) => (
              <label key={t} htmlFor={`cfg-precio-${i}`}>Pago al empleado por cada boleta de {t} ($, vacío: no se calcula)
                <input type="hidden" name={`precio_tipo_${i}`} value={t} />
                <input id={`cfg-precio-${i}`} name={`precio_${i}`} inputMode="decimal" autoComplete="off" defaultValue={cfg.precios[t] ? String(cfg.precios[t]) : ''} />
              </label>
            ))}
            </div>
            <label htmlFor="cfg-cantidad" className="check"><input id="cfg-cantidad" name="pedir_cantidad" type="checkbox" defaultChecked={cfg.pedir_cantidad} /> Pedir la cantidad de boletas de cada tipo al cerrar la caja</label>
            <label htmlFor="cfg-foto" className="check"><input id="cfg-foto" name="foto_obligatoria" type="checkbox" defaultChecked={cfg.foto_obligatoria} /> Exigir foto en cada ticket</label>
            <label htmlFor="cfg-presente" className="check"><input id="cfg-presente" name="presente_restringido" type="checkbox" defaultChecked={cfg.presente_restringido} /> Marcar presente solo desde equipos habilitados de la sucursal</label>
          </FormAccion>
        </div>
      </section>
      <section className="panel">
        <h2 className="ph">Avisos en este equipo</h2>
        <div className="pad col">
          <p className="ayuda">Cada celular o computadora de la central que los active recibe una notificación cuando un empleado marca presente. Se activa en cada equipo por separado.</p>
          <Avisos clave={(await clavesPush()).publica} guardar={guardarAviso} quitar={quitarAviso} probar={probarAviso} />
        </div>
      </section>
      <section className="panel" id="segundo-paso">
        <h2 className="ph">Segundo paso para entrar</h2>
        <div className="pad col">
          <p className="ayuda">Más seguridad para tu usuario ({yo.usuario}): además de la contraseña, el sistema pide un código de 6 números que cambia cada 30 segundos en una app de tu celular. Aunque alguien consiga tu contraseña, sin tu celular no puede entrar. Cada usuario de la central lo activa para sí mismo.</p>
          {paso2.totp_activo ? (
            <>
              <p className="okmsg">✔ Activado en este usuario.</p>
              <details className="item">
                <summary>Desactivar el segundo paso</summary>
                <FormAccion accion={quitarSegundoPaso} boton="Desactivar" secundario>
                  <label htmlFor="quitar-codigo">Código que muestra la app ahora<input id="quitar-codigo" name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required className="codigo" /></label>
                </FormAccion>
              </details>
            </>
          ) : qr && paso2.totp_secreto ? (
            <div className="paso2">
              <ol>
                <li>En tu celular, instalá <b>Google Authenticator</b> (o Microsoft Authenticator) desde la tienda de apps.</li>
                <li>En la app tocá <b>+</b> y elegí <b>Escanear un código QR</b>. Apuntá la cámara a este cuadro:
                  <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} />
                  <span className="ayuda">Si no podés escanear, elegí «Ingresar clave» en la app y escribí: <b className="clave-app">{enGrupos(paso2.totp_secreto)}</b></span>
                </li>
                <li>La app va a mostrar 6 números. Escribilos acá para terminar:
                  <FormAccion accion={activarSegundoPaso} boton="Activar">
                    <label htmlFor="activar-codigo">Código de 6 números<input id="activar-codigo" name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required className="codigo" /></label>
                  </FormAccion>
                </li>
              </ol>
              <FormAccion accion={cancelarSegundoPaso} boton="Cancelar" secundario />
            </div>
          ) : (
            <FormAccion accion={prepararSegundoPaso} boton="Activar el segundo paso" />
          )}
        </div>
      </section>
      <section className="panel">
        <h2 className="ph">Empresa y app</h2>
        <div className="pad col">
          <FormMarca accion={guardarMarca} empresa={marca.empresa} conLogo={marca.conLogo} version={marca.version} />
          <p className="ayuda">El nombre y el logo aparecen arriba en todas las pantallas y en el ícono de la app. Para dejar el sistema como app en una computadora o un celular: abrilo en Chrome o Edge y tocá <b>Instalar app</b> (arriba). En iPhone: abrilo en Safari, tocá Compartir y elegí «Agregar a inicio».</p>
        </div>
      </section>
      <section className="panel">
        <h2 className="ph">Sucursales</h2>
        <div className="pad col">
          {sucs.map((s) => (
            <details key={s.id} className="item">
              <summary><b>{s.nombre}</b> · {s.direccion}, {s.localidad} · {s.cajas} cajas {!s.activa && <span className="pill idle">Dada de baja</span>}</summary>
              <FormAccion accion={guardarSucursal} boton="Guardar" clase="form rejilla">
                <input type="hidden" name="id" value={s.id} />
                <label htmlFor={`sn${s.id}`}>Nombre<input id={`sn${s.id}`} name="nombre" defaultValue={s.nombre} required /></label>
                <label htmlFor={`sd${s.id}`}>Calle y número<input id={`sd${s.id}`} name="direccion" defaultValue={s.direccion} required /></label>
                <label htmlFor={`sl${s.id}`}>Localidad<input id={`sl${s.id}`} name="localidad" defaultValue={s.localidad} required /></label>
                <label htmlFor={`sc${s.id}`}>Cantidad de cajas<input id={`sc${s.id}`} name="cajas" type="number" min={1} max={50} defaultValue={s.cajas || 1} required /></label>
                <label htmlFor={`sa${s.id}`} className="check"><input id={`sa${s.id}`} name="activa" type="checkbox" defaultChecked={s.activa} /> Activa</label>
              </FormAccion>
              {s.activa && (
                <div className="equipos">
                  <h3>Equipos habilitados para marcar presente</h3>
                  {equipos.filter((e) => e.sucursal_id === s.id).length === 0 && <p className="ayuda">Ninguno todavía.</p>}
                  <ul>
                    {equipos.filter((e) => e.sucursal_id === s.id).map((e) => (
                      <li key={e.id}>
                        <span><b>{e.nombre}</b> · {e.token_hash ? `habilitado el ${diaHora(e.habilitado_at)}${e.ultimo_uso_at ? ` · último presente el ${diaHora(e.ultimo_uso_at)}` : ' · sin uso todavía'}` : 'enlace generado, falta abrirlo en el equipo'}</span>
                        <FormAccion accion={revocarEquipo} boton={e.token_hash ? 'Quitar' : 'Cancelar'} secundario clase="en-linea">
                          <input type="hidden" name="equipo_id" value={e.id} />
                        </FormAccion>
                      </li>
                    ))}
                  </ul>
                  <FormEquipo accion={crearEquipo} sucursalId={s.id} />
                </div>
              )}
            </details>
          ))}
          <details className="item" open={sucs.length === 0}>
            <summary><b>Agregar sucursal</b></summary>
            <FormAccion accion={guardarSucursal} boton="Crear sucursal" clase="form rejilla">
              <label htmlFor="sn-nueva">Nombre<input id="sn-nueva" name="nombre" placeholder="Sucursal 7" required /></label>
              <label htmlFor="sd-nueva">Calle y número<input id="sd-nueva" name="direccion" placeholder="Olavarría 400" required /></label>
              <label htmlFor="sl-nueva">Localidad<input id="sl-nueva" name="localidad" placeholder="Villa Celina" required /></label>
              <label htmlFor="sc-nueva">Cantidad de cajas<input id="sc-nueva" name="cajas" type="number" min={1} max={50} defaultValue={8} required /></label>
            </FormAccion>
          </details>
        </div>
      </section>
      <section className="panel">
        <h2 className="ph">Usuarios</h2>
        <div className="pad col">
          {usuarios.map((u) => (
            <details key={u.id} className="item">
              <summary><b>{u.nombre}</b> · {u.usuario} · {u.rol === 'central' ? `Central${u.totp_activo ? ' · con segundo paso' : ''}` : `Cajero, ${u.sucursal ?? 'sin sucursal'}${u.caja ? `, caja ${u.caja}` : ', sin caja asignada'} · ${resumenDias(u.dias)}`} {!u.activo && <span className="pill idle">Dado de baja</span>}</summary>
              <FormAccion accion={guardarUsuario} boton="Guardar" clase="form rejilla">
                <input type="hidden" name="id" value={u.id} />
                <label htmlFor={`un${u.id}`}>Nombre y apellido<input id={`un${u.id}`} name="nombre" defaultValue={u.nombre} required /></label>
                <label htmlFor={`ur${u.id}`}>Rol<select key={u.rol} id={`ur${u.id}`} name="rol" defaultValue={u.rol}><option value="cajero">Cajero</option><option value="central">Central</option></select></label>
                <label htmlFor={`uc${u.id}`}>Caja asignada<select key={u.caja_id ?? 0} id={`uc${u.id}`} name="caja_id" defaultValue={u.caja_id ?? ''}><option value="">Sin caja fija (elige al abrir)</option>{opcionesCaja}</select></label>
                <label htmlFor={`us${u.id}`}>Sucursal habitual, si no tiene caja fija<select key={u.sucursal_id ?? 0} id={`us${u.id}`} name="sucursal_id" defaultValue={u.sucursal_id ?? ''}><option value="">Ninguna</option>{opciones}</select></label>
                {diasCampos(u.id, u.dias)}
                <label htmlFor={`ui${u.id}`}>Fecha de ingreso<input id={`ui${u.id}`} name="fecha_ingreso" type="date" defaultValue={u.fecha_ingreso ?? ''} /></label>
                <label htmlFor={`uv${u.id}`}>Días de vacaciones por año (vacío: según antigüedad)<input id={`uv${u.id}`} name="vacaciones_dias" type="number" min={0} max={60} defaultValue={u.vacaciones_dias ?? ''} /></label>
                <label htmlFor={`uo${u.id}`}>Días de vacaciones que traía al empezar {cfg.vacaciones_desde}<input id={`uo${u.id}`} name="vacaciones_inicial" type="number" min={-200} max={400} defaultValue={u.vacaciones_inicial} /></label>
                <label htmlFor={`uk${u.id}`}>Tope propio de días que pasan al año siguiente (vacío: el general)<input id={`uk${u.id}`} name="vacaciones_tope" type="number" min={0} max={400} defaultValue={u.vacaciones_tope ?? ''} /></label>
                <label htmlFor={`ux${u.id}`} className="check"><input id={`ux${u.id}`} name="vacaciones_sin_tope" type="checkbox" defaultChecked={u.vacaciones_sin_tope} /> Sin tope de vacaciones para este empleado</label>
                <label htmlFor={`ut${u.id}`}>Celular con WhatsApp<input id={`ut${u.id}`} name="telefono" inputMode="tel" defaultValue={mostrarTelefono(u.telefono)} placeholder="11 5555-1234" /></label>
                <label htmlFor={`up${u.id}`}>Contraseña nueva (opcional)<Clave id={`up${u.id}`} name="password" autoComplete="new-password" minLength={8} /></label>
                <label htmlFor={`ua${u.id}`} className="check"><input id={`ua${u.id}`} name="activo" type="checkbox" defaultChecked={u.activo} /> Activo</label>
              </FormAccion>
              {u.rol === 'central' && u.totp_activo && u.id !== yo.id && (
                <details className="item" style={{ marginTop: 10 }}>
                  <summary>Quitarle el segundo paso (perdió el celular)</summary>
                  <FormAccion accion={quitarSegundoPaso} boton="Quitar el segundo paso" secundario>
                    <input type="hidden" name="usuario_id" value={u.id} />
                    <label htmlFor={`quitar-${u.id}`}>Tu contraseña, para confirmar<Clave id={`quitar-${u.id}`} name="password" autoComplete="current-password" required /></label>
                  </FormAccion>
                </details>
              )}
              {u.activo && u.telefono && <BotonWhatsApp accion={generarAcceso} usuarioId={u.id} />}
              {u.activo && !u.telefono && <p className="ayuda" style={{ paddingTop: 10 }}>Cargale el celular y guardá para poder mandarle el acceso por WhatsApp.</p>}
            </details>
          ))}
          <details className="item">
            <summary><b>Agregar usuario</b></summary>
            <FormAccion accion={guardarUsuario} boton="Crear usuario" clase="form rejilla">
              <label htmlFor="un-nuevo">Nombre y apellido<input id="un-nuevo" name="nombre" required /></label>
              <label htmlFor="uu-nuevo">Usuario para ingresar<input id="uu-nuevo" name="usuario" autoCapitalize="none" autoComplete="off" required /></label>
              {diasCampos('nuevo', null)}
              <label htmlFor="ui-nuevo">Fecha de ingreso<input id="ui-nuevo" name="fecha_ingreso" type="date" /></label>
              <label htmlFor="uv-nuevo">Días de vacaciones por año (vacío: según antigüedad)<input id="uv-nuevo" name="vacaciones_dias" type="number" min={0} max={60} /></label>
              <label htmlFor="uo-nuevo">Días de vacaciones que traía al empezar {cfg.vacaciones_desde}<input id="uo-nuevo" name="vacaciones_inicial" type="number" min={-200} max={400} defaultValue={0} /></label>
              <label htmlFor="uk-nuevo">Tope propio de días que pasan al año siguiente (vacío: el general)<input id="uk-nuevo" name="vacaciones_tope" type="number" min={0} max={400} /></label>
              <label htmlFor="ux-nuevo" className="check"><input id="ux-nuevo" name="vacaciones_sin_tope" type="checkbox" /> Sin tope de vacaciones para este empleado</label>
              <label htmlFor="ut-nuevo">Celular con WhatsApp<input id="ut-nuevo" name="telefono" inputMode="tel" placeholder="11 5555-1234" /></label>
              <label htmlFor="up-nuevo">Contraseña (vacía si le mandás el acceso por WhatsApp)<Clave id="up-nuevo" name="password" autoComplete="new-password" minLength={8} /></label>
              <label htmlFor="ur-nuevo">Rol<select id="ur-nuevo" name="rol" defaultValue="cajero"><option value="cajero">Cajero</option><option value="central">Central</option></select></label>
              <label htmlFor="uc-nuevo">Caja asignada<select id="uc-nuevo" name="caja_id" defaultValue=""><option value="">Sin caja fija (elige al abrir)</option>{opcionesCaja}</select></label>
              <label htmlFor="us-nuevo">Sucursal habitual, si no tiene caja fija<select id="us-nuevo" name="sucursal_id" defaultValue=""><option value="">Ninguna</option>{opciones}</select></label>
            </FormAccion>
          </details>
        </div>
      </section>
      <section className="panel">
        <h2 className="ph">Copias de seguridad</h2>
        <div className="pad col">
          {SIN_VOLUMEN && <p className="err" role="alert">Atención: este servidor no tiene un volumen (disco permanente) conectado. Las copias y las fotos se van a perder en la próxima actualización. Hay que agregar un volumen al servicio en Railway.</p>}
          {copias[0] && Date.now() - copias[0].hecha.getTime() > 30 * 3600_000 && <p className="err" role="alert">Atención: la última copia tiene más de un día. Puede que el disco esté lleno. Probá «Hacer una copia ahora» y, si falla, avisá a soporte.</p>}
          <p className="ayuda">El sistema guarda solo una copia de todos los datos (sucursales, empleados, turnos, tickets, presentismo, licencias y configuración) varias veces por día, y conserva las de los últimos {COPIAS_A_CONSERVAR} días. Las fotos de los tickets no van dentro de la copia: se bajan con «Descargar el día» en el panel y, con Drive conectado, se mandan solas a Drive.</p>
          {copias.length === 0 ? <p className="vacio">Todavía no hay copias. La primera se hace sola a los pocos minutos de encender el sistema.</p> : (
            <div className="scroll">
              <table className="asist">
                <thead><tr><th>Día</th><th>Última actualización</th><th>Tamaño</th><th></th></tr></thead>
                <tbody>
                  {copias.map((c) => (
                    <tr key={c.archivo}><td>{c.fecha.split('-').reverse().join('/')}</td><td>{diaHora(c.hecha)}</td><td>{peso(c.bytes)}</td><td><a href={`/central/copia?archivo=${c.archivo}`}>Descargar</a></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <FormAccion accion={copiaAhora} boton="Hacer una copia ahora" secundario />
          <h3>Envío automático a Google Drive</h3>
          {drive.url
            ? drive.error
              ? <p className="err" role="alert">La última copia no se pudo mandar a Drive: {drive.error} El sistema lo vuelve a intentar cada hora.</p>
              : <p className="okmsg">Conectado. Cada copia nueva se manda sola a la carpeta «{CARPETA_DRIVE}» del Drive.{drive.enviadaAt ? ` Último envío: ${diaHora(new Date(drive.enviadaAt))}.` : ''}</p>
            : <p className="ayuda">Sin conectar: las copias quedan solo en el mismo alojamiento que el sistema. Conectá un Drive para tenerlas también afuera, por si se pierde la cuenta de alojamiento.</p>}
          {drive.url && drive.version < VERSION_DRIVE && <p className="err" role="alert">Las fotos de los tickets todavía no se mandan: el código publicado en Google es de una versión anterior. Abrí el proyecto en script.google.com, reemplazá todo el código por el de abajo y publicalo con <b>Implementar → Administrar implementaciones → Editar (lápiz) → Versión: Nueva versión → Implementar</b>. La dirección no cambia. Después tocá Guardar acá.</p>}
          {drive.url && drive.version >= VERSION_DRIVE && (drive.fotosError
            ? <p className="err" role="alert">Las fotos no se pudieron mandar a Drive: {drive.fotosError} El sistema lo vuelve a intentar cada hora. Quedan {fotosSinEnviar} sin enviar.</p>
            : <p className="okmsg">Fotos de tickets: {fotosSinEnviar === 0 ? 'todas enviadas a Drive.' : `${fotosSinEnviar} esperando; salen solas dentro de la hora.`}</p>)}
          <details>
            <summary>Cómo conectarlo (una sola vez, 5 minutos)</summary>
            <ol className="lista">
              <li>Con la cuenta de Google donde querés guardar las copias, abrí <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">script.google.com</a> y creá un proyecto nuevo.</li>
              <li>Borrá lo que aparece escrito y pegá este código tal cual:
                <textarea id="drive-codigo" readOnly rows={8} defaultValue={codigoDrive(drive.clave)} style={{ width: '100%', fontFamily: 'monospace', fontSize: 13 }} />
              </li>
              <li>Tocá <b>Implementar → Nueva implementación</b>, elegí el tipo <b>Aplicación web</b>, en «Ejecutar como» dejá <b>Yo</b> y en «Quién tiene acceso» elegí <b>Cualquier persona</b>. Tocá Implementar y aceptá los permisos que pide Google.</li>
              <li>Copiá la <b>URL de la aplicación web</b> (termina en /exec), pegala acá abajo y guardá.</li>
            </ol>
          </details>
          <FormAccion accion={guardarDrive} boton={drive.url ? 'Guardar' : 'Conectar Drive'} secundario>
            <label htmlFor="drive-url">Dirección de la aplicación web de Google (vacío: desconectar)<input id="drive-url" name="url" type="url" defaultValue={drive.url} placeholder="https://script.google.com/macros/s/…/exec" /></label>
          </FormAccion>
          <p className="ayuda">En Drive se guardan las copias de los últimos {COPIAS_A_CONSERVAR} días; las más viejas pasan a la papelera. Las fotos de los tickets se mandan cada hora a la subcarpeta «Fotos», en archivos comprimidos por día, ordenadas por sucursal y caja; esas no se borran.</p>
        </div>
      </section>
    </div>
  );
}
