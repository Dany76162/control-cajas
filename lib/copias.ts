// Copias de seguridad automáticas de la base de datos. Se guardan comprimidas en el volumen del servicio web
// (separado del de la base), una por día, y se conservan las últimas 30. Formato: una línea JSON de cabecera
// y después una línea por tanda de filas, para no cargar tablas enteras en memoria.
import { createReadStream, createWriteStream, existsSync } from 'fs';
import { mkdir, readdir, readFile, rename, rm, stat } from 'fs/promises';
import { join } from 'path';
import { createInterface } from 'readline';
import { once } from 'events';
import { createGunzip, createGzip } from 'zlib';
import type { PoolClient } from 'pg';
import { pipeline } from 'stream/promises';
import { pool, q, TZ } from './db';
import { FOTOS_DIR } from './fotos';

const volumen = process.env.RAILWAY_VOLUME_MOUNT_PATH;
export const COPIAS_DIR = process.env.COPIAS_DIR || (volumen ? join(volumen, 'copias') : join(process.cwd(), 'datos', 'copias'));
export const COPIAS_A_CONSERVAR = 30;
// En producción sin volumen ni carpeta propia, copias y fotos quedan en el disco del contenedor y se pierden al actualizar.
export const SIN_VOLUMEN = process.env.NODE_ENV === 'production' && !volumen && !process.env.COPIAS_DIR;
const HORAS_ENTRE_COPIAS = 6;
const TANDA = 2000;
// Accesos temporales: no se copian (quien restaura vuelve a entrar con su contraseña).
const EXCLUIDAS = ['sesiones', 'invitaciones', 'informe_enlaces', 'transferencias_intentos'];
// Orden de carga al restaurar, por las referencias entre tablas. Las que no estén acá van al final.
const ORDEN = ['sucursales', 'cajas', 'usuarios', 'turnos', 'correcciones', 'cargas', 'cierres_tipo', 'boletas_turno', 'config', 'equipos', 'licencias', 'feriados', 'transferencias', 'transferencias_historial'];
const ARCHIVO = /^copia_(\d{4}-\d{2}-\d{2})\.jsonl\.gz$/;

export type Copia = { archivo: string; fecha: string; bytes: number; hecha: Date };

const hoyAR = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const id = (s: string) => `"${s.replace(/"/g, '""')}"`;
export const esArchivoCopia = (s: string | null): s is string => !!s && ARCHIVO.test(s);

export async function listarCopias(): Promise<Copia[]> {
  let nombres: string[] = [];
  try { nombres = await readdir(COPIAS_DIR); } catch { return []; }
  const copias: Copia[] = [];
  for (const archivo of nombres) {
    const m = ARCHIVO.exec(archivo);
    if (!m) continue;
    const s = await stat(join(COPIAS_DIR, archivo));
    copias.push({ archivo, fecha: m[1], bytes: s.size, hecha: s.mtime });
  }
  return copias.sort((a, b) => b.fecha.localeCompare(a.fecha));
}

async function tablas(cli: PoolClient): Promise<string[]> {
  const r = await cli.query(`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`);
  const todas: string[] = r.rows.map((x) => x.t).filter((t: string) => !EXCLUIDAS.includes(t));
  return [...ORDEN.filter((t) => todas.includes(t)), ...todas.filter((t) => !ORDEN.includes(t)).sort()];
}

