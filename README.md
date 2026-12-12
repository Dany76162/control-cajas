# Control de cajas

Presentismo y recaudación por sucursal. Cada cajero marca presente, abre su caja, carga los tickets uno por uno, hace el conteo del mediodía y cierra. La central ve todas las sucursales en vivo, corrige montos, controla el presentismo y descarga el Excel y las fotos del día.

Next.js + PostgreSQL. Horarios en hora de Argentina, registrados por el servidor. Una instalación por cliente.

## Qué incluye

**Cajero** (computadora o celular)
- Presente, apertura con cambio inicial, tickets con foto, conteo del mediodía y cierre.
- Caja asignada: al ingresar ya queda identificada.
- Un ticket mal cargado se anula con motivo; no se edita.

**Central**
- Panel del día por sucursal, caja y turno; se actualiza solo.
- Detalle de cada turno con sus tickets y fotos; correcciones con motivo e historial.
- Presentismo: presentes, sin marcar o ausentes, francos, licencias y feriados.
- Licencias y feriados (generales o por sucursal) y saldo de vacaciones por año.
- Excel por rango de fechas y descarga del día (Excel + fotos por sucursal y caja).
- Informe mensual para el contador (menú Contador): recaudación por sucursal y por día, personal (días trabajados, ausencias, licencias, vacaciones, horas), diferencias de caja y correcciones. Se descarga en Excel o se manda al contador por WhatsApp o Gmail con un enlace de descarga que vale 30 días.
- Administración: sucursales, cajas, usuarios, equipos habilitados y configuración.
- App instalable: el sistema se instala desde el navegador (botón **Instalar app**) y queda con ícono en el escritorio o en el celular, con el nombre y el logo de la empresa, que se cargan en Administración, Empresa y app.
- Acceso por WhatsApp: enlace de un solo uso para que el empleado elija su contraseña.

## Instalar para un cliente en Railway

### Instalación rápida (con plantilla)

La plantilla se arma una sola vez (ver abajo). Con el enlace de la plantilla, cada instalación es:

1. Abrir el enlace con la cuenta de Railway donde va a quedar el sistema y tocar **Deploy**.
2. Cuando termina el despliegue, abrir el dominio del servicio web.
3. Aparece la pantalla **Instalación**: se crea ahí el usuario de la central y se entra directo a Administración.

No hay que escribir ninguna variable: la base de datos viene conectada en la plantilla, las fotos van solas al volumen del servicio y el usuario de la central se crea desde la web.

### Armar la plantilla (una sola vez)

En un proyecto que ya funciona: **Settings del proyecto, Generate Template from Project, Create template**. En el editor, el servicio web queda solo con `DATABASE_URL = ${{Postgres.DATABASE_URL}}`, el volumen en `/data` y el dominio público. Guardar y copiar el enlace con **Share**.

Para que el enlace funcione en la cuenta de Railway de un cliente, el repositorio tiene que ser público (el código es propietario: ver `LICENSE`). La alternativa con repositorio privado es publicar la imagen con la acción **Publicar imagen** (`Dockerfile.imagen`) y usar `ghcr.io/dany76162/control-cajas:latest` como origen del servicio.

### Actualizar a los clientes

Las instalaciones hechas con el enlace no se actualizan solas. En la cuenta de Railway del cliente, dentro del proyecto, aparece el botón **Update available** (arriba a la izquierda; también en control-cajas, Settings, Source, **Check for updates**). Al tocarlo, Railway despliega la última versión de `main`. El sistema sigue andando mientras tanto, actualiza solo las tablas al arrancar y no toca los datos.

No tocar **Eject** ni **Disconnect** en esa sección: la instalación dejaría de recibir actualizaciones.

En la plantilla, las variables de Postgres `PGDATA`, `PGPORT`, `POSTGRES_DB`, `POSTGRES_USER`, `SSL_CERT_DAYS` y `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` tienen que quedar con valor fijo para que la instalación no las pida.

