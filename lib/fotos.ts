import { join } from 'path';

// Las fotos van a un volumen para que no se pierdan en cada despliegue. Orden: FOTOS_DIR si está definida;
// si no, el volumen que Railway tenga montado en el servicio (no hace falta ninguna variable); si no, ./datos/fotos.
const volumen = process.env.RAILWAY_VOLUME_MOUNT_PATH;
export const FOTOS_DIR = process.env.FOTOS_DIR || (volumen ? join(volumen, 'fotos') : join(process.cwd(), 'datos', 'fotos'));
