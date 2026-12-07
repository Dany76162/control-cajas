// Copias de seguridad automáticas de la base de datos. Se guardan comprimidas en el volumen del servicio web
// (separado del de la base), una por día, y se conservan las últimas 30. Formato: una línea JSON de cabecera
// y después una línea por tanda de filas, para no cargar tablas enteras en memoria.
import { createReadStream, createWriteStream } from 'fs';
import { mkdir, readdir, rename, rm, stat } from 'fs/promises';
import { join } from 'path';
import { createInterface } from 'readline';
import { once } from 'events';
import { createGunzip, createGzip } from 'zlib';
import type { PoolClient } from 'pg';
import { pool, TZ } from './db';

const volumen = process.env.RAILWAY_VOLUME_MOUNT_PATH;
export const COPIAS_DIR = process.env.COPIAS_DIR || (volumen ? join(volumen, 'copias') : join(process.cwd(), 'datos', 'copias'));
export const COPIAS_A_CONSERVAR = 30;
const HORAS_ENTRE_COPIAS = 6;
const TANDA = 2000;
// Accesos temporales: no se copian (quien restaura vuelve a entrar con su contraseña).
const EXCLUIDAS = ['sesiones', 'invitaciones', 'informe_enlaces'];
// Orden de carga al restaurar, por las referencias entre tablas. Las que no estén acá van al final.
const ORDEN = ['sucursales', 'cajas', 'usuarios', 'turnos', 'correcciones', 'cargas', 'config', 'equipos', 'licencias', 'feriados'];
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
  const tmp = `${destino}.tmp`;
  const gz = createGzip();
  const salida = createWriteStream(tmp);
  gz.pipe(salida);
  const escribir = async (o: unknown) => { if (!gz.write(JSON.stringify(o) + '\n')) await once(gz, 'drain'); };
  const cli = await pool.connect();
  try {
    await cli.query('begin transaction isolation level repeatable read read only');
    const ts = await tablas(cli);
    await escribir({ copia: 1, creada: new Date().toISOString(), tablas: ts });
    for (const t of ts) {
      const conId = (await cli.query(`select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = 'id'`, [t])).rowCount;
      if (!conId) {
        const r = await cli.query(`select to_jsonb(x) as f from ${id(t)} x`);
        if (r.rows.length) await escribir({ t, f: r.rows.map((x) => x.f) });
        continue;
      }
      for (let desde = 0; ;) {
        const r = await cli.query(`select x.id, to_jsonb(x) as f from ${id(t)} x where x.id > $1 order by x.id limit ${TANDA}`, [desde]);
        if (!r.rows.length) break;
        await escribir({ t, f: r.rows.map((x) => x.f) });
        desde = r.rows[r.rows.length - 1].id;
      }
    }
    await cli.query('commit');
  } catch (e) {
    await cli.query('rollback').catch(() => {});
    gz.destroy(); salida.destroy();
    await rm(tmp, { force: true });
    throw e;
  } finally {
    cli.release();
  }
  gz.end();
  await once(salida, 'close');
  await rename(tmp, destino);
}

// Hace (o reemplaza) la copia de hoy y borra las que pasan de las últimas 30.
export async function hacerCopia(): Promise<Copia> {
  await mkdir(COPIAS_DIR, { recursive: true });
  const archivo = `copia_${hoyAR()}.jsonl.gz`;
  await volcar(join(COPIAS_DIR, archivo));
  const copias = await listarCopias();
  for (const vieja of copias.slice(COPIAS_A_CONSERVAR)) await rm(join(COPIAS_DIR, vieja.archivo), { force: true });
  return copias.find((c) => c.archivo === archivo)!;
}

// Copia del estado actual con otro nombre, antes de pisarlo con una restauración.
export async function copiaDeResguardo(): Promise<string> {
  await mkdir(COPIAS_DIR, { recursive: true });
  const archivo = `antes_de_restaurar_${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl.gz`;
  await volcar(join(COPIAS_DIR, archivo));
  return archivo;
}

export async function copiaSiHaceFalta(): Promise<void> {
  const [ultima] = await listarCopias();
  if (ultima && ultima.fecha === hoyAR() && Date.now() - ultima.hecha.getTime() < HORAS_ENTRE_COPIAS * 3600_000) return;
  const c = await hacerCopia();
  console.log(`Copia de seguridad hecha: ${c.archivo} (${Math.ceil(c.bytes / 1024)} KB).`);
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
