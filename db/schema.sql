create table if not exists sucursales (
  id serial primary key,
  nombre text not null,
  direccion text not null,
  localidad text not null,
  activa boolean not null default true
);
create table if not exists cajas (
  id serial primary key,
  sucursal_id int not null references sucursales(id),
  numero int not null,
  activa boolean not null default true,
  unique (sucursal_id, numero)
);
create table if not exists usuarios (
  id serial primary key,
  nombre text not null,
  usuario text not null unique,
  password_hash text not null,
  rol text not null check (rol in ('cajero','central')),
  sucursal_id int references sucursales(id),
  activo boolean not null default true,
  creado_at timestamptz not null default now()
);
create table if not exists sesiones (
  token_hash text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  expira_at timestamptz not null
);
-- Un turno es un cajero en una caja: presente, apertura, conteo del mediodía y cierre.
-- Sin caja_id es solo presentismo. Está abierto mientras cierre_at sea null.
create table if not exists turnos (
  id serial primary key,
  fecha date not null,
  usuario_id int not null references usuarios(id),
  sucursal_id int not null references sucursales(id),
  caja_id int references cajas(id),
  presente_at timestamptz not null default now(),
  apertura_at timestamptz,
  monto_inicial numeric(14,2) check (monto_inicial >= 0),
  conteo_at timestamptz,
  monto_conteo numeric(14,2) check (monto_conteo >= 0),
  cierre_at timestamptz,
  monto_cierre numeric(14,2) check (monto_cierre >= 0)
);
create index if not exists turnos_fecha on turnos(fecha);
-- Una caja no puede tener dos turnos abiertos, ni un cajero dos turnos abiertos.
create unique index if not exists turnos_caja_abierta on turnos(caja_id) where cierre_at is null and caja_id is not null;
create unique index if not exists turnos_usuario_abierto on turnos(usuario_id) where cierre_at is null;
create table if not exists correcciones (
  id serial primary key,
  turno_id int not null references turnos(id),
  usuario_id int not null references usuarios(id),
  campo text not null,
  anterior numeric(14,2),
  nuevo numeric(14,2),
  motivo text not null,
  creado_at timestamptz not null default now()
);
-- Tickets que el cajero carga uno por uno durante el turno. No se editan: se anulan con motivo.
create table if not exists cargas (
  id serial primary key,
  turno_id int not null references turnos(id),
  monto numeric(14,2) not null check (monto > 0),
  foto text,
  creado_at timestamptz not null default now(),
  anulada_at timestamptz,
  anulada_motivo text,
  anulada_por int references usuarios(id)
);
create index if not exists cargas_turno on cargas(turno_id);
create table if not exists config (clave text primary key, valor text not null);
insert into config (clave, valor) values ('monto_inicial', '5000'), ('foto_obligatoria', '0') on conflict do nothing;
-- Caja asignada a cada cajero: al ingresar ya queda identificada, sin elegirla.
alter table usuarios add column if not exists caja_id int references cajas(id);
-- Acceso por WhatsApp: teléfono del usuario y enlaces de un solo uso para elegir la contraseña.
alter table usuarios add column if not exists telefono text;
create table if not exists invitaciones (
  token_hash text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  expira_at timestamptz not null,
  usada_at timestamptz
);
-- Equipos habilitados: computadoras (o celulares) de una sucursal desde los que se puede marcar presente.
-- Se habilitan abriendo un enlace de un solo uso; el equipo queda identificado por una cookie.
create table if not exists equipos (
  id serial primary key,
  sucursal_id int not null references sucursales(id),
  nombre text not null,
  enlace_hash text,
  enlace_expira_at timestamptz,
  token_hash text unique,
  habilitado_at timestamptz,
  ultimo_uso_at timestamptz,
  revocado_at timestamptz,
  creado_at timestamptz not null default now()
);
insert into config (clave, valor) values ('presente_restringido', '0') on conflict do nothing;
-- Días de trabajo del empleado (1 = lunes ... 7 = domingo). Null = todos los días.
alter table usuarios add column if not exists dias int[];
-- Vacaciones y licencias: en esos días el empleado no cuenta como ausente.
create table if not exists licencias (
  id serial primary key,
  usuario_id int not null references usuarios(id),
  tipo text not null,
  desde date not null,
  hasta date not null check (hasta >= desde),
  nota text,
  creado_por int references usuarios(id),
  creado_at timestamptz not null default now()
);
create index if not exists licencias_usuario on licencias(usuario_id, desde, hasta);
-- Feriados: ese día nadie cuenta como ausente.
create table if not exists feriados (fecha date primary key, nombre text not null);
-- Feriados por sucursal: sucursal_id null = todas las sucursales.
alter table feriados add column if not exists sucursal_id int references sucursales(id);
alter table feriados drop constraint if exists feriados_pkey;
alter table feriados add column if not exists id serial;
create unique index if not exists feriados_unico on feriados (fecha, coalesce(sucursal_id, 0));
-- Saldo de vacaciones: fecha de ingreso, días por año (si se fijan a mano) y año al que corresponde cada período.
alter table usuarios add column if not exists fecha_ingreso date;
alter table usuarios add column if not exists vacaciones_dias int check (vacaciones_dias between 0 and 60);
alter table licencias add column if not exists anio int;
update licencias set anio = case when extract(month from desde) <= 4 then extract(year from desde)::int - 1 else extract(year from desde)::int end
  where tipo = 'Vacaciones' and anio is null;