### Recuperar el acceso de la central

Si se perdió el usuario o la contraseña de la central: en el servicio web poner `ADMIN_USUARIO`, `ADMIN_PASSWORD` (8 caracteres o más) y `RESTABLECER_CENTRAL` = `1`, y desplegar. Ese usuario queda como central con esa contraseña (se crea si no existe). Después de entrar, borrar `RESTABLECER_CENTRAL`.

### Copias de seguridad

El sistema hace solo una copia de todos los datos a los 30 segundos de arrancar y después revisa cada hora: hace una nueva si hoy no hay o si la de hoy tiene más de seis horas. Quedan en el volumen del servicio web (`copias/`, separado del volumen de la base), una por día, y se conservan las últimas 30. Se ven y se descargan en Administración → Copias de seguridad, donde también hay un botón para hacer una en el momento. No incluyen las fotos de los tickets ni las sesiones abiertas.

Para volver a una copia: en el servicio web poner `RESTAURAR_COPIA` = `AAAA-MM-DD` (el día de la copia) y desplegar. Reemplaza todos los datos por los de ese día; antes guarda el estado actual en `copias/antes_de_restaurar_...` (se conservan los 3 últimos; para usar uno hay que renombrarlo en el volumen como `copia_AAAA-MM-DD.jsonl.gz`). Después de restaurar no se ejecuta una limpieza `LIMPIAR_DATOS` pendiente. Corre una sola vez por copia. Después, borrar la variable.

Las copias viven en la misma cuenta de alojamiento: si se pierde la cuenta entera, se pierden también. Para cubrir ese caso se conecta un Google Drive en Administración → Copias de seguridad: el dueño del Drive pega en script.google.com el código que muestra esa pantalla, lo publica como aplicación web (ejecutar como «Yo», acceso «Cualquier persona») y pega la dirección `/exec` en el sistema. Desde ahí cada copia nueva se manda sola a la carpeta «Copias Control de cajas» de ese Drive; si un envío falla, se reintenta cada hora y el aviso queda en la pantalla. Las fotos de los tickets también se mandan, cada hora, en archivos comprimidos dentro de «Fotos/AAAA-MM-DD», ordenadas por sucursal y caja (columna `cargas.foto_drive_at`); esas no se borran de Drive. Si el código publicado en Google es anterior a esta función, la pantalla pide actualizarlo. Para restaurar una copia que solo está en Drive hay que volver a subirla a la carpeta `copias/` del volumen. `COPIAS_DIR` cambia la carpeta; `COPIAS_AUTOMATICAS=0` las apaga.

### Instalación a mano

1. Proyecto nuevo con este repositorio como servicio web y un servicio PostgreSQL.
2. Un volumen conectado al servicio web (por ejemplo en `/data`).
3. Una sola variable en el servicio web: `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`.
4. Desplegar y generar el dominio (Settings, Networking, Generate Domain).
5. Abrir el dominio y crear el usuario de la central en la pantalla **Instalación**.

Después, en Administración: configuración, sucursales, cajeros (con caja, días de trabajo, ingreso y celular) y, si se va a restringir el presente, los equipos de cada sucursal.

Variables opcionales: `ADMIN_USUARIO` y `ADMIN_PASSWORD` (crean el usuario de la central al arrancar, en vez de la pantalla de instalación), `FOTOS_DIR` (otra carpeta para las fotos; por defecto, `fotos` dentro del volumen), `URL_PUBLICA` (si los enlaces de WhatsApp tienen que salir con un dominio propio).

La pantalla de instalación solo existe mientras no haya ningún usuario de la central: conviene crear ese usuario apenas termina el despliegue.

`npm start` crea o actualiza las tablas y levanta la app en el puerto que da Railway.

### Borrar todo para entregar en cero

