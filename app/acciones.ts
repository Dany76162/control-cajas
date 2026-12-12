'use server';

import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { avisarCentral } from '@/lib/push';
import { hora } from '@/lib/fecha';
import { headers } from 'next/headers';
import { createHash } from 'crypto';
import { normalizarTelefono } from '@/lib/telefono';
import { cookies } from 'next/headers';
import { TIPOS_LICENCIA } from '@/lib/licencias';
import { anioVacaciones } from '@/lib/vacaciones';
import { esFecha, hoyAR } from '@/lib/fecha';
import { COOKIE_EQUIPO, hashEquipo, equipoActual } from '@/lib/equipo';
import { revalidatePath } from 'next/cache';
import { randomBytes } from 'crypto';
import { mkdir, writeFile, unlink } from 'fs/promises';
import { join } from 'path';
import { pool, q, HOY_SQL, getConfig, leerTipos, cierrePorTipo, boletasTurno } from '@/lib/db';
import { FOTOS_DIR } from '@/lib/fotos';
import { crearSesion, cerrarSesion, getSesion, crearPaso2, usarPaso2, cerrarPaso2, type Usuario } from '@/lib/auth';
import { nuevoSecreto, verificarCodigo } from '@/lib/totp';
import { parseMonto, formatMonto } from '@/lib/monto';
import { esMes, nombreMes } from '@/lib/informe';
import { getMarca, NOMBRE_APP } from '@/lib/marca';
import { hacerCopia, enviarPendienteADrive, enviarFotosADrive, estadoDrive, probarDrive, urlDriveValida, VERSION_DRIVE } from '@/lib/copias';

export type Resultado = { error?: string; ok?: string } | null;
const CAMBIO_TIPOS = 'Los tipos de ticket cambiaron mientras tenías la pantalla abierta. Volvé a cargar la página y completá de nuevo.';
const MONTO_INVALIDO = 'Escribí el monto en pesos, por ejemplo 850000 o 850.000,50.';

async function sesion(rol: 'cajero' | 'central'): Promise<Usuario | null> {
  const u = await getSesion();
  return u && u.rol === rol ? u : null;
}
const SIN_PERMISO: Resultado = { error: 'Tu sesión venció o no tenés permiso. Volvé a ingresar.' };
const txt = (f: FormData, k: string) => String(f.get(k) ?? '').trim().slice(0, 4000);
const num = (f: FormData, k: string) => { const n = Number(f.get(k)); return Number.isInteger(n) && n > 0 ? n : null; };
function listo() { revalidatePath('/', 'layout'); }

// ---------- Ingreso ----------
// Freno a los intentos de adivinar la contraseña: 5 fallos por usuario y equipo (IP) cada 5 minutos.
// Va por IP para que un tercero no pueda dejar afuera al dueño fallando a propósito con su usuario.
const intentos = new Map<string, { n: number; hasta: number }>();