async function volcar(destino: string) {
  // Nombre temporal propio de cada intento: dos copias a la vez no se pisan.
  const tmp = `${destino}.${process.pid}.${Date.now()}.tmp`;
  const gz = createGzip();
  // Si el disco se llena o el archivo falla, la copia se corta con error en vez de quedar esperando para siempre.
  const fin = pipeline(gz, createWriteStream(tmp));
  fin.catch(() => {});
  const escribir = async (o: unknown) => { if (!gz.write(JSON.stringify(o) + '\n')) await Promise.race([once(gz, 'drain'), fin.then(() => { throw new Error('La copia se cortó antes de terminar.'); })]); };
  const cli = await pool.connect();
  try {
    await cli.query('begin transaction isolation level repeatable read read only');
    const ts = await tablas(cli);
    await escribir({ copia: 1, creada: new Date().toISOString(), tablas: ts });
    for (const t of ts) {
      const conId = (await cli.query(`select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = 'id'`, [t])).rowCount;
      if (!conId) {
        const r = await cli.query(`select to_jsonb(x) as f from ${id(t)} x`);
        for (let i = 0; i < r.rows.length; i += TANDA) await escribir({ t, f: r.rows.slice(i, i + TANDA).map((x) => x.f) });
        continue;
      }
      for (let desde = 0; ;) {
        const r = await cli.query(`select x.id, to_jsonb(x) as f from ${id(t)} x where x.id > $1 order by x.id limit ${t === 'transferencias' ? 1 : TANDA}`, [desde]);
        if (!r.rows.length) break;
        await escribir({ t, f: r.rows.map((x) => x.f) });
        desde = r.rows[r.rows.length - 1].id;
      }
    }
    await cli.query('commit');
    gz.end();
    await fin;
    await rename(tmp, destino);
  } catch (e) {
    await cli.query('rollback').catch(() => {});
    gz.destroy();
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  } finally {
    cli.release();
  }
}

// Una copia por vez en todo el servidor (la automática y la manual pueden coincidir).
const cola = globalThis as unknown as { __copiaEnCurso?: Promise<unknown>; __enviandoFotos?: boolean };
function deAUna<T>(f: () => Promise<T>): Promise<T> {
  const r = (cola.__copiaEnCurso ?? Promise.resolve()).catch(() => {}).then(f);
  cola.__copiaEnCurso = r;
  return r;
}

// Hace (o reemplaza) la copia de hoy y borra las que pasan de las últimas 30.
export async function hacerCopia(): Promise<Copia> {
  await mkdir(COPIAS_DIR, { recursive: true });
  const archivo = `copia_${hoyAR()}.jsonl.gz`;
  await deAUna(() => volcar(join(COPIAS_DIR, archivo)));
  const copias = await listarCopias();
  for (const vieja of copias.slice(COPIAS_A_CONSERVAR)) await rm(join(COPIAS_DIR, vieja.archivo), { force: true });
  return copias.find((c) => c.archivo === archivo)!;
}

// Copia del estado actual con otro nombre, antes de pisarlo con una restauración.
export async function copiaDeResguardo(): Promise<string> {
  await mkdir(COPIAS_DIR, { recursive: true });
  const archivo = `antes_de_restaurar_${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl.gz`;
  await deAUna(() => volcar(join(COPIAS_DIR, archivo)));
  // De los resguardos anteriores quedan los 3 más nuevos.
  const viejos = (await readdir(COPIAS_DIR)).filter((n) => /^antes_de_restaurar_.*\.jsonl\.gz$/.test(n)).sort().reverse().slice(3);
  for (const v of viejos) await rm(join(COPIAS_DIR, v), { force: true });
  return archivo;
}

export async function copiaSiHaceFalta(): Promise<void> {
  const [ultima] = await listarCopias();
  if (!(ultima && ultima.fecha === hoyAR() && Date.now() - ultima.hecha.getTime() < HORAS_ENTRE_COPIAS * 3600_000)) {
    const c = await hacerCopia();
    console.log(`Copia de seguridad hecha: ${c.archivo} (${Math.ceil(c.bytes / 1024)} KB).`);
  }
  await enviarPendienteADrive();
  await enviarFotosADrive();
}

// ---------- Envío a Google Drive ----------
// El destino es una aplicación web de Google Apps Script que el dueño del Drive publica una sola vez
// (el código está en Administración). Recibe la copia y la guarda en una carpeta de su Drive.
export const CARPETA_DRIVE = 'Copias Control de cajas';
export const VERSION_DRIVE = 2; // versión del código de Google: la 2 también recibe las fotos
export type EstadoDrive = { url: string; clave: string; enviada: string; enviadaAt: string; error: string; version: number; fotosError: string };