-- Saldo de vacaciones acumulado: año desde el que se acumula y saldo que cada empleado traía de antes.
alter table usuarios add column if not exists vacaciones_inicial int not null default 0 check (vacaciones_inicial between -200 and 400);
insert into config (clave, valor)
  select 'vacaciones_desde', (case when extract(month from now() at time zone 'America/Argentina/Buenos_Aires') <= 4
    then extract(year from now() at time zone 'America/Argentina/Buenos_Aires') - 1
    else extract(year from now() at time zone 'America/Argentina/Buenos_Aires') end)::int::text
  on conflict do nothing;
-- Tope de arrastre de vacaciones por empleado: número propio, o sin tope. Si no se carga, vale el general.
alter table usuarios add column if not exists vacaciones_tope int check (vacaciones_tope between 0 and 400);
alter table usuarios add column if not exists vacaciones_sin_tope boolean not null default false;
-- Informe mensual para el contador: enlaces de descarga (30 días) para mandarlo por WhatsApp o correo.
create table if not exists informe_enlaces (
  token_hash text primary key,
  mes text not null,
  creado_por int references usuarios(id),
  expira_at timestamptz not null,
  creado_at timestamptz not null default now()
);
-- Fotos de tickets ya enviadas a Google Drive (copias de seguridad).
alter table cargas add column if not exists foto_drive_at timestamptz;
-- Tipo de ticket (por ejemplo Pago Fácil o Western Union). La lista se edita en Configuración.
alter table cargas add column if not exists tipo text;
insert into config (clave, valor) values ('tipos_ticket', 'Pago Fácil, Western Union, Envíos por QR') on conflict do nothing;
-- Cierre de caja separado por tipo de ticket: lo contado de cada tipo. turnos.monto_cierre guarda la suma.
create table if not exists cierres_tipo (
  turno_id int not null references turnos(id),
  tipo text not null,
  monto numeric(14,2) not null check (monto >= 0),
  primary key (turno_id, tipo)
);
-- Cantidad de boletas que incluye cada ticket (un ticket puede resumir varias boletas).
alter table cargas add column if not exists cantidad int not null default 1 check (cantidad > 0);
-- Envíos por QR: se suma una sola vez a las instalaciones que seguían con los dos tipos de origen. Si después la central lo quita, no vuelve.
update config set valor = 'Pago Fácil, Western Union, Envíos por QR' where clave = 'tipos_ticket' and valor = 'Pago Fácil, Western Union'
  and not exists (select 1 from config where clave = 'tipos_qr_agregado');