export async function ingresar(_: Resultado, f: FormData): Promise<Resultado> {
  const usuario = txt(f, 'usuario').toLowerCase(), pass = String(f.get('password') ?? '');
  if (!usuario || !pass) return { error: 'Completá usuario y contraseña.' };
  if (!/^[a-z0-9._@+-]{1,60}$/.test(usuario) || pass.length > 200) return { error: 'Usuario o contraseña incorrectos.' };
  const ip = ((await headers()).get('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 60);
  const clave = `${usuario}|${ip}`, ahora = Date.now();
  if (intentos.size > 5000) for (const [k, v] of intentos) if (v.hasta <= ahora) intentos.delete(k);
  const i = intentos.get(clave);
  if (i && i.n >= 5 && i.hasta > ahora) return { error: 'Demasiados intentos fallidos. Esperá 5 minutos y probá de nuevo.' };
  // El intento se cuenta antes de verificar, así varios pedidos a la vez no esquivan el límite.
  intentos.set(clave, { n: i && i.hasta > ahora ? i.n + 1 : 1, hasta: ahora + 5 * 60_000 });
  const [u] = await q(`select id, password_hash, totp_activo from usuarios where usuario = $1 and activo`, [usuario]);
  const bien = await bcrypt.compare(pass, u?.password_hash ?? '$2b$10$0000000000000000000000000000000000000000000000000000.');
  if (!u || !bien) return { error: 'Usuario o contraseña incorrectos.' };
  intentos.delete(clave);
  // Con el segundo paso activado, la contraseña sola no alcanza: falta el código del celular.
  if (u.totp_activo) { await crearPaso2(u.id); redirect('/login/codigo'); }
  await crearSesion(u.id);
  const compartido=f.get('compartido');
  redirect(typeof compartido==='string'&&/^[a-f0-9-]{36}$/.test(compartido)?'/transferencias?compartido='+compartido:'/');
}

// Segundo paso del ingreso: el código de 6 números de la app del celular.
export async function ingresarCodigo(_: Resultado, f: FormData): Promise<Resultado> {
  const p = await usarPaso2();
  if (!p) { await cerrarPaso2(); redirect('/login'); }
  const [u] = await q(`select id, totp_secreto, totp_ultimo from usuarios where id = $1 and activo and totp_activo`, [p.usuario_id]);
  if (!u) { await cerrarPaso2(p.hash); redirect('/login'); }
  const paso = verificarCodigo(u.totp_secreto, txt(f, 'codigo'), u.totp_ultimo === null ? null : Number(u.totp_ultimo));
  if (paso === null) return { error: 'Ese código no es correcto o ya venció. Fijate el que muestra la app ahora y probá de nuevo.' };
  // Solo entra si nadie usó ese mismo código recién (dos pedidos a la vez).
  const [ok] = await q(`update usuarios set totp_ultimo = $2 where id = $1 and (totp_ultimo is null or totp_ultimo < $2) returning id`, [u.id, paso]);
  if (!ok) return { error: 'Ese código ya se usó. Esperá a que la app muestre uno nuevo.' };
  await cerrarPaso2(p.hash);
  await crearSesion(u.id);
  redirect('/');
}

export async function cancelarCodigo() {
  await cerrarPaso2();
  redirect('/login');
}

// Activar el segundo paso en el usuario propio: primero se genera la clave (queda sin activar)...
export async function prepararSegundoPaso(_: Resultado, f: FormData): Promise<Resultado> {
  void f;
  const u = await sesion('central');
  if (!u) return SIN_PERMISO;
  await q(`update usuarios set totp_secreto = $2, totp_ultimo = null where id = $1 and not totp_activo`, [u.id, nuevoSecreto()]);
  revalidatePath('/central/admin');
  return null;
}

// ...y recién se activa cuando la persona demuestra que la app del celular ya da los códigos correctos.
export async function activarSegundoPaso(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await sesion('central');
  if (!u) return SIN_PERMISO;
  const [x] = await q(`select totp_secreto from usuarios where id = $1 and not totp_activo`, [u.id]);
  if (!x?.totp_secreto) return { error: 'Empezá de nuevo: tocá «Activar el segundo paso».' };
  const paso = verificarCodigo(x.totp_secreto, txt(f, 'codigo'), null);
  if (paso === null) return { error: 'Ese código no es correcto. Escribí el que muestra la app en este momento.' };
  await q(`update usuarios set totp_activo = true, totp_ultimo = $2 where id = $1`, [u.id, paso]);
  revalidatePath('/central/admin');
  return { ok: 'Segundo paso activado. Desde ahora, para entrar con este usuario hace falta la contraseña y el código del celular.' };
}

export async function cancelarSegundoPaso(_: Resultado, f: FormData): Promise<Resultado> {
  void f;
  const u = await sesion('central');
  if (!u) return SIN_PERMISO;
  await q(`update usuarios set totp_secreto = null where id = $1 and not totp_activo`, [u.id]);
  revalidatePath('/central/admin');
  return null;
}

// Quitar el segundo paso: el propio (con un código, para que no lo saque quien encuentre la sesión abierta)
// o el de otro usuario de la central que perdió el celular (con la contraseña de quien lo quita).
export async function quitarSegundoPaso(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await sesion('central');
  if (!u) return SIN_PERMISO;
  const otro = num(f, 'usuario_id');
  if (otro && otro !== u.id) {
    const [yo] = await q(`select password_hash from usuarios where id = $1`, [u.id]);
    if (!(await bcrypt.compare(String(f.get('password') ?? ''), yo.password_hash))) return { error: 'Tu contraseña no es correcta.' };
    await q(`update usuarios set totp_activo = false, totp_secreto = null, totp_ultimo = null where id = $1 and rol = 'central'`, [otro]);
    await q(`delete from sesiones where usuario_id = $1`, [otro]);
    revalidatePath('/central/admin');
    return { ok: 'Se le quitó el segundo paso. Puede entrar con su contraseña y volver a activarlo.' };
  }
  const [x] = await q(`select totp_secreto, totp_ultimo from usuarios where id = $1 and totp_activo`, [u.id]);
  if (!x) return { error: 'El segundo paso no está activado.' };
  if (verificarCodigo(x.totp_secreto, txt(f, 'codigo'), x.totp_ultimo === null ? null : Number(x.totp_ultimo)) === null) return { error: 'Ese código no es correcto o ya se usó. Escribí el que muestra la app ahora.' };
  await q(`update usuarios set totp_activo = false, totp_secreto = null, totp_ultimo = null where id = $1`, [u.id]);
  revalidatePath('/central/admin');
  return { ok: 'Segundo paso desactivado. Este usuario vuelve a entrar solo con la contraseña.' };
}

// Primera instalación: crea el usuario de la central desde la web. Solo funciona mientras no exista ninguno.
export async function instalar(_: Resultado, f: FormData): Promise<Resultado> {
  const nombre = txt(f, 'nombre'), usuario = txt(f, 'usuario').toLowerCase();
  const pass = String(f.get('password') ?? ''), pass2 = String(f.get('password2') ?? '');
  if (!nombre || !/^[a-z0-9._@+-]{3,60}$/.test(usuario)) return { error: 'Completá el nombre y un usuario de 3 letras o más, sin espacios (puede ser un correo).' };
  if (pass.length < 8) return { error: 'La contraseña tiene que tener 8 caracteres o más.' };
  if (pass !== pass2) return { error: 'Las dos contraseñas no coinciden.' };
  const [u] = await q(
    `insert into usuarios (nombre, usuario, password_hash, rol)
     select $1, $2, $3, 'central' where not exists (select 1 from usuarios where rol = 'central') returning id`,
    [nombre, usuario, await bcrypt.hash(pass, 10)]);
  if (!u) return { error: 'El sistema ya está instalado. Ingresá con el usuario de la central.' };
  await crearSesion(u.id);
  redirect('/central/admin');
}

export async function salir() {
  await cerrarSesion();
  redirect('/login');
}

// ---------- Cajero ----------
export async function marcarPresente(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await sesion('cajero');
  if (!u) return SIN_PERMISO;
  const suc = num(f, 'sucursal_id');
  const [s] = await q(`select id, nombre from sucursales where id = $1 and activa`, [suc]);
  if (!s) return { error: 'Elegí la sucursal donde estás trabajando.' };
  if ((await getConfig()).presente_restringido) {
    const e = await equipoActual();
    if (!e) return { error: 'El presente se marca desde un equipo habilitado de la sucursal. Este no lo está.' };
    if (e.sucursal_id !== suc) return { error: `Este equipo está habilitado para ${e.sucursal}. Solo se puede marcar presente en esa sucursal.` };
    await q(`update equipos set ultimo_uso_at = now() where id = $1`, [e.id]);
  }
  const [{ n: deHoy }] = await q(`select count(*)::int as n from turnos where usuario_id = $1 and fecha = ${HOY_SQL}`, [u.id]);
  if (deHoy >= 8) return { error: 'Ya marcaste presente muchas veces hoy. Avisá a la central.' };
  try {
    await q(`insert into turnos (fecha, usuario_id, sucursal_id) values (${HOY_SQL}, $1, $2)`, [u.id, suc]);
  } catch (e: any) {
    if (e.code === '23505') return { error: 'Ya tenés un turno abierto. Cerralo antes de empezar otro.' };
    throw e;
  }
  // Aviso a los equipos de la central que lo activaron. Va después de responder, para no demorar al empleado.
  after(() => avisarCentral(`${u.nombre} marcó presente`, `${s.nombre} · ${hora(new Date())} hs`, '/central/presentismo').catch(() => {}));
  listo();
  return null;
}

// ---------- Avisos a la central ----------
export async function guardarAviso(texto: string): Promise<Resultado> {
  const u = await sesion('central');
  if (!u) return SIN_PERMISO;
  let s: any;
  try { s = JSON.parse(texto); } catch { return { error: 'No se pudieron activar los avisos en este equipo.' }; }
  const endpoint = String(s?.endpoint ?? ''), p256dh = String(s?.keys?.p256dh ?? ''), auth = String(s?.keys?.auth ?? '');
  // Solo los servicios de avisos de los navegadores (Chrome/Android, Firefox, Edge/Windows, Safari/iPhone).
  const valido = /^https:\/\/(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|[a-z0-9.-]+\.push\.apple\.com)\/[^\s]{10,1000}$/.test(endpoint) || (process.env.COOKIE_INSEGURA === '1' && /^http:\/\/localhost[:/]/.test(endpoint));
  if (!valido || !/^[\w-]{20,200}=*$/.test(p256dh) || !/^[\w-]{10,100}=*$/.test(auth)) return { error: 'No se pudieron activar los avisos en este equipo.' };
  await q(`insert into push_subs (usuario_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)
    on conflict (endpoint) do update set usuario_id = excluded.usuario_id, p256dh = excluded.p256dh, auth = excluded.auth`, [u.id, endpoint, p256dh, auth]);
  const h = await headers(), host = h.get('x-forwarded-host') ?? h.get('host');
  if (host) await q(`insert into config (clave, valor) values ('push_origen', $1) on conflict (clave) do update set valor = excluded.valor`, [`https://${host}`]);
  return { ok: 'Listo: este equipo va a recibir avisos de presentismo y transferencias.' };
}
export async function quitarAviso(endpoint: string): Promise<Resultado> {
  const u = await sesion('central');
  if (!u) return SIN_PERMISO;
  await q(`delete from push_subs where endpoint = $1 and usuario_id = $2`, [String(endpoint), u.id]);
  return null;
}
export async function probarAviso(): Promise<Resultado> {
  const u = await sesion('central');
  if (!u) return SIN_PERMISO;
  const n = await avisarCentral('Aviso de prueba', 'Así te va a llegar cuando un empleado marque presente.', '/central/presentismo', u.id);
  return n ? { ok: 'Aviso enviado. Tiene que aparecer en unos segundos.' } : { error: 'No se pudo enviar el aviso. Desactivá y volvé a activar los avisos en este equipo.' };
}

export async function abrirCaja(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await sesion('cajero');
  if (!u) return SIN_PERMISO;
  const caja = num(f, 'caja_id'), monto = parseMonto(txt(f, 'monto'));
  if (!caja) return { error: 'Elegí la caja que vas a abrir.' };
  if (monto === null) return { error: MONTO_INVALIDO };
  // Si el cajero tiene caja asignada en la sucursal donde marcó presente, solo puede abrir esa.
  if (u.caja_id && caja !== u.caja_id) {
    const [propia] = await q(`select 1 from cajas c join turnos t on t.sucursal_id = c.sucursal_id where c.id = $1 and c.activa and t.usuario_id = $2 and t.cierre_at is null`, [u.caja_id, u.id]);
    if (propia) return { error: 'Tenés una caja asignada; no podés abrir otra. Si hoy te toca otra, avisá a la central.' };
  }
  try {
    const r = await pool.query(
      `update turnos t set caja_id = c.id, apertura_at = now(), monto_inicial = $3
       from cajas c where c.id = $2 and c.activa and c.sucursal_id = t.sucursal_id
       and t.usuario_id = $1 and t.cierre_at is null and t.caja_id is null`,
      [u.id, caja, monto],
    );
    if (r.rowCount === 0) return { error: 'No se pudo abrir esa caja. Recargá la página y probá de nuevo.' };
  } catch (e: any) {
    if (e.code === '23505') return { error: 'Esa caja ya la tiene abierta otro cajero. Elegí otra o pedile que cierre su turno.' };
    throw e;
  }
  listo();
  return null;
}

export async function cargarConteo(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await sesion('cajero');
  if (!u) return SIN_PERMISO;
  const monto = parseMonto(txt(f, 'monto'));
  if (monto === null) return { error: MONTO_INVALIDO };
  const r = await pool.query(
    `update turnos set conteo_at = now(), monto_conteo = $2
     where usuario_id = $1 and cierre_at is null and caja_id is not null and conteo_at is null and fecha = ${HOY_SQL}`,
    [u.id, monto],
  );
  if (r.rowCount === 0) return { error: 'El conteo de este turno ya estaba cargado. Si hay un error, avisá a la central para que lo corrija.' };
  listo();
  return null;
}

export async function cerrarCaja(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await sesion('cajero');
  if (!u) return SIN_PERMISO;
  const [t] = await q(`select t.id, t.monto_conteo, (select count(*)::int from cargas g where g.turno_id = t.id and g.anulada_at is null) as n,
    (select coalesce(sum(g.monto), 0) from cargas g where g.turno_id = t.id and g.anulada_at is null) as suma
    from turnos t where t.usuario_id = $1 and t.cierre_at is null and t.caja_id is not null`, [u.id]);
  if (!t) return { error: 'No tenés una caja abierta.' };
  // Con más de un tipo de ticket, se cuenta y se cierra cada tipo por separado; el total es la suma.
  const cfg = await getConfig();
  const tipos = await cierrePorTipo(t.id, cfg.tipos_ticket);
  const porTipo = tipos.length > 1;
  const contados: { tipo: string; monto: number; suma: number }[] = [];
  let monto: number | null;
  if (porTipo) {
    for (const [i, x] of tipos.entries()) {
      if (txt(f, `nombre_tipo_${i}`) !== x.tipo) return { error: CAMBIO_TIPOS };
      const m = parseMonto(txt(f, `monto_tipo_${i}`));
      if (m === null) return { error: `Escribí lo contado de ${x.tipo} en pesos (0 si no hubo), por ejemplo 850000 o 850.000,50.` };
      contados.push({ tipo: x.tipo, monto: m, suma: x.suma });
    }
    monto = Math.round(contados.reduce((n, x) => n + x.monto, 0) * 100) / 100;
  } else {
    monto = parseMonto(txt(f, 'monto'));
    if (monto === null) return { error: MONTO_INVALIDO };
  }
  // Cantidad de boletas de cada tipo: se declara una sola vez, acá.
  const cantidades: { tipo: string; cantidad: number }[] = [];
  if (cfg.pedir_cantidad)
    for (const [i, x] of (tipos.length ? tipos : [{ tipo: 'Sin tipo' }]).entries()) {
      if (txt(f, `nombre_boletas_${i}`) !== x.tipo) return { error: CAMBIO_TIPOS };
      const crudo = txt(f, `boletas_tipo_${i}`), c = Number(crudo);
      if (!/^\d{1,6}$/.test(crudo)) return { error: `Escribí cuántas boletas hiciste${x.tipo === 'Sin tipo' ? '' : ` de ${x.tipo}`} (0 si no hubo). Solo el número.` };
      cantidades.push({ tipo: x.tipo, cantidad: c });
    }
  if (f.get('confirmo') !== 'on') return { error: 'Marcá la casilla para confirmar el cierre.' };
  if (t.n > 0 && f.get('con_diferencia') !== 'on') {
    const mal = contados.filter((x) => x.monto !== x.suma);
    if (mal.length)
      return { error: `Lo contado no coincide con tus tickets: ${mal.map((x) => `${x.tipo}: contaste ${formatMonto(x.monto)} y los tickets suman ${formatMonto(x.suma)} (diferencia ${formatMonto(Math.abs(x.monto - x.suma))})`).join('; ')}. Revisá los montos o los tickets. Si está bien así, marcá "Cierro con diferencia".` };
    if (!porTipo && monto !== t.suma)
      return { error: `El total que escribiste (${formatMonto(monto)}) no coincide con la suma de tus tickets (${formatMonto(t.suma)}). Diferencia: ${formatMonto(Math.abs(monto - t.suma))}. Revisá el monto o los tickets. Si está bien así, marcá "Cierro con diferencia".` };
  }
  if (t.monto_conteo !== null && monto < t.monto_conteo)
    return { error: `El total del turno no puede ser menor que el conteo del mediodía (${formatMonto(t.monto_conteo)}). Revisá ${porTipo ? 'los montos' : 'el monto'}.` };
  const cli = await pool.connect();
  try {
    await cli.query('begin');
    const r = await cli.query(`update turnos set cierre_at = now(), monto_cierre = $2 where id = $1 and cierre_at is null`, [t.id, monto]);
    if (r.rowCount) for (const x of cantidades) await cli.query(`insert into boletas_turno (turno_id, tipo, cantidad) values ($1, $2, $3) on conflict (turno_id, tipo) do update set cantidad = excluded.cantidad`, [t.id, x.tipo, x.cantidad]);
    if (r.rowCount) for (const x of contados) await cli.query(`insert into cierres_tipo (turno_id, tipo, monto) values ($1, $2, $3) on conflict (turno_id, tipo) do update set monto = excluded.monto`, [t.id, x.tipo, x.monto]);
    await cli.query('commit');
  } catch (e) {
    await cli.query('rollback');
    throw e;
  } finally {
    cli.release();
  }
  listo();
  return null;
}

export async function registrarSalida(_: Resultado, _f: FormData): Promise<Resultado> {
  const u = await sesion('cajero');
  if (!u) return SIN_PERMISO;
  await q(`update turnos set cierre_at = now() where usuario_id = $1 and cierre_at is null and caja_id is null`, [u.id]);
  listo();
  return null;
}

// ---------- Tickets ----------
export async function cargarTicket(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await sesion('cajero');
  if (!u) return SIN_PERMISO;
  const monto = parseMonto(txt(f, 'monto'));
  if (monto === null || monto <= 0) return { error: MONTO_INVALIDO };
  const [t] = await q(`select id, fecha < ${HOY_SQL} as viejo from turnos where usuario_id = $1 and cierre_at is null and caja_id is not null`, [u.id]);
  if (!t) return { error: 'No tenés una caja abierta.' };
  if (t.viejo) return { error: 'Este turno quedó abierto de un día anterior. Cerralo y marcá presente de nuevo para cargar los tickets de hoy.' };
  const [{ n: cargados }] = await q(`select count(*)::int as n from cargas where turno_id = $1`, [t.id]);
  if (cargados >= 1000) return { error: 'Este turno ya tiene 1000 tickets cargados. Avisá a la central.' };
  const cfg = await getConfig();
  let tipo: string | null = txt(f, 'tipo') || null;
  if (cfg.tipos_ticket.length === 1) tipo = cfg.tipos_ticket[0];
  else if (cfg.tipos_ticket.length > 1 && (!tipo || !cfg.tipos_ticket.includes(tipo))) return { error: `Elegí de qué es el ticket: ${cfg.tipos_ticket.join(' o ')}.` };
  else if (cfg.tipos_ticket.length === 0) tipo = null;
  const foto = f.get('foto');
  let archivo: string | null = null;
  if (foto instanceof File && foto.size > 0) {
    const buf = Buffer.from(await foto.arrayBuffer());
    if (buf.length > 3_000_000 || buf[0] !== 0xff || buf[1] !== 0xd8) return { error: 'No se pudo leer la foto. Sacala de nuevo.' };
    archivo = `${t.id}-${randomBytes(8).toString('hex')}.jpg`;
    await mkdir(/*turbopackIgnore: true*/ FOTOS_DIR, { recursive: true });
    await writeFile(join(/*turbopackIgnore: true*/ FOTOS_DIR, archivo), buf);
  } else if (cfg.foto_obligatoria) return { error: 'Sacale una foto al ticket para poder cargarlo.' };
  // Solo entra si el turno sigue abierto (pudo cerrarse desde otra pestaña mientras subía la foto).
  const puesta = await q(`insert into cargas (turno_id, monto, foto, tipo) select id, $2, $3, $4 from turnos where id = $1 and cierre_at is null returning id`, [t.id, monto, archivo, tipo]);
  if (!puesta.length) return { error: 'La caja ya se cerró: el ticket no se cargó.' };
  const [s] = await q(`select count(*)::int as n, sum(monto) as suma from cargas where turno_id = $1 and anulada_at is null`, [t.id]);
  listo();
  return { ok: `Ticket${tipo ? ` de ${tipo}` : ''} de ${formatMonto(monto)} cargado. Llevás ${s.n} ticket${s.n > 1 ? 's' : ''} por ${formatMonto(s.suma)}.` };
}

// La central borra las fotos de un día ya pasado para liberar espacio. Los tickets y sus montos no se tocan.
export async function borrarFotosDia(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await getSesion();
  if (!u || u.rol !== 'central') return SIN_PERMISO;
  const fecha = txt(f, 'fecha');
  if (!esFecha(fecha)) return { error: 'Fecha inválida.' };
  if (fecha >= hoyAR()) return { error: 'Las fotos de hoy todavía no se pueden borrar. Probá mañana.' };
  if (f.get('seguro') !== 'on') return { error: 'Tildá que ya descargaste la carpeta para poder borrar las fotos.' };
  const suc = num(f, 'sucursal_id') || null; // sin sucursal: todas las del día
  const filas = await q<{ id: number; foto: string }>(`select g.id, g.foto from cargas g join turnos t on t.id = g.turno_id where t.fecha = $1 and g.foto is not null and ($2::int is null or t.sucursal_id = $2)`, [fecha, suc]);
  if (!filas.length) return { error: 'No hay fotos guardadas para borrar.' };
  await q(`update cargas set foto = null, foto_borrada_at = now() where id = any($1::int[])`, [filas.map((x) => x.id)]);
  for (const x of filas) await unlink(join(/*turbopackIgnore: true*/ FOTOS_DIR, x.foto)).catch(() => {});
  revalidatePath('/central/boletas');
  return { ok: `Se borraron ${filas.length} foto${filas.length === 1 ? '' : 's'}. Los tickets y los montos siguen guardados.` };
}

export async function anularTicket(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await getSesion();
  if (!u) return SIN_PERMISO;
  const id = num(f, 'carga_id'), motivo = txt(f, 'motivo');
  if (!id) return { error: 'Ticket inválido.' };
  if (motivo.length < 5 || motivo.length > 300) return { error: 'Escribí por qué lo anulás (entre 5 y 300 caracteres).' };
  // El cajero solo anula tickets propios con el turno abierto; la central, cualquiera.
  const r = await pool.query(
    `update cargas g set anulada_at = now(), anulada_motivo = $2, anulada_por = $3 from turnos t
     where g.id = $1 and t.id = g.turno_id and g.anulada_at is null and ($4 or (t.usuario_id = $3 and t.cierre_at is null))`,
    [id, motivo, u.id, u.rol === 'central'],
  );
  if (r.rowCount === 0) return { error: 'No se pudo anular. Si el turno ya está cerrado, pedíselo a la central.' };
  listo();
  return null;
}

export async function guardarConfig(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  const monto = parseMonto(txt(f, 'monto_inicial'));
  if (monto === null) return { error: MONTO_INVALIDO };
  const vdesde = Number(txt(f, 'vacaciones_desde'));
  if (!Number.isInteger(vdesde) || vdesde < 2000 || vdesde > 2100) return { error: 'El año desde el que se acumulan las vacaciones no es válido.' };
  const topeRaw = txt(f, 'vacaciones_tope'), tope = topeRaw === '' ? null : Number(topeRaw);
  if (tope !== null && (!Number.isInteger(tope) || tope < 0 || tope > 400)) return { error: 'El tope de días que pasan al año siguiente tiene que ser un número entero, o quedar vacío para no poner tope.' };
  const tiposNuevos = leerTipos(txt(f, 'tipos_ticket'));
  await q(`insert into config (clave, valor) values ('vacaciones_desde', $1), ('vacaciones_tope', $2), ('tipos_ticket', $3) on conflict (clave) do update set valor = excluded.valor`, [String(vdesde), tope === null ? '' : String(tope), tiposNuevos.join(', ')]);
  // Pago por boleta de cada tipo. Los de tipos que se sacaron de la lista se conservan, para que el historial siga calculando lo que se pagó.
  const precios: Record<string, number> = { ...(await getConfig()).precios };
  for (let i = 0; i < 8; i++) {
    const tipo = txt(f, `precio_tipo_${i}`), crudo = txt(f, `precio_${i}`);
    if (!tipo) continue;
    if (crudo === '') { delete precios[tipo]; continue; }
    const p = parseMonto(crudo);
    if (p === null) return { error: `El pago por boleta de ${tipo} no es un monto válido.` };
    if (p > 0) precios[tipo] = p;
  }
  await q(`insert into config (clave, valor) values ('precios_ticket', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify(precios)]);
  await q(`insert into config (clave, valor) values ('monto_inicial', $1), ('foto_obligatoria', $2), ('presente_restringido', $3), ('pedir_cantidad', $4) on conflict (clave) do update set valor = excluded.valor`, [String(monto), f.get('foto_obligatoria') === 'on' ? '1' : '0', f.get('presente_restringido') === 'on' ? '1' : '0', f.get('pedir_cantidad') === 'on' ? '1' : '0']);
  listo();
  return { ok: 'Configuración guardada.' };
}

// Nombre y logo de la empresa: se ven en el encabezado y en el ícono de la app instalada.
export async function guardarMarca(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  const empresa = txt(f, 'empresa').slice(0, 40);
  const guardar = (clave: string, valor: string) => q(`insert into config (clave, valor) values ($1, $2) on conflict (clave) do update set valor = excluded.valor`, [clave, valor]);
  await guardar('empresa', empresa);
  const l512 = f.get('logo_512'), l192 = f.get('logo_192');
  if (f.get('quitar_logo') === 'on') {
    await q(`delete from config where clave in ('logo_192', 'logo_512', 'logo_version')`);
  } else if (l512 instanceof File && l192 instanceof File && l512.size > 0 && l192.size > 0) {
    const png = async (a: File) => {
      const b = Buffer.from(await a.arrayBuffer());
      return b.length <= 1_500_000 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? b.toString('base64') : null;
    };
    const a = await png(l512), b = await png(l192);
    if (!a || !b) return { error: 'No se pudo usar esa imagen como logo. Probá con otra.' };
    await guardar('logo_512', a);
    await guardar('logo_192', b);
    await guardar('logo_version', String(Date.now()));
  }
  revalidatePath('/', 'layout');
  return { ok: 'Empresa guardada.' };
}

// ---------- Central: correcciones ----------
// La central registra la salida de un turno que quedó abierto sin caja (el empleado marcó presente y no cerró).
export async function cerrarPresencia(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  const id = num(f, 'turno_id');
  if (!id) return { error: 'Turno inválido.' };
  const r = await pool.query(`update turnos set cierre_at = now() where id = $1 and cierre_at is null and caja_id is null`, [id]);
  if (!r.rowCount) return { error: 'Ese turno ya estaba cerrado o tiene una caja abierta.' };
  listo();
  return { ok: 'Salida registrada.' };
}

export async function corregirTurno(_: Resultado, f: FormData): Promise<Resultado> {
  const u = await sesion('central');
  if (!u) return SIN_PERMISO;
  const id = num(f, 'turno_id'), motivo = txt(f, 'motivo');
  if (!id) return { error: 'Turno inválido.' };
  if (motivo.length < 5) return { error: 'Escribí el motivo de la corrección (5 caracteres o más).' };
  const campos = ['monto_inicial', 'monto_conteo', 'monto_cierre'] as const;
  const nuevos: Record<string, number | null> = {};
  for (const c of campos) {
    const raw = txt(f, c);
    if (raw === '') { nuevos[c] = null; continue; }
    const m = parseMonto(raw);
    if (m === null) return { error: MONTO_INVALIDO };
    nuevos[c] = m;
  }
  // Cierre por tipo: los casilleros cierre_tipo_N corrigen lo contado de cada tipo; el total pasa a ser la suma.
  const tiposTurno = await cierrePorTipo(id, (await getConfig()).tipos_ticket);
  const cambiosTipo: { tipo: string; anterior: number | null; nuevo: number }[] = [];
  for (const [i, x] of tiposTurno.entries()) {
    const raw = txt(f, `cierre_tipo_${i}`);
    if (raw === '') continue;
    if (txt(f, `nombre_tipo_${i}`) !== x.tipo) return { error: CAMBIO_TIPOS };
    const m = parseMonto(raw);
    if (m === null) return { error: MONTO_INVALIDO };
    if (m !== x.contado) cambiosTipo.push({ tipo: x.tipo, anterior: x.contado, nuevo: m });
  }
  // Cantidad de boletas declarada por tipo.
  const declaradas = await boletasTurno(id);
  const cambiosBoletas: { tipo: string; anterior: number | null; nuevo: number }[] = [];
  for (const [i, x] of (tiposTurno.length ? tiposTurno : [{ tipo: 'Sin tipo' }]).entries()) {
    const raw = txt(f, `boletas_tipo_${i}`);
    if (raw === '') continue;
    if (txt(f, `nombre_boletas_${i}`) !== x.tipo) return { error: CAMBIO_TIPOS };
    if (!/^\d{1,6}$/.test(raw)) return { error: 'La cantidad de boletas tiene que ser un número entero.' };
    if (Number(raw) !== (declaradas[x.tipo] ?? null)) cambiosBoletas.push({ tipo: x.tipo, anterior: declaradas[x.tipo] ?? null, nuevo: Number(raw) });
  }
  if (cambiosTipo.length) {
    const faltan = tiposTurno.filter((x) => x.contado === null && !cambiosTipo.some((c) => c.tipo === x.tipo));
    if (faltan.length) return { error: `Para cerrar por tipo, cargá lo contado de cada uno (0 si no hubo). Falta: ${faltan.map((x) => x.tipo).join(', ')}.` };
    nuevos.monto_cierre = Math.round(tiposTurno.reduce((n, x) => n + (cambiosTipo.find((c) => c.tipo === x.tipo)?.nuevo ?? x.contado ?? 0), 0) * 100) / 100;
  } else if (nuevos.monto_cierre !== null && tiposTurno.some((x) => x.contado !== null))
    return { error: 'Este turno se cerró por tipo de ticket: corregí lo contado de cada tipo, no el total.' };
  const cli = await pool.connect();
  try {
    await cli.query('begin');
    const t = (await cli.query(`select * from turnos where id = $1 for update`, [id])).rows[0];
    if (!t) { await cli.query('rollback'); return { error: 'Ese turno no existe.' }; }
    if (!t.caja_id) { await cli.query('rollback'); return { error: 'Este turno no tiene caja abierta; no hay montos para corregir.' }; }
    const fin: Record<string, number | null> = {};
    let cambios = 0;
    for (const c of campos) fin[c] = nuevos[c] ?? t[c];
    if (fin.monto_cierre !== null && fin.monto_conteo !== null && fin.monto_cierre < fin.monto_conteo) {
      await cli.query('rollback');
      return { error: 'El total del turno no puede ser menor que el conteo del mediodía.' };
    }
    for (const c of campos) {
      if (nuevos[c] === null || nuevos[c] === t[c]) continue;
      cambios++;
      await cli.query(`insert into correcciones (turno_id, usuario_id, campo, anterior, nuevo, motivo) values ($1,$2,$3,$4,$5,$6)`, [id, u.id, c, t[c], nuevos[c], motivo]);
      const hora = c === 'monto_conteo' ? ', conteo_at = coalesce(conteo_at, now())' : c === 'monto_cierre' ? ', cierre_at = coalesce(cierre_at, now())' : '';
      await cli.query(`update turnos set ${c} = $2${hora} where id = $1`, [id, nuevos[c]]);
    }
    for (const c of cambiosTipo) {
      cambios++;
      await cli.query(`insert into correcciones (turno_id, usuario_id, campo, anterior, nuevo, motivo) values ($1,$2,$3,$4,$5,$6)`, [id, u.id, `cierre:${c.tipo}`, c.anterior, c.nuevo, motivo]);
      await cli.query(`insert into cierres_tipo (turno_id, tipo, monto) values ($1, $2, $3) on conflict (turno_id, tipo) do update set monto = excluded.monto`, [id, c.tipo, c.nuevo]);
    }
    for (const c of cambiosBoletas) {
      cambios++;
      await cli.query(`insert into correcciones (turno_id, usuario_id, campo, anterior, nuevo, motivo) values ($1,$2,$3,$4,$5,$6)`, [id, u.id, `boletas:${c.tipo}`, c.anterior, c.nuevo, motivo]);
      await cli.query(`insert into boletas_turno (turno_id, tipo, cantidad) values ($1, $2, $3) on conflict (turno_id, tipo) do update set cantidad = excluded.cantidad`, [id, c.tipo, c.nuevo]);
    }
    await cli.query('commit');
    if (!cambios) return { error: 'No cambiaste ningún monto. Escribí el valor nuevo solo en lo que quieras corregir.' };
  } catch (e) {
    await cli.query('rollback');
    throw e;
  } finally {
    cli.release();
  }
  listo();
  return { ok: 'Corrección guardada.' };
}

// ---------- Central: administración ----------
async function ajustarCajas(sucursalId: number, n: number) {
  await q(`insert into cajas (sucursal_id, numero) select $1, g from generate_series(1, $2::int) g on conflict (sucursal_id, numero) do update set activa = true`, [sucursalId, n]);
  await q(`update cajas set activa = false where sucursal_id = $1 and numero > $2`, [sucursalId, n]);
}

export async function guardarSucursal(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  const id = num(f, 'id'), nombre = txt(f, 'nombre'), direccion = txt(f, 'direccion'), localidad = txt(f, 'localidad');
  const n = Number(f.get('cajas'));
  if (!nombre || !direccion || !localidad) return { error: 'Completá nombre, dirección y localidad.' };
  if (!Number.isInteger(n) || n < 1 || n > 50) return { error: 'La cantidad de cajas tiene que ser un número entre 1 y 50.' };
  if (id) {
    const activa = f.get('activa') === 'on';
    const [{ k }] = await q<{ k: number }>(`select count(*)::int as k from turnos t join cajas c on c.id = t.caja_id where t.sucursal_id = $1 and t.cierre_at is null and (not $2 or c.numero > $3)`, [id, activa, n]);
    if (k > 0) return { error: 'Hay cajas abiertas que quedarían dadas de baja. Esperá a que cierren el turno.' };
    await q(`update sucursales set nombre=$2, direccion=$3, localidad=$4, activa=$5 where id=$1`, [id, nombre, direccion, localidad, activa]);
    await ajustarCajas(id, n);
    listo();
    return { ok: 'Sucursal guardada.' };
  }
  const [s] = await q<{ id: number }>(`insert into sucursales (nombre, direccion, localidad) values ($1,$2,$3) returning id`, [nombre, direccion, localidad]);
  await ajustarCajas(s.id, n);
  listo();
  return { ok: `${nombre} creada con ${n} cajas.` };
}

export async function guardarUsuario(_: Resultado, f: FormData): Promise<Resultado> {
  const yo = await sesion('central');
  if (!yo) return SIN_PERMISO;
  const id = num(f, 'id'), nombre = txt(f, 'nombre'), usuario = txt(f, 'usuario').toLowerCase(), pass = String(f.get('password') ?? '');
  const rol = txt(f, 'rol'), caja = rol === 'cajero' ? num(f, 'caja_id') : null;
  const telRaw = txt(f, 'telefono'), telefono = telRaw ? normalizarTelefono(telRaw) : null;
  if (telRaw && !telefono) return { error: 'No se entiende el celular. Escribilo con código de área, sin 0 y sin 15. Por ejemplo: 11 5555-1234.' };
  let suc = num(f, 'sucursal_id');
  if (caja) {
    const [c] = await q(`select sucursal_id from cajas where id = $1 and activa`, [caja]);
    if (!c) return { error: 'Esa caja no existe o está dada de baja.' };
    suc = c.sucursal_id; // la caja asignada define la sucursal
  }
  const ingreso = txt(f, 'fecha_ingreso') || null, vacRaw = txt(f, 'vacaciones_dias');
  if (ingreso && !esFecha(ingreso)) return { error: 'La fecha de ingreso no es válida.' };
  const vac = vacRaw === '' ? null : Number(vacRaw);
  if (vac !== null && (!Number.isInteger(vac) || vac < 0 || vac > 60)) return { error: 'Los días de vacaciones por año van de 0 a 60.' };
  const iniRaw = txt(f, 'vacaciones_inicial'), inicial = iniRaw === '' ? 0 : Number(iniRaw);
  if (!Number.isInteger(inicial) || inicial < -200 || inicial > 400) return { error: 'El saldo de vacaciones de años anteriores tiene que ser un número entero de días.' };
  const topeRaw = txt(f, 'vacaciones_tope'), topeEmp = topeRaw === '' ? null : Number(topeRaw), sinTope = f.get('vacaciones_sin_tope') === 'on';
  if (topeEmp !== null && (!Number.isInteger(topeEmp) || topeEmp < 0 || topeEmp > 400)) return { error: 'El tope propio de vacaciones tiene que ser un número entero de días, o quedar vacío.' };
  const marcados = [1, 2, 3, 4, 5, 6, 7].filter((d) => f.get(`dia${d}`) === 'on');
  if (rol === 'cajero' && marcados.length === 0) return { error: 'Marcá al menos un día de trabajo.' };
  const dias = rol === 'cajero' && marcados.length < 7 ? marcados : null;
  if (!nombre) return { error: 'Completá el nombre.' };
  if (rol !== 'cajero' && rol !== 'central') return { error: 'Elegí el rol.' };
  if (rol === 'cajero' && !suc) return { error: 'Elegí la caja asignada o la sucursal habitual del cajero.' };
  if (pass && pass.length < 8) return { error: 'La contraseña tiene que tener 8 caracteres o más.' };
  try {
    if (id) {
      const activo = f.get('activo') === 'on';
      if (id === yo.id && (!activo || rol !== 'central')) return { error: 'No podés darte de baja ni sacarte el rol de central a vos mismo.' };
      await q(`update usuarios set nombre=$2, rol=$3, sucursal_id=$4, activo=$5, caja_id=$6, telefono=$7, dias=$8, fecha_ingreso=$9, vacaciones_dias=$10, vacaciones_inicial=$11, vacaciones_tope=$12, vacaciones_sin_tope=$13 where id=$1`, [id, nombre, rol, rol === 'cajero' ? suc : null, activo, caja, telefono, dias, ingreso, vac, inicial, topeEmp, sinTope]);
      if (pass) await q(`update usuarios set password_hash=$2 where id=$1`, [id, await bcrypt.hash(pass, 10)]);
      if (pass) await q(`delete from invitaciones where usuario_id = $1`, [id]); // un enlace de acceso anterior ya no debe servir
      if (!activo || pass) await q(`delete from sesiones where usuario_id = $1`, [id]);
      if (pass && id === yo.id) await crearSesion(id); // al cambiar la propia contraseña se cierran las demás sesiones y sigue esta
      listo();
      return { ok: 'Usuario guardado.' };
    }
    if (!/^[a-z0-9._@+-]{3,60}$/.test(usuario)) return { error: 'El usuario lleva 3 letras o más, sin espacios (puede ser un correo).' };
    if (!pass && !telefono) return { error: 'Escribí una contraseña, o cargá el celular para mandarle el acceso por WhatsApp.' };
    await q(`insert into usuarios (nombre, usuario, password_hash, rol, sucursal_id, caja_id, telefono, dias, fecha_ingreso, vacaciones_dias, vacaciones_inicial, vacaciones_tope, vacaciones_sin_tope) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [nombre, usuario, await bcrypt.hash(pass || randomBytes(24).toString('hex'), 10), rol, rol === 'cajero' ? suc : null, caja, telefono, dias, ingreso, vac, inicial, topeEmp, sinTope]);
  } catch (e: any) {
    if (e.code === '23505') return { error: 'Ese nombre de usuario ya existe. Elegí otro.' };
    throw e;
  }
  listo();
  return { ok: `Usuario ${usuario} creado.` };
}

// ---------- Acceso por WhatsApp ----------
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
export type ResultadoAcceso = { error?: string; wa?: string; enlace?: string } | null;

// Genera un enlace de un solo uso (48 horas) para que el usuario elija su contraseña,
// y arma el mensaje de WhatsApp listo para enviar a su celular.
export async function generarAcceso(_: ResultadoAcceso, f: FormData): Promise<ResultadoAcceso> {
  if (!(await sesion('central'))) return { error: 'Tu sesión venció o no tenés permiso. Volvé a ingresar.' };
  const id = num(f, 'usuario_id');
  const [u] = await q(`select u.id, u.nombre, u.usuario, u.telefono, u.activo, s.nombre as sucursal, c.numero as caja from usuarios u
    left join sucursales s on s.id = u.sucursal_id left join cajas c on c.id = u.caja_id where u.id = $1`, [id]);
  if (!u || !u.activo) return { error: 'Ese usuario no existe o está dado de baja.' };
  if (!u.telefono) return { error: 'Cargale el celular a este usuario y guardá antes de mandar el acceso.' };
  const token = randomBytes(24).toString('hex');
  await q(`delete from invitaciones where usuario_id = $1`, [u.id]);
  await q(`insert into invitaciones (token_hash, usuario_id, expira_at) values ($1, $2, now() + interval '48 hours')`, [hashToken(token), u.id]);
  const h = await headers();
  const base = process.env.URL_PUBLICA || `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
  const enlace = `${base}/acceso/${token}`;
  const donde = u.sucursal ? ` (${u.sucursal}${u.caja ? `, caja ${u.caja}` : ''})` : '';
  const mensaje = `Hola ${u.nombre}. Ya tenés tu acceso a Control de cajas${donde}.\n\nEntrá a este enlace para elegir tu contraseña:\n${enlace}\n\nTu usuario es: ${u.usuario}\nEl enlace vence en 48 horas y sirve una sola vez.`;
  return { wa: `https://wa.me/${u.telefono}?text=${encodeURIComponent(mensaje)}`, enlace };
}

// ---------- Informe mensual para el contador ----------
export async function guardarContador(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  const nombre = txt(f, 'nombre').slice(0, 60), telRaw = txt(f, 'telefono'), email = txt(f, 'email').toLowerCase();
  const telefono = telRaw ? normalizarTelefono(telRaw) : '';
  if (telefono === null) return { error: 'No se entiende ese celular. Escribilo con código de área, por ejemplo 11 5555-1234.' };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Ese correo no parece válido.' };
  await q(`insert into config (clave, valor) values ('contador_nombre', $1), ('contador_telefono', $2), ('contador_email', $3) on conflict (clave) do update set valor = excluded.valor`, [nombre, telefono, email]);
  listo();
  return { ok: 'Contador guardado.' };
}

export type ResultadoInforme = { error?: string; wa?: string; gmail?: string; correo?: string; enlace?: string } | null;

// Genera un enlace de descarga del informe (30 días) y arma el mensaje para el contador por WhatsApp y por correo.
export async function enviarInforme(_: ResultadoInforme, f: FormData): Promise<ResultadoInforme> {
  const yo = await sesion('central');
  if (!yo) return { error: 'Tu sesión venció o no tenés permiso. Volvé a ingresar.' };
  const mes = txt(f, 'mes');
  if (!esMes(mes)) return { error: 'Elegí un mes válido.' };
  const c = Object.fromEntries((await q(`select clave, valor from config where clave like 'contador\\_%'`)).map((x) => [x.clave, x.valor]));
  if (!c.contador_telefono && !c.contador_email) return { error: 'Cargá el celular o el correo del contador.' };
  const token = randomBytes(24).toString('hex');
  await q(`delete from informe_enlaces where expira_at < now()`);
  await q(`insert into informe_enlaces (token_hash, mes, creado_por, expira_at) values ($1, $2, $3, now() + interval '30 days')`, [hashToken(token), mes, yo.id]);
  const h = await headers();
  const base = process.env.URL_PUBLICA || `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
  const enlace = `${base}/informe/${token}`;
  const empresa = (await getMarca()).empresa || NOMBRE_APP;
  const asunto = `Informe mensual de ${nombreMes(mes)} · ${empresa}`;
  const mensaje = `Hola${c.contador_nombre ? ` ${c.contador_nombre}` : ''}. Te paso el informe mensual de ${nombreMes(mes)} de ${empresa}: recaudación por sucursal y por día, personal (días trabajados, ausencias, licencias y vacaciones), diferencias de caja y correcciones.\n\nSe descarga en Excel desde este enlace, que vale 30 días:\n${enlace}`;
  const e = encodeURIComponent;
  return {
    enlace,
    wa: c.contador_telefono ? `https://wa.me/${c.contador_telefono}?text=${e(mensaje)}` : undefined,
    gmail: c.contador_email ? `https://mail.google.com/mail/?view=cm&fs=1&to=${e(c.contador_email)}&su=${e(asunto)}&body=${e(mensaje)}` : undefined,
    correo: c.contador_email ? `mailto:${c.contador_email}?subject=${e(asunto)}&body=${e(mensaje)}` : undefined,
  };
}

