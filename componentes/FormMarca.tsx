'use client';

import { useActionState, useState } from 'react';

type Resultado = { error?: string; ok?: string } | null;

// Lleva el logo a un cuadrado PNG del tamaño pedido. Si la imagen ya trae fondo propio, ocupa todo el cuadrado
// y el sobrante se rellena con ese mismo color; si el fondo es transparente, va centrada sobre blanco con margen.
async function cuadrado(img: ImageBitmap, lado: number): Promise<Blob> {
  const m = document.createElement('canvas');
  m.width = m.height = 1;
  const mx = m.getContext('2d')!;
  mx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
  const [r, g, b, alfa] = mx.getImageData(0, 0, 1, 1).data;
  const conFondo = alfa > 250;
  const c = document.createElement('canvas');
  c.width = c.height = lado;
  const x = c.getContext('2d')!;
  x.fillStyle = conFondo ? `rgb(${r},${g},${b})` : '#fff';
  x.fillRect(0, 0, lado, lado);
  const k = (lado * (conFondo ? 1 : 0.84)) / Math.max(img.width, img.height);
  const w = img.width * k, h = img.height * k;
  x.drawImage(img, (lado - w) / 2, (lado - h) / 2, w, h);
  return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('logo'))), 'image/png'));
}

export function FormMarca({ accion, empresa, conLogo, version }: { accion: (prev: Resultado, f: FormData) => Promise<Resultado>; empresa: string; conLogo: boolean; version: string }) {
  const [estado, formAction, pendiente] = useActionState(accion, null);
  const [err, setErr] = useState('');

  async function enviar(fd: FormData) {
    setErr('');
    const logo = fd.get('logo');
    fd.delete('logo');
    if (logo instanceof File && logo.size > 0) {
      try {
        const img = await createImageBitmap(logo);
        fd.set('logo_512', await cuadrado(img, 512), 'logo-512.png');
        fd.set('logo_192', await cuadrado(img, 192), 'logo-192.png');
      } catch {
        setErr('No se pudo leer esa imagen. Probá con un PNG o JPG.');
        return;
      }
    }
    formAction(fd);
  }

  return (
    <form action={enviar} className="form rejilla">
      <label htmlFor="m-empresa">Nombre de la empresa<input id="m-empresa" name="empresa" maxLength={40} defaultValue={empresa} placeholder="Ej.: Pagos del Sur" /></label>
      <label htmlFor="m-logo">Logo (PNG o JPG)<input id="m-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" /></label>
      {conLogo && (
        <label htmlFor="m-quitar" className="check">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/icono/192?v=${version}`} alt="Logo actual" width={40} height={40} className="logo" />
          <input id="m-quitar" name="quitar_logo" type="checkbox" /> Quitar el logo
        </label>
      )}
      <button className="btn" disabled={pendiente}>{pendiente ? 'Guardando…' : 'Guardar empresa'}</button>
      {(err || estado?.error) && <p className="err" role="alert">{err || estado?.error}</p>}
      {estado?.ok && !err && <p className="okmsg" role="status">{estado.ok}</p>}
    </form>
  );
}