export async function estadoDrive(): Promise<EstadoDrive> {
  const r = Object.fromEntries((await q(`select clave, valor from config where clave like 'drive\\_%'`)).map((x) => [x.clave, x.valor]));
  return { url: r.drive_url ?? '', clave: r.drive_clave ?? '', enviada: r.drive_enviada ?? '', enviadaAt: r.drive_enviada_at ?? '', error: r.drive_error ?? '', version: Number(r.drive_version ?? 0), fotosError: r.drive_fotos_error ?? '' };
}
const anotar = (pares: Record<string, string>) => q(
  `insert into config (clave, valor) select * from jsonb_each_text($1::jsonb) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify(pares)]);

export function urlDriveValida(url: string): boolean {
  if (/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return true;
  return process.env.COOKIE_INSEGURA === '1' && /^http:\/\/localhost:\d+\//.test(url); // solo para las pruebas
}

async function llamarDrive(url: string, cuerpo: object): Promise<number> {
  let texto: string;
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(cuerpo), redirect: 'follow', signal: AbortSignal.timeout(120_000) });
    texto = await r.text();
    if (!r.ok) throw new Error(`Google respondió ${r.status}.`);
  } catch (e) {
    throw new Error(e instanceof Error && e.message.startsWith('Google') ? e.message : 'No se pudo conectar con Google.');
  }
  let o: { ok?: boolean; error?: string; v?: number };
  try { o = JSON.parse(texto); } catch { throw new Error('La dirección no responde como la aplicación de copias. Revisá que esté publicada con acceso para «Cualquier persona».'); }
  if (!o.ok) throw new Error(o.error === 'clave' ? 'La clave no coincide: volvé a copiar el código en Google y publicá una versión nueva.' : `Google no pudo guardar la copia: ${o.error ?? 'error desconocido'}`);
  return o.v ?? 1;
}

// Comprueba la conexión y devuelve la versión del código que está publicado en Google.
export const probarDrive = (url: string, clave: string) => llamarDrive(url, { clave });

// Manda a Drive la última copia si todavía no se mandó tal como está. Devuelve un mensaje de error, o null.
export async function enviarPendienteADrive(): Promise<string | null> {
  const d = await estadoDrive();
  if (!d.url) return null;
  const [ultima] = await listarCopias();
  if (!ultima) return null;
  const huella = `${ultima.archivo}:${ultima.hecha.getTime()}`;
  if (d.enviada === huella && !d.error) return null;
  try {
    // Evita cargar copias enormes en memoria y deja un aviso visible en Administración.
    if(ultima.bytes>30*1024*1024)throw new Error('La copia supera 30 MB. Descargala desde Administración y guardala externamente; el envío automático a Drive requiere un respaldo de mayor capacidad.');
    const datos = (await readFile(join(COPIAS_DIR, ultima.archivo))).toString('base64');
    const v = await llamarDrive(d.url, { clave: d.clave, nombre: ultima.archivo, datos });
    await anotar({ drive_version: String(v), drive_enviada: huella, drive_enviada_at: new Date().toISOString(), drive_error: '' });
    console.log(`Copia ${ultima.archivo} enviada a Drive.`);
    return null;
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await anotar({ drive_error: error });
    console.error(`No se pudo enviar la copia a Drive: ${error}`);
    return error;
  }
}

// ---------- Fotos de los tickets a Drive ----------
// Las fotos que todavía no se mandaron viajan agrupadas en archivos comprimidos, por día, a la carpeta
// «Fotos/AAAA-MM-DD» del Drive. Adentro van ordenadas por sucursal y caja, con hora, monto y número de ticket.
const FOTOS_POR_TANDA = 150, BYTES_POR_TANDA = 12_000_000, TANDAS_POR_VEZ = 20;
const limpio = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-').trim();
const horaAR = (d: Date) => new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d).replace(/:/g, '.');

export async function fotosPendientes(): Promise<number> {
  return (await q<{ n: number }>(`select count(*)::int as n from cargas where foto is not null and foto_drive_at is null`))[0].n;
}

// Manda las fotos pendientes. Devuelve cuántas mandó; si algo falla deja el aviso y sigue en la próxima hora.
export async function enviarFotosADrive(): Promise<number> {
  const d = await estadoDrive();
  if (!d.url || d.version < VERSION_DRIVE || cola.__enviandoFotos) return 0;
  cola.__enviandoFotos = true;
  let enviadas = 0;
  try {
    // Si la carpeta de fotos no está (volumen sin montar), no se marca nada como enviado.
    if (!existsSync(FOTOS_DIR) && (await fotosPendientes()) > 0) throw new Error('No se encuentra la carpeta de las fotos en el servidor. No se envió ninguna.');
    const { ZipArchive } = await import('archiver');
    for (let tanda = 0; tanda < TANDAS_POR_VEZ; tanda++) {
      const [primera] = await q<{ fecha: string }>(`select t.fecha::text as fecha from cargas g join turnos t on t.id = g.turno_id where g.foto is not null and g.foto_drive_at is null order by t.fecha, g.id limit 1`);
      if (!primera) break;
      const filas = await q(
        `select g.id, g.foto, g.monto, g.creado_at, g.anulada_at, c.numero, s.nombre as sucursal from cargas g join turnos t on t.id = g.turno_id
         join sucursales s on s.id = t.sucursal_id left join cajas c on c.id = t.caja_id
         where g.foto is not null and g.foto_drive_at is null and t.fecha = $1 order by g.id limit ${FOTOS_POR_TANDA}`, [primera.fecha]);
      const zip = new ZipArchive({ store: true });
      const partes: Buffer[] = [];
      zip.on('data', (b: Buffer) => partes.push(b));
      const fin = once(zip, 'end');
      const ids: number[] = [];
      let bytes = 0, adentro = 0;
      for (const g of filas) {
        const origen = join(FOTOS_DIR, g.foto);
        if (existsSync(origen)) {
          const tam = (await stat(origen)).size;
          if (adentro && bytes + tam > BYTES_POR_TANDA) break;
          zip.file(origen, { name: `${limpio(g.sucursal)}/Caja ${g.numero ?? 's-n'}/${horaAR(g.creado_at)} - $${g.monto} - ticket ${g.id}${g.anulada_at ? ' (anulado)' : ''}.jpg` });
          bytes += tam; adentro++;
        }
        ids.push(g.id); // una foto que ya no está en el disco se da por resuelta, para no trabar la cola
      }
      zip.finalize();
      await fin;
      if (adentro) {
        const nombre = `fotos_${primera.fecha}_tickets_${ids[0]}-${ids[ids.length - 1]}.zip`;
        await llamarDrive(d.url, { clave: d.clave, carpeta: `Fotos/${primera.fecha}`, nombre, mime: 'application/zip', datos: Buffer.concat(partes).toString('base64') });
      }
      await q(`update cargas set foto_drive_at = now() where id = any($1::int[])`, [ids]);
      enviadas += adentro;
    }
    if (d.fotosError) await anotar({ drive_fotos_error: '' });
    if (enviadas) console.log(`Fotos enviadas a Drive: ${enviadas}.`);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await anotar({ drive_fotos_error: error });
    console.error(`No se pudieron enviar las fotos a Drive: ${error}`);
  } finally {
    cola.__enviandoFotos = false;
  }
  return enviadas;
}

// El código que se pega en Google Apps Script, ya con la clave de esta instalación.
export function codigoDrive(clave: string): string {
  return `const CLAVE = '${clave}';
const CARPETA = '${CARPETA_DRIVE}';
const DIAS = ${COPIAS_A_CONSERVAR};
const VERSION = ${VERSION_DRIVE};

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.clave !== CLAVE) return salida({ ok: false, error: 'clave' });
    if (d.nombre) {
      const raiz = sub(DriveApp.getRootFolder(), CARPETA);
      let carpeta = raiz;
      if (d.carpeta) d.carpeta.split('/').forEach(function (n) { carpeta = sub(carpeta, n); });
      const viejos = [];
      const it = carpeta.getFilesByName(d.nombre);
      while (it.hasNext()) viejos.push(it.next());
      carpeta.createFile(Utilities.newBlob(Utilities.base64Decode(d.datos), d.mime || 'application/gzip', d.nombre));
      viejos.forEach(function (f) { f.setTrashed(true); });
      if (!d.carpeta) {
        const limite = Date.now() - (DIAS + 1) * 86400000;
        const todos = raiz.getFiles();
        while (todos.hasNext()) { const f = todos.next(); if (f.getDateCreated().getTime() < limite) f.setTrashed(true); }
      }
    }
    return salida({ ok: true, v: VERSION });
  } catch (err) {
    return salida({ ok: false, error: String(err) });
  }
}