export async function activarAcceso(_: Resultado, f: FormData): Promise<Resultado> {
  const token = txt(f, 'token'), pass = String(f.get('password') ?? ''), otra = String(f.get('password2') ?? '');
  if (pass.length < 8) return { error: 'La contraseña tiene que tener 8 caracteres o más.' };
  if (pass !== otra) return { error: 'Las dos contraseñas no coinciden.' };
  const [inv] = await q(`update invitaciones i set usada_at = now() from usuarios u
    where i.token_hash = $1 and i.usada_at is null and i.expira_at > now() and u.id = i.usuario_id and u.activo returning u.id`, [hashToken(token)]);
  if (!inv) return { error: 'El enlace venció o ya se usó. Pedile uno nuevo a la central.' };
  await q(`update usuarios set password_hash = $2 where id = $1`, [inv.id, await bcrypt.hash(pass, 10)]);
  await q(`delete from sesiones where usuario_id = $1`, [inv.id]);
  await crearSesion(inv.id);
  redirect('/');
}

// ---------- Equipos habilitados ----------
async function urlBase() {
  const h = await headers();
  return process.env.URL_PUBLICA || `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
}

// La central crea un equipo para una sucursal y obtiene un enlace de un solo uso (1 hora)
// para abrir en esa computadora.
export async function crearEquipo(_: ResultadoAcceso, f: FormData): Promise<ResultadoAcceso> {
  if (!(await sesion('central'))) return { error: 'Tu sesión venció o no tenés permiso. Volvé a ingresar.' };
  const suc = num(f, 'sucursal_id'), nombre = txt(f, 'nombre');
  if (nombre.length < 2) return { error: 'Ponele un nombre al equipo, por ejemplo "PC caja 1".' };
  const [s] = await q(`select nombre from sucursales where id = $1 and activa`, [suc]);
  if (!s) return { error: 'Sucursal inválida.' };
  const token = randomBytes(24).toString('hex');
  await q(`insert into equipos (sucursal_id, nombre, enlace_hash, enlace_expira_at) values ($1, $2, $3, now() + interval '1 hour')`, [suc, nombre, hashEquipo(token)]);
  const enlace = `${await urlBase()}/habilitar/${token}`;
  const mensaje = `Abrí este enlace en "${nombre}" de ${s.nombre} y tocá "Habilitar este equipo". Vence en 1 hora y sirve una sola vez:\n${enlace}`;
  listo();
  return { enlace, wa: `https://wa.me/?text=${encodeURIComponent(mensaje)}` };
}