Variable `LIMPIAR_DATOS=BORRAR-AAAA-MM-DD` con la fecha de hoy (Argentina) y desplegar. Borra actividad, fotos, licencias, feriados, equipos, cajeros, sucursales y cajas; conserva los usuarios de la central y la configuración. Corre solo ese día y una única vez. No se puede deshacer.

## Tipos de ticket

Cada ticket lleva su tipo (por defecto «Pago Fácil», «Western Union» y «Envíos por QR»; la lista se edita en Administración → Configuración, separada por comas; vacía, no se distinguen). El cajero lo elige en cada ticket. Los totales por tipo aparecen en la pantalla del cajero, el detalle del turno, el panel, el Excel (columna Tipo y hoja «Por tipo de ticket») y el informe del contador. Los tickets anteriores a esta función figuran como «Sin tipo».

## Reglas

- Un turno es un cajero en una caja. Una caja puede tener varios turnos por día, nunca dos abiertos a la vez.
- Recaudado del turno = suma de sus tickets. Si no cargó tickets, el total de cierre o el conteo del mediodía.
- Si el total contado al cierre no coincide con la suma de tickets, el turno queda "Cerrado con diferencia".
- "Falta conteo": turno abierto antes de las 13:00 sin conteo a las 13:30 (`lib/estado.ts`).
- Presente restringido: solo desde equipos habilitados de la sucursal (se activa en Configuración).
- Presentismo: no cuenta como ausente quien tiene franco, licencia o feriado ese día.
- Vacaciones: días corridos; escala por antigüedad al 31/12 (14, 21, 28, 35) o días fijados a mano. Un período que empieza de enero a abril se imputa al año anterior. El saldo pasa al año siguiente desde el año configurado, con tope general o por empleado (`lib/vacaciones.ts`).

## Correr en local

```bash
cp .env.example .env   # y exportar esas variables en la terminal
npm install
npm run migrar         # crea las tablas y el primer usuario de la central
npm run demo           # opcional: 6 sucursales, 8 cajas y cajeros s1c1…s6c8 (clave "cajero1234")
npm run dev
```

## Pruebas

```bash
npm run prueba         # reglas: montos, estados, teléfonos, días y vacaciones
npm run prueba:flujo   # punta a punta; necesita la app corriendo (BASE) con una base recién creada con migrar + demo y central/central1234
```

## Cierre separado por tipo de ticket

Cuando hay más de un tipo de ticket (por ejemplo Pago Fácil y Western Union), el cajero cuenta y carga al cierre lo de cada tipo por separado. El sistema compara cada monto con los tickets de ese tipo, así se detecta un error aunque el total general coincida. La central ve en el detalle del turno en qué tipo está la diferencia y puede corregir cada monto. El Excel y el informe del contador también lo muestran. Los turnos cerrados antes de esta versión conservan su total único.

## Boletas por empleado

Al cerrar la caja el cajero anota una sola vez cuántas boletas hizo de cada tipo (se puede apagar en Administración); la central puede corregir esa cantidad desde el detalle del turno. Cada cajero ve en su pantalla (sección "Tus boletas") el total de hoy y cuántas boletas cargó en el mes, por tipo y por quincena. La central tiene la pantalla **Boletas**, con la cantidad de cada empleado por tipo en el período que elija (hay atajos por quincena y por mes). Si en Administración se carga el pago por boleta de cada tipo, la pantalla y la hoja "Boletas por empleado" del Excel calculan cuánto pagarle a cada uno. Los tipos se cambian en Administración → Tipos de ticket.

## Avisos a la central cuando alguien marca presente

En el Panel de la central hay un botón **Activar avisos**. Cada equipo (celular o computadora) que lo activa recibe una notificación con el nombre del empleado, la sucursal y la hora cada vez que alguien marca presente. En iPhone hay que agregar antes el sistema a la pantalla de inicio y abrirlo desde ese ícono. Las claves para firmar los avisos se generan solas en cada instalación. Prueba: `npm run prueba:avisos` (usa un servicio de avisos simulado).

## Pruebas

