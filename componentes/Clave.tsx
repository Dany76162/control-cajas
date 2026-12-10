'use client';

import { useState, type InputHTMLAttributes } from 'react';

// Casillero de contraseña con el "ojito" para ver lo que se está escribiendo.
export function Clave(props: InputHTMLAttributes<HTMLInputElement>) {
  const [ver, setVer] = useState(false);
  return (
    <span className="clave">
      <input {...props} type={ver ? 'text' : 'password'} />
      <button type="button" className="ojo" onClick={() => setVer(!ver)} aria-label={ver ? 'Ocultar la contraseña' : 'Ver la contraseña'} title={ver ? 'Ocultar la contraseña' : 'Ver la contraseña'} aria-pressed={ver}>{ver ? '🙈' : '👁'}</button>
    </span>
  );
}