export async function habilitarEquipo(_: Resultado, f: FormData): Promise<Resultado> {
  const token = randomBytes(32).toString('hex');
  const [e] = await q(
    `update equipos set token_hash = $2, habilitado_at = now(), enlace_hash = null, enlace_expira_at = null
     where enlace_hash = $1 and enlace_expira_at > now() and revocado_at is null returning id`,
    [hashEquipo(txt(f, 'token')), hashEquipo(token)]);
  if (!e) return { error: 'El enlace venció o ya se usó. Pedile uno nuevo a la central.' };
  (await cookies()).set(COOKIE_EQUIPO, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: 2 * 365 * 24 * 3600,
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_INSEGURA !== '1',
  });
  redirect('/habilitar/listo');
}

export async function revocarEquipo(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  await q(`update equipos set revocado_at = now(), enlace_hash = null where id = $1 and revocado_at is null`, [num(f, 'equipo_id')]);
  listo();
  return null;
}

// ---------- Vacaciones y licencias ----------
export async function guardarLicencia(_: Resultado, f: FormData): Promise<Resultado> {
  const yo = await sesion('central');
  if (!yo) return SIN_PERMISO;
  const usuario = num(f, 'usuario_id'), tipo = txt(f, 'tipo'), desde = txt(f, 'desde'), hasta = txt(f, 'hasta') || desde, nota = txt(f, 'nota');
  if (!usuario) return { error: 'Elegí el empleado.' };
  if (!TIPOS_LICENCIA.includes(tipo)) return { error: 'Elegí el tipo de licencia.' };
  if (!esFecha(desde) || !esFecha(hasta)) return { error: 'Completá las fechas.' };
  if (hasta < desde) return { error: 'La fecha "hasta" no puede ser anterior a "desde".' };
  if ((Date.parse(hasta) - Date.parse(desde)) / 86400000 > 366) return { error: 'El período no puede superar un año.' };
  const [u] = await q(`select nombre from usuarios where id = $1 and rol = 'cajero'`, [usuario]);
  if (!u) return { error: 'Ese empleado no existe.' };
  const [pisa] = await q(`select tipo, desde::text, hasta::text from licencias where usuario_id = $1 and desde <= $3 and hasta >= $2`, [usuario, desde, hasta]);
  const anioRaw = txt(f, 'anio');
  let anio: number | null = null;
  if (tipo === 'Vacaciones') {
    anio = anioRaw === '' ? anioVacaciones(desde) : Number(anioRaw);
    if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) return { error: 'El año al que corresponden las vacaciones no es válido.' };
  }
  if (pisa) return { error: `${u.nombre} ya tiene cargado "${pisa.tipo}" en esas fechas. Quitá ese período antes de cargar otro.` };
  await q(`insert into licencias (usuario_id, tipo, desde, hasta, nota, creado_por, anio) values ($1,$2,$3,$4,$5,$6,$7)`, [usuario, tipo, desde, hasta, nota || null, yo.id, anio]);
  listo();
  return { ok: `${tipo} de ${u.nombre} cargada.` };
}