function sub(padre, nombre) {
  const it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}

function salida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
`;
}

// Reemplaza todos los datos por los de la copia. Las tablas ya tienen que existir (corre después del esquema).
export async function restaurarCopia(archivo: string): Promise<Record<string, number>> {
  const lineas = createInterface({ input: createReadStream(join(COPIAS_DIR, archivo)).pipe(createGunzip()), crlfDelay: Infinity });
  const cli = await pool.connect();
  const cuenta: Record<string, number> = {};
  const columnas = new Map<string, string[]>();
  try {
    await cli.query('begin');
    let cabecera = false;
    for await (const linea of lineas) {
      if (!linea.trim()) continue;
      const o = JSON.parse(linea);
      if (!cabecera) {
        if (o.copia !== 1 || !Array.isArray(o.tablas)) throw new Error('El archivo no es una copia de seguridad de este sistema.');
        const existentes = await tablas(cli);
        const aVaciar = [...new Set([...existentes, ...EXCLUIDAS])];
        await cli.query(`truncate ${aVaciar.map(id).join(', ')} restart identity cascade`);
        for (const t of existentes) {
          const r = await cli.query(`select column_name as c from information_schema.columns where table_schema = 'public' and table_name = $1`, [t]);
          columnas.set(t, r.rows.map((x) => x.c));
        }
        cabecera = true;
        continue;
      }
      const cols = columnas.get(o.t);
      if (!cols || !o.f?.length) continue; // tabla que ya no existe
      const usar = Object.keys(o.f[0]).filter((c) => cols.includes(c)).map(id).join(', ');
      await cli.query(`insert into ${id(o.t)} (${usar}) select ${usar} from jsonb_populate_recordset(null::${id(o.t)}, $1::jsonb)`, [JSON.stringify(o.f)]);
      cuenta[o.t] = (cuenta[o.t] ?? 0) + o.f.length;
    }
    if (!cabecera) throw new Error('La copia está vacía.');
    // Los contadores de id siguen después del mayor id restaurado.
    const series = await cli.query(`select table_name as t, column_name as c, pg_get_serial_sequence(quote_ident(table_name), column_name) as s
      from information_schema.columns where table_schema = 'public' and pg_get_serial_sequence(quote_ident(table_name), column_name) is not null`);
    for (const s of series.rows) await cli.query(`select setval($1, coalesce((select max(${id(s.c)}) from ${id(s.t)}), 0) + 1, false)`, [s.s]);
    await cli.query('commit');
  } catch (e) {
    await cli.query('rollback').catch(() => {});
    throw e;
  } finally {
    cli.release();
  }
  return cuenta;
}