insert into config (clave, valor) values ('tipos_qr_agregado', '1') on conflict do nothing;
-- Cantidad de boletas de cada tipo que el cajero declara una sola vez, al cerrar la caja.
create table if not exists boletas_turno (
  turno_id int not null references turnos(id),
  tipo text not null,
  cantidad int not null check (cantidad >= 0),
  primary key (turno_id, tipo)
);
-- Avisos al teléfono o la computadora de la central (notificaciones push): un registro por equipo que los activó.
create table if not exists push_subs (
  id serial primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  creado_at timestamptz not null default now()
);

-- Fotos borradas a mano por la central para liberar espacio (los datos del ticket quedan).
alter table cargas add column if not exists foto_borrada_at timestamptz;

-- Segundo paso para entrar (código de 6 números de una app del celular), por usuario de la central.
alter table usuarios add column if not exists totp_secreto text;
alter table usuarios add column if not exists totp_activo boolean not null default false;
alter table usuarios add column if not exists totp_ultimo bigint;
-- Entre la contraseña y el código: un pase corto que solo sirve para pedir el código.
create table if not exists pasos2 (
  token_hash text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  vence_at timestamptz not null,
  intentos int not null default 0
);

-- Transferencias de una sola cuenta bancaria compartida por toda la instalación.
create table if not exists transferencias (
  id serial primary key,
  usuario_id int not null references usuarios(id),
  sucursal_id int not null references sucursales(id),
  empleado_nombre text not null,
  sucursal_nombre text not null,
  fecha_operacion date not null,
  creado_at timestamptz not null default now(),
  monto numeric(14,2) not null check (monto > 0),
  referencia text not null unique,
  huella text not null unique,
  mime text not null check (mime in ('application/pdf','image/jpeg','image/png','image/webp')),
  archivo bytea not null check (octet_length(archivo) between 1 and 4194304),
  estado text not null default 'informada' check (estado in ('informada','verificada','observada')),
  revisado_por int references usuarios(id),
  revisado_at timestamptz,
  nota_revision text
);
create index if not exists transferencias_fecha on transferencias(fecha_operacion, id);
create index if not exists transferencias_usuario on transferencias(usuario_id, id);

-- Historial de revisión, identidad confirmada y cola durable de avisos.
alter table transferencias add column if not exists responsable_id int references usuarios(id);
alter table transferencias add column if not exists responsable_nombre text;
alter table transferencias add column if not exists aviso_enviado_at timestamptz;
alter table transferencias add column if not exists aviso_proximo_at timestamptz not null default now();
alter table transferencias add column if not exists aviso_intentos int not null default 0;
alter table transferencias add column if not exists posible_duplicado boolean not null default false;
alter table transferencias drop constraint if exists transferencias_estado_check;
alter table transferencias add constraint transferencias_estado_check check (estado in ('informada','verificada','observada','anulada'));
create index if not exists transferencias_pendientes on transferencias(estado, fecha_operacion);
create index if not exists transferencias_aviso on transferencias(aviso_proximo_at) where aviso_enviado_at is null;
create table if not exists transferencias_historial (
  id serial primary key,
  transferencia_id int not null references transferencias(id) on delete cascade,
  central_id int not null references usuarios(id),
  central_nombre text not null,
  motivo text not null,
  antes jsonb not null,
  despues jsonb not null,
  creado_at timestamptz not null default now()
);
create index if not exists transferencias_historial_operacion on transferencias_historial(transferencia_id,id);
create table if not exists transferencias_intentos (
  usuario_id int primary key references usuarios(id) on delete cascade,
  intentos int not null,
  vence_at timestamptz not null
);