export async function quitarLicencia(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  await q(`delete from licencias where id = $1`, [num(f, 'licencia_id')]);
  listo();
  return null;
}

// ---------- Feriados ----------
export async function guardarFeriado(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  const fecha = txt(f, 'fecha'), nombre = txt(f, 'nombre'), suc = num(f, 'sucursal_id');
  if (!esFecha(fecha)) return { error: 'Elegí la fecha del feriado.' };
  if (nombre.length < 3) return { error: 'Escribí el nombre del feriado.' };
  if (suc && !(await q(`select 1 from sucursales where id = $1`, [suc])).length) return { error: 'Sucursal inválida.' };
  await q(`insert into feriados (fecha, nombre, sucursal_id) values ($1, $2, $3) on conflict (fecha, coalesce(sucursal_id, 0)) do update set nombre = excluded.nombre`, [fecha, nombre, suc]);
  listo();
  return { ok: `Feriado del ${fecha.split('-').reverse().join('/')} cargado.` };
}

export async function quitarFeriado(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  await q(`delete from feriados where id = $1`, [num(f, 'feriado_id')]);
  listo();
  return null;
}

// Copia de seguridad a pedido (además de la automática). Si hay Drive conectado, también la manda.
export async function copiaAhora(_: Resultado, __: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  try {
    await hacerCopia();
  } catch (e) {
    console.error(e);
    return { error: 'No se pudo hacer la copia. Probá de nuevo en un rato.' };
  }
  const conDrive = !!(await estadoDrive()).url;
  const falla = await enviarPendienteADrive();
  void enviarFotosADrive(); // las fotos pendientes salen en segundo plano
  revalidatePath('/central/admin');
  if (falla) return { error: `La copia se hizo, pero no se pudo mandar a Drive. ${falla}` };
  return { ok: conDrive ? 'Copia hecha y enviada a Drive.' : 'Copia hecha.' };
}

