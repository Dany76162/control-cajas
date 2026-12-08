'use client';

import { useActionState, useRef, useState } from 'react';
import { parseMonto, formatMonto } from '@/lib/monto';

type Resultado = { error?: string; ok?: string } | null;

// Achica la foto en el teléfono antes de subirla (lado mayor 1400 px, JPEG).
async function achicar(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('foto'))), 'image/jpeg', 0.72));
}

export function FormTicket({ accion, fotoObligatoria, tipos, pedirCantidad }: { accion: (prev: Resultado, f: FormData) => Promise<Resultado>; fotoObligatoria: boolean; tipos: string[]; pedirCantidad: boolean }) {
  const [estado, formAction, pendiente] = useActionState(accion, null);
  const [texto, setTexto] = useState('');
  const [errFoto, setErrFoto] = useState('');
  const [tipo, setTipo] = useState('');
  const [foto, setFoto] = useState('');
  const [cant, setCant] = useState('');
  const cantOk = !pedirCantidad || (/^\d+$/.test(cant.trim()) && Number(cant) >= 1);
  const elegir = tipos.length > 1;
  const ref = useRef<HTMLFormElement>(null);
  const monto = parseMonto(texto);

  async function enviar(fd: FormData) {
    setErrFoto('');
    const foto = fd.get('foto');
    fd.delete('foto');
    if (foto instanceof File && foto.size > 0) {
      try {
        fd.set('foto', await achicar(foto), 'ticket.jpg');
      } catch {
        setErrFoto('No se pudo leer la foto. Sacala de nuevo.');
        return;
      }
    }
    if (elegir) fd.set('tipo', tipo);
    setTexto(''); setFoto(''); setTipo(''); setCant(''); // el tipo se elige de nuevo en cada ticket, para no arrastrar el anterior
    formAction(fd);
  }

  return (
    <form ref={ref} action={enviar} className="form">
      {elegir && (
        <fieldset className="tipos">
          <legend>¿De qué es el ticket?</legend>
          {tipos.map((t, i) => (
            <label key={t} htmlFor={`ticket-tipo-${i}`} className={tipo === t ? 'elegido' : ''}>
              <input id={`ticket-tipo-${i}`} type="radio" name="tipo" value={t} checked={tipo === t} onChange={() => setTipo(t)} required /> {t}
            </label>
          ))}
        </fieldset>
      )}
      <label htmlFor="ticket-monto">Monto del ticket ($)
        <input id="ticket-monto" name="monto" inputMode="decimal" autoComplete="off" placeholder="Ej.: 18500" required value={texto} onChange={(e) => setTexto(e.target.value)} />
      </label>
      <p className={`lectura ${texto && monto === null ? 'mal' : ''}`} aria-live="polite">
        {!texto ? 'Escribí el monto y revisalo acá antes de cargar.' : monto === null || monto <= 0 ? 'Ese monto no se entiende. Usá solo números.' : <>Vas a cargar <b>{formatMonto(monto)}</b></>}
      </p>
      {pedirCantidad && (
        <label htmlFor="ticket-cantidad">Cantidad de boletas
          <input id="ticket-cantidad" name="cantidad" inputMode="numeric" autoComplete="off" placeholder="Ej.: 20" required value={cant} onChange={(e) => setCant(e.target.value)} />
        </label>
      )}
      <div className="foto-ticket">
        <label htmlFor="ticket-foto" className="btn sec">📷 {foto ? 'Cambiar la foto' : 'Sacar foto del ticket'}{fotoObligatoria ? '' : ' (opcional)'}
          <input id="ticket-foto" name="foto" type="file" accept="image/*" capture="environment" required={fotoObligatoria} onChange={(e) => setFoto(e.target.files?.[0]?.name ?? '')} />
        </label>
        <span className={foto ? 'okmsg' : 'ayuda'}>{foto ? 'Foto lista ✓' : fotoObligatoria ? 'Hace falta la foto para cargar el ticket.' : 'En el celular se abre la cámara.'}</span>
      </div>
      <button className="btn" disabled={pendiente || monto === null || monto <= 0 || (elegir && !tipo) || !cantOk}>{pendiente ? 'Cargando…' : 'Cargar ticket'}</button>
      {(errFoto || estado?.error) && <p className="err" role="alert">{errFoto || estado?.error}</p>}
      {estado?.ok && !errFoto && <p className="okmsg" role="status">{estado.ok}</p>}
    </form>
  );
}
