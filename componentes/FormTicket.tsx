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

export function FormTicket({ accion, fotoObligatoria }: { accion: (prev: Resultado, f: FormData) => Promise<Resultado>; fotoObligatoria: boolean }) {
  const [estado, formAction, pendiente] = useActionState(accion, null);
  const [texto, setTexto] = useState('');
  const [errFoto, setErrFoto] = useState('');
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
    setTexto('');
    formAction(fd);
  }

  return (
    <form ref={ref} action={enviar} className="form">
      <label htmlFor="ticket-monto">Monto del ticket ($)
        <input id="ticket-monto" name="monto" inputMode="decimal" autoComplete="off" placeholder="Ej.: 18500" required value={texto} onChange={(e) => setTexto(e.target.value)} />
      </label>
      <p className={`lectura ${texto && monto === null ? 'mal' : ''}`} aria-live="polite">
        {!texto ? 'Escribí el monto y revisalo acá antes de cargar.' : monto === null || monto <= 0 ? 'Ese monto no se entiende. Usá solo números.' : <>Vas a cargar <b>{formatMonto(monto)}</b></>}
      </p>
      <label htmlFor="ticket-foto">Foto del ticket{fotoObligatoria ? '' : ' (opcional)'}
        <input id="ticket-foto" name="foto" type="file" accept="image/*" capture="environment" required={fotoObligatoria} />
      </label>
      <button className="btn" disabled={pendiente || monto === null || monto <= 0}>{pendiente ? 'Cargando…' : 'Cargar ticket'}</button>
      {(errFoto || estado?.error) && <p className="err" role="alert">{errFoto || estado?.error}</p>}
      {estado?.ok && !errFoto && <p className="okmsg" role="status">{estado.ok}</p>}
    </form>
  );
}