// Conecta (o desconecta, con la dirección vacía) el envío automático de las copias a Google Drive.
export async function guardarDrive(_: Resultado, f: FormData): Promise<Resultado> {
  if (!(await sesion('central'))) return SIN_PERMISO;
  const url = txt(f, 'url');
  if (!url) {
    await q(`delete from config where clave in ('drive_url', 'drive_enviada', 'drive_enviada_at', 'drive_error', 'drive_version', 'drive_fotos_error')`);
    revalidatePath('/central/admin');
    return { ok: 'Envío a Drive desconectado.' };
  }
  if (!urlDriveValida(url)) return { error: 'Esa no es la dirección de la aplicación web. Empieza con https://script.google.com/macros/s/ y termina en /exec.' };
  const { clave } = await estadoDrive();
  let version: number;
  try {
    version = await probarDrive(url, clave);
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'No se pudo conectar con Google.' };
  }
  await q(`insert into config (clave, valor) values ('drive_url', $1), ('drive_version', $2), ('drive_enviada', ''), ('drive_error', ''), ('drive_fotos_error', '') on conflict (clave) do update set valor = excluded.valor`, [url, String(version)]);
  const falla = await enviarPendienteADrive();
  void enviarFotosADrive();
  revalidatePath('/central/admin');
  if (!falla && version < VERSION_DRIVE) return { ok: 'Drive conectado para las copias. Para mandar también las fotos, actualizá el código en Google (está explicado abajo).' };
  if (falla) return { error: `Conectado, pero la primera copia no se pudo mandar. ${falla}` };
  return { ok: 'Drive conectado. La última copia ya está en la carpeta «Copias Control de cajas» y las fotos de los tickets se están enviando.' };
}
