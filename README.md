# Control de cajas

Presentismo y recaudación por sucursal. Cada cajero marca presente, abre su caja, carga el conteo del mediodía y cierra; la central ve todas las sucursales en un panel, corrige montos y descarga Excel.

Next.js + PostgreSQL. Horarios en hora de Argentina, registrados por el servidor.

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
npm run prueba         # montos y reglas de estado
npm run prueba:flujo   # punta a punta; necesita la app corriendo (BASE) con una base recién creada con migrar + demo y central/central1234
```

## Railway

1. Proyecto con un servicio PostgreSQL y este repositorio como servicio web.
2. Variables del servicio web: `DATABASE_URL` (referencia a la del PostgreSQL), `ADMIN_USUARIO` y `ADMIN_PASSWORD` (8 caracteres o más; solo se usan para crear el primer usuario).
3. Un volumen montado (por ejemplo en `/data`) y la variable `FOTOS_DIR=/data/fotos`, para que las fotos de los tickets no se pierdan en cada despliegue.
4. `npm start` corre la migración y levanta la app en el puerto que da Railway.

## Reglas

- Un turno es un cajero en una caja. Una caja puede tener varios turnos por día (cambios de turno), nunca dos abiertos a la vez.
- El cajero carga los tickets uno por uno (monto y foto); no se editan, se anulan con motivo.
- Recaudado del turno = suma de sus tickets. Si no cargó tickets, el total de cierre o el conteo del mediodía.
- Si el total contado al cierre no coincide con la suma de tickets, el turno queda "Cerrado con diferencia".
- El cambio inicial sugerido (5.000) y la foto obligatoria se configuran en Administración.
- "Falta conteo": turno abierto antes de las 13:00 sin conteo a las 13:30 (`lib/estado.ts`).
- El cajero no puede modificar lo cargado; las correcciones las hace la central y quedan en el historial.
