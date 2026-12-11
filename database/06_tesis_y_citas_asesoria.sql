-- =============================================================================
-- Evaluación de Posgrados — 06_tesis_y_citas_asesoria.sql
-- =============================================================================
-- Ejecuta este script en el SQL Editor de Supabase para habilitar:
-- 1. Políticas seguras de Storage en el bucket 'documentos' (solo profesor/admin
--    puede eliminar; el alumno solo sube en su carpeta).
-- 2. Estado compartido (estado_compartido_posgrado) protegiendo las claves
--    'kpis_%' exclusivamente para el Coordinador.
-- 3. Tabla formal citas_asesoria con RLS restringido a los participantes y admin.
-- =============================================================================

-- Esquema y funciones auxiliares (idempotentes, por si 02_seguridad.sql aún no se ha ejecutado)
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.usuario_actual() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.usuarios where auth_uid = auth.uid() and activo
$$;

create or replace function private.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.administrativos where usuario_id = private.usuario_actual())
$$;

create or replace function private.es_coordinador() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.administrativos
    where usuario_id = private.usuario_actual() and puesto = 'coordinador'
  )
$$;

create or replace function private.es_profesor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profesores p
    where p.usuario_id = private.usuario_actual()
  );
$$;

-- -----------------------------------------------------------------------------
-- 1. POLÍTICAS DE STORAGE EN BUCKET 'documentos'
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos', 'documentos', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false;

drop policy if exists storage_posgrado_ver_todos on storage.objects;
create policy storage_posgrado_ver_todos on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documentos'
    and (
      (storage.foldername(name))[1] = private.usuario_actual()::text
      or private.es_admin()
      or private.es_profesor()
    )
  );

drop policy if exists storage_posgrado_subir_todos on storage.objects;
create policy storage_posgrado_subir_todos on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documentos'
    and (
      (storage.foldername(name))[1] = private.usuario_actual()::text
      or private.es_admin()
      or private.es_profesor()
    )
  );

drop policy if exists storage_posgrado_actualizar_todos on storage.objects;
create policy storage_posgrado_actualizar_todos on storage.objects
  for update to authenticated
  using (
    bucket_id = 'documentos'
    and (private.es_admin() or private.es_profesor())
  )
  with check (
    bucket_id = 'documentos'
    and (private.es_admin() or private.es_profesor())
  );

drop policy if exists storage_posgrado_eliminar_prof_admin on storage.objects;
create policy storage_posgrado_eliminar_prof_admin on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'documentos'
    and (private.es_admin() or private.es_profesor())
  );

-- -----------------------------------------------------------------------------
-- 2. TABLA DE SINCRONIZACIÓN ENTRE DISPOSITIVOS (EXPEDIENTE, TESIS Y CITAS)
--    Las claves 'kpis_%' quedan restringidas exclusivamente al Coordinador.
-- -----------------------------------------------------------------------------
create table if not exists public.estado_compartido_posgrado (
  clave          text primary key,
  datos          jsonb not null default '[]'::jsonb,
  actualizado_en timestamptz not null default now()
);

alter table public.estado_compartido_posgrado enable row level security;
grant select, insert, update, delete on public.estado_compartido_posgrado to authenticated;

drop policy if exists estado_compartido_lectura on public.estado_compartido_posgrado;
drop policy if exists estado_compartido_escritura on public.estado_compartido_posgrado;
drop policy if exists estado_compartido_kpis_coordinador on public.estado_compartido_posgrado;
drop policy if exists estado_compartido_general on public.estado_compartido_posgrado;

create policy estado_compartido_kpis_coordinador on public.estado_compartido_posgrado
  for all to authenticated
  using (clave like 'kpis_%' and private.es_coordinador())
  with check (clave like 'kpis_%' and private.es_coordinador());

create policy estado_compartido_general on public.estado_compartido_posgrado
  for all to authenticated
  using (clave not like 'kpis_%')
  with check (clave not like 'kpis_%');

-- -----------------------------------------------------------------------------
-- 3. TABLA FORMAL DE CITAS DE ASESORÍA DE TESIS (ALUMNO ↔ ASESOR)
-- -----------------------------------------------------------------------------
create table if not exists public.citas_asesoria (
  id                  uuid primary key default gen_random_uuid(),
  alumno_id           uuid references public.alumnos(usuario_id) on delete cascade,
  asesor_id           uuid references public.profesores(usuario_id) on delete cascade,
  fecha_hora_cita     timestamptz not null,
  modalidad           text not null default 'Presencial · Cubículo de Asesoría',
  motivo              text not null,
  solicitada_por      text not null check (solicitada_por in ('alumno', 'asesor')),
  estatus             text not null default 'pendiente'
                      check (estatus in (
                        'pendiente',
                        'confirmada',
                        'rechazada',
                        'cancelada',
                        'asistieron',
                        'no_se_vieron'
                      )),
  motivo_rechazo      text,
  rechazada_por       text,
  motivo_cancelacion  text,
  cancelada_por       text,
  check_asistencia    boolean not null default false,
  check_marcado_en    timestamptz,
  reprogramada_de_id  uuid references public.citas_asesoria(id) on delete set null,
  creado_en           timestamptz not null default now(),
  actualizado_en      timestamptz not null default now()
);

alter table public.citas_asesoria enable row level security;
grant select, insert, update, delete on public.citas_asesoria to authenticated;

drop policy if exists citas_acceso_autenticados on public.citas_asesoria;
drop policy if exists citas_ver_participantes on public.citas_asesoria;
drop policy if exists citas_gestion_participantes on public.citas_asesoria;
drop policy if exists citas_eliminar_admin on public.citas_asesoria;

create policy citas_ver_participantes on public.citas_asesoria
  for select to authenticated
  using (
    alumno_id = private.usuario_actual()
    or asesor_id = private.usuario_actual()
    or private.es_admin()
  );

create policy citas_gestion_participantes on public.citas_asesoria
  for insert to authenticated
  with check (
    alumno_id = private.usuario_actual()
    or asesor_id = private.usuario_actual()
    or private.es_admin()
  );

drop policy if exists citas_actualizar_participantes on public.citas_asesoria;
create policy citas_actualizar_participantes on public.citas_asesoria
  for update to authenticated
  using (
    alumno_id = private.usuario_actual()
    or asesor_id = private.usuario_actual()
    or private.es_admin()
  )
  with check (
    alumno_id = private.usuario_actual()
    or asesor_id = private.usuario_actual()
    or private.es_admin()
  );

create policy citas_eliminar_admin on public.citas_asesoria
  for delete to authenticated
  using (private.es_admin());
