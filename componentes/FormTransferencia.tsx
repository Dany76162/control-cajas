'use client';
import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
export function FormTransferencia({ usuario, nombre, sucursal, sucursalNombre, hoy, errorCompartir }: { usuario:number; nombre:string; sucursal:number; sucursalNombre:string; hoy:string; errorCompartir:boolean }) {
  const [archivo,setArchivo] = useState<File|null>(null), [mensaje,setMensaje] = useState(''), [bien,setBien] = useState(false), [ocupado,setOcupado] = useState(false);
  const [previa,setPrevia] = useState('');
  const [compartido,setCompartido] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => {
    let vivo = true;
    async function leer() {
      if (!('caches' in window)) return;
      const cache = await caches.open('control-cajas-transferencia-temporal-v1');
      const key = new URL('/transferencias/archivo-temporal', location.origin);
      const r = await cache.match(key);
      if (!r) return;
      if (Date.now()-Number(r.headers.get('X-Compartido-En')) > 300000) { await cache.delete(key); return; }
      const b = await r.blob();
      if (vivo) {
        setArchivo(new File([b],'Comprobante compartido',{type:b.type})); setCompartido(true);
        await cache.delete(key);
      }
    }
    leer().catch(() => {});
    return () => { vivo=false; };
  },[]);
  useEffect(() => {
    if (!archivo) { setPrevia(''); return; }
    const url = URL.createObjectURL(archivo); setPrevia(url);
    return () => URL.revokeObjectURL(url);
  },[archivo]);
  return <form ref={ref} className="col" onSubmit={async e => {
    e.preventDefault(); if (ocupado) return;
    setMensaje(''); setBien(false);
    if (!archivo) { setMensaje('Adjuntá el comprobante.'); return; }
    if (archivo.size>4194304) {setMensaje('El comprobante supera 4 MB.');return;}
    const datos = new FormData(e.currentTarget); datos.set('comprobante',archivo);
    setOcupado(true);
    try {
      const r=await fetch('/api/transferencias',{method:'POST',headers:{'X-Control-Cajas':'transferencia'},body:datos});
      const d=await r.json(); if (!r.ok) {setMensaje(d.error||'No se pudo registrar.');return;}
      setBien(true);setMensaje('Comprobante registrado en la central. Registro Nº '+d.id+'.');setArchivo(null);setCompartido(false);ref.current?.reset();router.refresh();
    } catch {setMensaje('No se confirmó el envío. Si reintentás, el sistema evita duplicados.');}
    finally {setOcupado(false);}
  }}>
    <p><b>Empleado: {nombre}</b> · {sucursalNombre}</p>
    <input type="hidden" name="usuario" value={usuario}/><input type="hidden" name="sucursal" value={sucursal}/>
    {errorCompartir && !archivo && <p role="alert" className="aviso">No se recibió el archivo. Seleccionalo manualmente.</p>}
    {compartido && <p className="aviso">Comprobante recibido desde Compartir. Revisá que sea tu operación antes de enviarlo.</p>}
    <label>Fecha de la transferencia<input type="date" name="fecha" defaultValue={hoy} max={hoy} required/></label>
    <label>Importe en pesos<input name="monto" inputMode="decimal" placeholder="Ej.: 150.000,00" required/></label>
    <label>Número de operación bancaria<input name="referencia" maxLength={180} required autoComplete="off" placeholder="Tal como figura en el comprobante"/></label>
    <label>Comprobante (PDF o imagen, hasta 4 MB)<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>{setArchivo(e.target.files?.[0]??null);setCompartido(false);}}/></label>
    {archivo && <p>{archivo.name} · {Math.ceil(archivo.size/1024)} KB {previa && <a href={previa} target="_blank" rel="noreferrer">Revisar archivo</a>} <button type="button" className="btn sec chico" onClick={()=>{setArchivo(null);setCompartido(false);const i=ref.current?.querySelector('input[type=file]') as HTMLInputElement|null;i&&(i.value='');}}>Quitar</button></p>}
    <label className="check"><input type="checkbox" name="confirmo" value="si" required/> Confirmo que realicé esta transferencia y que estoy usando mi usuario personal.</label>
    <button className="btn" disabled={ocupado}>{ocupado?'Enviando…':'Registrar y avisar a central'}</button>
    {mensaje && <p role={bien?'status':'alert'} className={bien?'ok':'err'}>{mensaje}</p>}
  </form>;
}
