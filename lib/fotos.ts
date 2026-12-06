import { join } from 'path';

// En Railway, apuntar FOTOS_DIR a un volumen para que las fotos no se pierdan en cada despliegue.
export const FOTOS_DIR = process.env.FOTOS_DIR || join(process.cwd(), 'datos', 'fotos');
