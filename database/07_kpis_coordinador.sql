-- =============================================================================
-- Evaluación de Posgrados — 07_kpis_coordinador.sql
-- =============================================================================
-- 1. Crea la tabla public.indicadores_docente para registrar indicadores del NAB
--    (redes, convocatorias, SNI actual/anterior, artículos).
-- 2. Activa seguridad estricta (RLS) para que ÚNICAMENTE el Coordinador
--    (private.es_coordinador()) pueda ver y gestionar el avance de los KPIs.
-- 3. Crea la vista v_avance_kpis_coordinador con cálculo en tiempo real.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABLA DE INDICADORES POR DOCENTE (IND-02, IND-03, IND-06, IND-08)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.indicadores_docente (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profesor_id              UUID NOT NULL UNIQUE REFERENCES public.profesores(usuario_id) ON DELETE CASCADE,
  en_redes_investigacion   BOOLEAN NOT NULL DEFAULT false,
  participa_convocatoria   BOOLEAN NOT NULL DEFAULT false,
  es_sni                   BOOLEAN NOT NULL DEFAULT false,
  era_sni_periodo_anterior BOOLEAN NOT NULL DEFAULT false,
  articulos_publicados     INT NOT NULL DEFAULT 0 CHECK (articulos_publicados >= 0),
  actualizado_en           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. PERMISOS Y RLS ESTRICTO: SOLO COORDINADOR (NADIE MÁS)
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.indicadores_posgrado          FROM anon, authenticated;
REVOKE ALL ON public.indicadores_expediente_alumno FROM anon, authenticated;
REVOKE ALL ON public.indicadores_docente           FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.indicadores_posgrado          TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.indicadores_expediente_alumno TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.indicadores_docente           TO authenticated;
GRANT SELECT ON public.programas_posgrado TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.proceso_titulacion TO authenticated;

ALTER TABLE public.indicadores_posgrado          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indicadores_expediente_alumno ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indicadores_docente           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.programas_posgrado            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proceso_titulacion            ENABLE ROW LEVEL SECURITY;

-- Solo el coordinador puede ver y modificar la tabla de KPIs institucionales
DROP POLICY IF EXISTS kpis_posgrado_solo_coordinador ON public.indicadores_posgrado;
CREATE POLICY kpis_posgrado_solo_coordinador ON public.indicadores_posgrado
  FOR ALL TO authenticated
  USING (private.es_coordinador())
  WITH CHECK (private.es_coordinador());

-- Solo el coordinador puede ver y gestionar el avance de KPIs por alumno
DROP POLICY IF EXISTS kpis_alumnos_solo_coordinador ON public.indicadores_expediente_alumno;
CREATE POLICY kpis_alumnos_solo_coordinador ON public.indicadores_expediente_alumno
  FOR ALL TO authenticated
  USING (private.es_coordinador())
  WITH CHECK (private.es_coordinador());

-- Solo el coordinador puede ver y gestionar el avance de KPIs por docente
DROP POLICY IF EXISTS kpis_docentes_solo_coordinador ON public.indicadores_docente;
CREATE POLICY kpis_docentes_solo_coordinador ON public.indicadores_docente
  FOR ALL TO authenticated
  USING (private.es_coordinador())
  WITH CHECK (private.es_coordinador());

-- Programas de posgrado visibles para usuarios autenticados, editables solo por coordinador
DROP POLICY IF EXISTS programas_posgrado_ver ON public.programas_posgrado;
CREATE POLICY programas_posgrado_ver ON public.programas_posgrado
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS programas_posgrado_coordinador ON public.programas_posgrado;
CREATE POLICY programas_posgrado_coordinador ON public.programas_posgrado
  FOR ALL TO authenticated
  USING (private.es_coordinador())
  WITH CHECK (private.es_coordinador());

-- Proceso de titulación: lectura para el alumno dueño y administrativos, edición para admin/coordinador
DROP POLICY IF EXISTS titulacion_ver ON public.proceso_titulacion;
CREATE POLICY titulacion_ver ON public.proceso_titulacion
  FOR SELECT TO authenticated
  USING (alumno_id = private.usuario_actual() OR private.es_admin());

DROP POLICY IF EXISTS titulacion_admin ON public.proceso_titulacion;
CREATE POLICY titulacion_admin ON public.proceso_titulacion
  FOR ALL TO authenticated
  USING (private.es_admin())
  WITH CHECK (private.es_admin());

-- -----------------------------------------------------------------------------
-- 3. VISTA DE AVANCE DE KPIs EN TIEMPO REAL (RESPETA RLS: SOLO COORDINADOR)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_avance_kpis_coordinador
WITH (security_invoker = true) AS
WITH base_alumnos AS (
  SELECT
    COUNT(a.usuario_id)::int                                                             AS total_alumnos,
    COUNT(*) FILTER (WHERE COALESCE(ie.tiene_beca_secihti, false))::int                  AS alumnos_con_beca,
    COUNT(*) FILTER (WHERE COALESCE(ie.participa_convocatoria_inv, false))::int          AS alumnos_convocatoria,
    COUNT(*) FILTER (WHERE COALESCE(ie.participa_proyecto_investigacion, false))::int    AS alumnos_proyecto,
    COUNT(*) FILTER (WHERE COALESCE(ie.proyecto_financiado, false))::int                 AS proyectos_financiados,
    COUNT(*) FILTER (WHERE COALESCE(ie.enfoque_sustentable_inclusion, false))::int       AS proyectos_sustentables,
    COUNT(*) FILTER (WHERE COALESCE(ie.realizo_intercambio_academico, false))::int       AS alumnos_movilidad,
    COALESCE(SUM(COALESCE(ie.articulos_publicados, 0)), 0)::int                          AS articulos_alumnos,
    COUNT(*) FILTER (WHERE pt.estatus_titulacion = 'titulado')::int                      AS alumnos_titulados
  FROM public.alumnos a
  LEFT JOIN public.indicadores_expediente_alumno ie ON ie.alumno_id = a.usuario_id
  LEFT JOIN public.proceso_titulacion pt            ON pt.alumno_id = a.usuario_id
),
base_docentes AS (
  SELECT
    COUNT(p.usuario_id)::int                                                             AS total_docentes,
    COUNT(*) FILTER (WHERE COALESCE(id.en_redes_investigacion, false))::int              AS docentes_redes,
    COUNT(*) FILTER (WHERE COALESCE(id.participa_convocatoria, false))::int              AS docentes_convocatoria,
    COUNT(*) FILTER (WHERE COALESCE(id.es_sni, false))::int                              AS docentes_sni,
    COUNT(*) FILTER (WHERE COALESCE(id.era_sni_periodo_anterior, false))::int            AS docentes_sni_anterior,
    COALESCE(SUM(COALESCE(id.articulos_publicados, 0)), 0)::int                          AS articulos_docentes
  FROM public.profesores p
  LEFT JOIN public.indicadores_docente id ON id.profesor_id = p.usuario_id
),
base_programas AS (
  SELECT
    COUNT(*)::int                                                                        AS total_programas,
    COUNT(*) FILTER (WHERE activo)::int                                                  AS programas_activos
  FROM public.programas_posgrado
)
SELECT
  a.*,
  d.*,
  pr.*,
  CASE WHEN a.total_alumnos > 0
       THEN ROUND((a.alumnos_con_beca::numeric / a.total_alumnos) * 100, 1)
       ELSE 0 END AS pct_becas,
  CASE WHEN a.total_alumnos > 0
       THEN ROUND((a.alumnos_titulados::numeric / a.total_alumnos) * 100, 1)
       ELSE 0 END AS pct_eficiencia_terminal
FROM base_alumnos a
CROSS JOIN base_docentes d
CROSS JOIN base_programas pr;