`npm run prueba` (reglas de montos, estados, fechas y vacaciones) y, con el sistema levantado y una base de prueba en `DATABASE_URL`: `prueba:flujo` (recorrido completo de cajero y central), `prueba:boletas`, `prueba:informe`, `prueba:usuarios`, `prueba:copias`, `prueba:avisos`, `prueba:app` y `prueba:instalar` (esta última contra una base vacía).

## Segundo paso para entrar (central)

Cada usuario de la central puede activar, en Administración → "Segundo paso para entrar", un código de 6 números
que cambia cada 30 segundos en una app del celular (Google Authenticator, Microsoft Authenticator, Authy).
Con eso activado, para entrar hacen falta la contraseña y el código.

- Si pierde el celular: otro usuario de la central se lo quita desde Administración → Usuarios (pide su propia contraseña).
- Si no hay otro usuario de la central: en Railway, poner `ADMIN_USUARIO`, `ADMIN_PASSWORD` y `RESTABLECER_CENTRAL=1`;
  al reiniciar queda con esa contraseña y sin segundo paso. Borrar `RESTABLECER_CENTRAL` después.

## Transferencias de la cuenta compartida

Cada cajero entra con su usuario personal. Puede compartir un PDF o imagen desde Android con la PWA instalada (si el banco permite compartir archivos), o cargarlo desde Mis transferencias. La carga exige importe, fecha bancaria, número de operación y confirmación del empleado. Una misma referencia normalizada o archivo idéntico no se admite dos veces, ni entre sucursales. Los avisos de central usan el mecanismo existente; el listado del día se actualiza aunque no haya notificaciones habilitadas. Central revisa contra el banco; no hay conexión bancaria automática ni impacto sobre tickets o recaudación. El usuario que carga declara que hizo la operación; no es una identidad certificada por el banco.

Los archivos (máximo 4 MB) quedan dentro de PostgreSQL, por lo que entran en las copias existentes. Controlar el tamaño de copias y espacio de disco antes de habilitar a gran escala. El teléfono compartido debe usar sesiones individuales, nunca una clave común. Si Android no muestra la app, actualizar o reinstalar la PWA; en iPhone cargar el archivo manualmente. Si la sesión venció, ingresar y abrir Mis transferencias en cinco minutos o seleccionar de nuevo el comprobante. Probar compartir desde la aplicación bancaria real y la recepción de avisos antes de liberar.

### Refuerzos de transferencias
Cada envío requiere la contraseña del empleado (limitada a cinco intentos en cinco minutos). Los archivos compartidos usan una clave temporal independiente de 15 minutos; no se recuperan sin elegirlos. Si la app no estaba abierta, ingresá desde el enlace de la pantalla de compartir. En un teléfono compartido, cerrá la sesión anterior y volvé a compartir si se perdió el enlace. Las coincidencias de fecha e importe exigen confirmar una operación distinta; la referencia y la huella exactas siguen siendo únicas. El reintento idéntico del mismo empleado devuelve el registro existente.

La central dispone de pendientes de todos los días, Excel por fecha, y revisión/rectificación/anulación con motivo e historial. La persona que cargó y su sucursal originales no se modifican. El aviso se registra de forma durable y reintenta mientras siga informado hasta que al menos un servicio push lo acepte; eso no certifica que se haya mostrado en el dispositivo. El panel conserva el pendiente aunque no haya avisos. No hay conciliación bancaria automática. Las pruebas se ejecutan manualmente cuando se autorice; no se ha validado la versión en producción. Revisar capacidad de PostgreSQL, volumen de copia y límite de Google Apps Script antes de usar a gran escala; realizar copia y restauración aisladas con archivos reales.

Si la copia comprimida supera 30 MB, la transferencia automática por Apps Script se detiene con aviso en Administración para evitar uso excesivo de memoria. La copia local sigue disponible: descargarla y guardarla externamente hasta configurar un mecanismo de respaldo de mayor capacidad.
