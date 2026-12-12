'use client';
import { useEffect,useState,useRef } from 'react';
import { useRouter } from 'next/navigation';
import { mimeComprobante } from '@/lib/transferencias-validacion';
export function FormTransferencia({usuario,nombre,sucursal,sucursalNombre,hoy,errorCompartir,compartidoId}:{usuario:number;nombre:string;sucursal:number;sucursalNombre:string;hoy:string;errorCompartir:boolean;compartidoId:string}){
  const [archivo,setArchivo]=useState<File|null>(null),[mensaje,setMensaje]=useState(''),[bien,setBien]=useState(false),[ocupado,setOcupado]=useState(false),[previa,setPrevia]=useState(''),[similar,setSimilar]=useState(false);
  const [pendiente,setPendiente]=useState(!!compartidoId),[leido,setLeido]=useState(false);
  const ref=useRef<HTMLFormElement>(null), bloqueo=useRef(false),router=useRouter();
  const key=()=>new URL('/transferencias/archivo-temporal/'+compartidoId,location.origin);
  async function limpiar(){if(compartidoId&&'caches'in window)await (await caches.open('control-cajas-transferencias-v2')).delete(key());}
  async function leer(){
    try{
      const cache=await caches.open('control-cajas-transferencias-v2'),r=await cache.match(key());
      if(!r||Date.now()-Number(r.headers.get('X-Compartido-En'))>900000){await limpiar();setPendiente(false);setMensaje('El comprobante compartido venció. Seleccionalo de nuevo.');return;}
      const b=await r.blob(),mime=mimeComprobante(new Uint8Array(await b.arrayBuffer()));
      if(!mime){await limpiar();setPendiente(false);setMensaje('El formato no es compatible. Usá PDF, JPG, PNG o WEBP.');return;}
      setArchivo(new File([b],'Comprobante compartido',{type:mime}));setLeido(true);
    }catch{setMensaje('No se pudo recuperar el comprobante. Seleccionalo manualmente.');}
  }
  useEffect(()=>{if(!archivo){setPrevia('');return;}let vivo=true,url='';archivo.arrayBuffer().then(b=>{const mime=mimeComprobante(new Uint8Array(b));if(vivo&&mime){url=URL.createObjectURL(new Blob([b],{type:mime}));setPrevia(url);}}).catch(()=>{});return()=>{vivo=false;if(url)URL.revokeObjectURL(url);};},[archivo]);
  function quitar(){setArchivo(null);setPendiente(false);setLeido(false);setSimilar(false);limpiar().catch(()=>{});const i=ref.current?.querySelector('input[type=file]') as HTMLInputElement|null;if(i)i.value='';}
  return <form ref={ref} className="col" onSubmit={async ev=>{
    ev.preventDefault();if(bloqueo.current)return;setMensaje('');setBien(false);
    if(!archivo){setMensaje('Adjuntá el comprobante.');return;}
    if(archivo.size>4194304){setMensaje('El comprobante supera 4 MB.');return;}
    const datos=new FormData(ev.currentTarget);datos.set('comprobante',archivo);
    bloqueo.current=true;setOcupado(true);
    try{
      const r=await fetch('/api/transferencias',{method:'POST',headers:{'X-Control-Cajas':'transferencia'},body:datos});
      const d=await r.json();if(!r.ok){setSimilar(!!d.similar);setMensaje(d.error||'No se pudo registrar.');return;}
      setBien(true);setMensaje((d.repetida?'Ya estaba registrado correctamente. ':'Comprobante registrado. ')+'Registro Nº '+d.id+'.');quitar();ref.current?.reset();router.refresh();
    }catch{setMensaje('No se confirmó el envío. Conservá el comprobante y reintentá.');}
    finally{bloqueo.current=false;setOcupado(false);const c=ref.current?.querySelector('input[name=clave]') as HTMLInputElement|null;if(c)c.value='';}
  }}>
    <p><b>Empleado que registra: {nombre}</b> · {sucursalNombre}</p><p className="ayuda">Si no sos esta persona, cerrá sesión e ingresá con tu usuario antes de continuar.</p>
    <input type="hidden" name="usuario" value={usuario}/><input type="hidden" name="sucursal" value={sucursal}/>
    {errorCompartir&&!archivo&&<p role="alert" className="aviso">No se recibió el archivo. Seleccionalo manualmente.</p>}
    {pendiente&&!leido&&<div className="aviso"><p>Hay un comprobante compartido para este registro. Abrilo solo si es el tuyo.</p><button type="button" className="btn sec" onClick={leer}>Recuperar comprobante</button> <button type="button" className="btn sec" onClick={quitar}>Descartar</button></div>}
    <label>Fecha de la transferencia<input type="date" name="fecha" defaultValue={hoy} max={hoy} onChange={()=>setSimilar(false)} required/></label>
    <label>Importe en pesos<input name="monto" inputMode="decimal" placeholder="Ej.: 150.000,00" onChange={()=>setSimilar(false)} required/></label>
    <label>Número de operación bancaria<input name="referencia" maxLength={180} required autoComplete="off" onChange={()=>setSimilar(false)} placeholder="Tal como figura en el comprobante"/></label>
    <label>Comprobante (PDF o imagen, hasta 4 MB)<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={ev=>{setArchivo(ev.target.files?.[0]??null);setSimilar(false);setLeido(false);}}/></label>
    {archivo&&<p>{archivo.name} · {Math.ceil(archivo.size/1024)} KB {previa&&<a href={previa} download="comprobante">Descargar para revisar</a>} <button type="button" className="btn sec chico" onClick={quitar}>Quitar</button></p>}
    {similar&&<label className="check"><input type="checkbox" name="confirmo_similar" value="si" required/> Verifiqué que es otra operación y no un duplicado.</label>}
    <label>Tu contraseña personal<input type="password" name="clave" autoComplete="current-password" maxLength={200} required/></label>
    <label className="check"><input type="checkbox" name="confirmo" value="si" required/> Confirmo que realicé esta transferencia y que estoy usando mi usuario personal.</label>
    <button className="btn" disabled={ocupado}>{ocupado?'Enviando…':'Registrar y avisar a central'}</button>
    {mensaje&&<p role={bien?'status':'alert'} className={bien?'okmsg':'err'}>{mensaje}</p>}
  </form>;
}
