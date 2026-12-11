import { supabase } from "./supabase.js";

const STORAGE_KEY_KPIS = "posgrados_kpis_coordinador_v1";
const CLAVE_REMOTA_KPIS = "kpis_coordinador_v1";

function redondearPorcentaje(numerador, denominador) {
  if (!denominador || denominador <= 0) return 0;
  const raw = (numerador / denominador) * 100;
  return Number(raw.toFixed(1));
}

function leerRespaldoLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_KPIS);
    if (!raw) return { alumnosMap: {}, docentesMap: {} };
    const parsed = JSON.parse(raw);
    return {
      alumnosMap: parsed?.alumnosMap || {},
      docentesMap: parsed?.docentesMap || {},
    };
  } catch {
    return { alumnosMap: {}, docentesMap: {} };
  }
}

function guardarRespaldoLocal(respaldo) {
  try {
    localStorage.setItem(STORAGE_KEY_KPIS, JSON.stringify(respaldo));
  } catch {
    // Ignorar errores de cuota de almacenamiento local
  }
}

async function leerRespaldoRemotoCompartido() {
  try {
    const { data, error } = await supabase
      .from("estado_compartido_posgrado")
      .select("datos")
      .eq("clave", CLAVE_REMOTA_KPIS)
      .maybeSingle();

    if (!error && data?.datos && typeof data.datos === "object") {
      const normalizado = {
        alumnosMap: data.datos.alumnosMap || {},
        docentesMap: data.datos.docentesMap || {},
      };
      guardarRespaldoLocal(normalizado);
      return normalizado;
    }
  } catch {
    // Si la tabla opcional no existe, usamos el respaldo local
  }
  return leerRespaldoLocal();
}

async function guardarRespaldoRemotoCompartido(respaldo) {
  guardarRespaldoLocal(respaldo);
  try {
    await supabase.from("estado_compartido_posgrado").upsert(
      {
        clave: CLAVE_REMOTA_KPIS,
        datos: respaldo,
        actualizado_en: new Date().toISOString(),
      },
      { onConflict: "clave" }
    );
  } catch {
    // Si la tabla opcional no existe, el estado local y las tablas principales conservan el cambio
  }
}

/**
 * Carga la población real registrada en Supabase (alumnos, docentes, programas)
 * y sus banderas de KPIs desde las tablas de indicadores (con respaldo sincronizado).
 */
export async function cargarDatosBaseKpis() {
  const respaldo = await leerRespaldoRemotoCompartido();

  // 1. Alumnos registrados (tabla alumnos + usuarios)
  let alumnos = [];
  try {
    const { data: rowsAlumnos, error: errAlu } = await supabase
      .from("alumnos")
      .select(
        `usuario_id, estatus, numero_aspirante, numero_control,
         usuario:usuarios!alumnos_usuario_id_tipo_fkey (id, nombre, apellido_paterno, apellido_materno, correo, activo)`
      );

    let listaBase = rowsAlumnos;
    if (errAlu || !rowsAlumnos) {
      // Fallback si el nombre de la FK difiere: consultamos usuarios tipo='alumno' + alumnos por separado
      const [{ data: uAlu }, { data: aRows }] = await Promise.all([
        supabase
          .from("usuarios")
          .select("id, nombre, apellido_paterno, apellido_materno, correo, activo")
          .eq("tipo", "alumno")
          .order("apellido_paterno", { ascending: true }),
        supabase
          .from("alumnos")
          .select("usuario_id, estatus, numero_aspirante, numero_control"),
      ]);

      const mapaA = Object.fromEntries((aRows || []).map((a) => [a.usuario_id, a]));
      listaBase = (uAlu || []).map((u) => ({
        usuario_id: u.id,
        estatus: mapaA[u.id]?.estatus || "aspirante",
        numero_aspirante: mapaA[u.id]?.numero_aspirante || null,
        numero_control: mapaA[u.id]?.numero_control || null,
        usuario: u,
      }));
    }

    // Consultar indicadores_expediente_alumno y proceso_titulacion si existen
    const [{ data: rowsIndAlu }, { data: rowsTit }] = await Promise.all([
      supabase.from("indicadores_expediente_alumno").select("*").then((r) => (r.error ? { data: [] } : r)),
      supabase
        .from("proceso_titulacion")
        .select("alumno_id, estatus_titulacion")
        .then((r) => (r.error ? { data: [] } : r)),
    ]);

    const indAluMap = Object.fromEntries((rowsIndAlu || []).map((r) => [r.alumno_id, r]));
    const titMap = Object.fromEntries((rowsTit || []).map((r) => [r.alumno_id, r]));

    alumnos = (listaBase || []).map((row) => {
      const u = Array.isArray(row.usuario) ? row.usuario[0] : row.usuario;
      const uid = row.usuario_id;
      const indDb = indAluMap[uid] || {};
      const indBackup = respaldo.alumnosMap[uid] || {};
      const titDb = titMap[uid];

      const nombreCompleto = [u?.nombre, u?.apellido_paterno, u?.apellido_materno]
        .filter(Boolean)
        .join(" ");

      const tieneBeca =
        indDb.tiene_beca_secihti ?? indBackup.tiene_beca_secihti ?? false;
      const enProyecto =
        indDb.participa_proyecto_investigacion ??
        indBackup.participa_proyecto_investigacion ??
        false;
      const proyectoFinanciado =
        indDb.proyecto_financiado ?? indBackup.proyecto_financiado ?? false;
      const enfoqueSustentable =
        indDb.enfoque_sustentable_inclusion ??
        indBackup.enfoque_sustentable_inclusion ??
        false;
      const enConvocatoria =
        indDb.participa_convocatoria_inv ?? indBackup.participa_convocatoria_inv ?? false;
      const enMovilidad =
        indDb.realizo_intercambio_academico ??
        indBackup.realizo_intercambio_academico ??
        false;
      const articulos = Number(
        indDb.articulos_publicados ?? indBackup.articulos_publicados ?? 0
      );
      const titulado =
        titDb?.estatus_titulacion === "titulado" || Boolean(indBackup.titulado);

      return {
        id: uid,
        nombre: nombreCompleto || u?.correo || "Alumno registrado",
        correo: u?.correo || "",
        estatus: row.estatus || "aspirante",
        matricula: row.numero_control || row.numero_aspirante || "—",
        tiene_beca_secihti: Boolean(tieneBeca),
        participa_proyecto_investigacion: Boolean(enProyecto),
        proyecto_financiado: Boolean(proyectoFinanciado),
        enfoque_sustentable_inclusion: Boolean(enfoqueSustentable),
        participa_convocatoria_inv: Boolean(enConvocatoria),
        realizo_intercambio_academico: Boolean(enMovilidad),
        articulos_publicados: isNaN(articulos) ? 0 : Math.max(0, articulos),
        titulado: Boolean(titulado),
      };
    });
  } catch {
    alumnos = [];
  }

  // 2. Docentes registrados (tabla profesores + usuarios)
  let docentes = [];
  try {
    const [{ data: uProf }, { data: rowsIndDoc }] = await Promise.all([
      supabase
        .from("usuarios")
        .select("id, nombre, apellido_paterno, apellido_materno, correo, activo")
        .eq("tipo", "profesor")
        .order("apellido_paterno", { ascending: true }),
      supabase
        .from("indicadores_docente")
        .select("*")
        .then((r) => (r.error ? { data: [] } : r)),
    ]);

    const indDocMap = Object.fromEntries((rowsIndDoc || []).map((r) => [r.profesor_id, r]));

    docentes = (uProf || []).map((u) => {
      const indDb = indDocMap[u.id] || {};
      const indBackup = respaldo.docentesMap[u.id] || {};
      const nombreCompleto = [u.nombre, u.apellido_paterno, u.apellido_materno]
        .filter(Boolean)
        .join(" ");

      const articulos = Number(
        indDb.articulos_publicados ?? indBackup.articulos_publicados ?? 0
      );

      return {
        id: u.id,
        nombre: nombreCompleto || u.correo || "Docente registrado",
        correo: u.correo || "",
        en_redes_investigacion: Boolean(
          indDb.en_redes_investigacion ?? indBackup.en_redes_investigacion ?? false
        ),
        participa_convocatoria: Boolean(
          indDb.participa_convocatoria ?? indBackup.participa_convocatoria ?? false
        ),
        es_sni: Boolean(indDb.es_sni ?? indBackup.es_sni ?? false),
        era_sni_periodo_anterior: Boolean(
          indDb.era_sni_periodo_anterior ?? indBackup.era_sni_periodo_anterior ?? false
        ),
        articulos_publicados: isNaN(articulos) ? 0 : Math.max(0, articulos),
      };
    });
  } catch {
    docentes = [];
  }

  // 3. Programas de posgrado registrados (programas_posgrado o posgrados)
  let programas = [];
  try {
    const { data: progA, error: errProgA } = await supabase
      .from("programas_posgrado")
      .select("id, clave, nombre, activo");

    if (!errProgA && Array.isArray(progA) && progA.length > 0) {
      programas = progA;
    } else {
      const { data: progB } = await supabase
        .from("posgrados")
        .select("id, clave, nombre, activo");
      programas = progB || [];
    }
  } catch {
    programas = [];
  }

  return {
    alumnos,
    docentes,
    programas,
    actualizadoEn: new Date().toISOString(),
  };
}

/**
 * Actualiza los indicadores de un alumno y los guarda en Supabase + respaldo compartido.
 */
export async function guardarIndicadorAlumno(alumnoActualizado) {
  const { id } = alumnoActualizado;

  // 1) Actualizar respaldo compartido (funciona inmediato entre PCs)
  const respaldo = await leerRespaldoRemotoCompartido();
  respaldo.alumnosMap[id] = {
    tiene_beca_secihti: Boolean(alumnoActualizado.tiene_beca_secihti),
    participa_proyecto_investigacion: Boolean(alumnoActualizado.participa_proyecto_investigacion),
    proyecto_financiado: Boolean(alumnoActualizado.proyecto_financiado),
    enfoque_sustentable_inclusion: Boolean(alumnoActualizado.enfoque_sustentable_inclusion),
    participa_convocatoria_inv: Boolean(alumnoActualizado.participa_convocatoria_inv),
    realizo_intercambio_academico: Boolean(alumnoActualizado.realizo_intercambio_academico),
    articulos_publicados: Number(alumnoActualizado.articulos_publicados) || 0,
    titulado: Boolean(alumnoActualizado.titulado),
  };
  await guardarRespaldoRemotoCompartido(respaldo);

  // 2) Persistir en la tabla formal indicadores_expediente_alumno
  try {
    await supabase.from("indicadores_expediente_alumno").upsert(
      {
        alumno_id: id,
        tiene_beca_secihti: Boolean(alumnoActualizado.tiene_beca_secihti),
        participa_proyecto_investigacion: Boolean(
          alumnoActualizado.participa_proyecto_investigacion
        ),
        proyecto_financiado: Boolean(alumnoActualizado.proyecto_financiado),
        enfoque_sustentable_inclusion: Boolean(alumnoActualizado.enfoque_sustentable_inclusion),
        participa_convocatoria_inv: Boolean(alumnoActualizado.participa_convocatoria_inv),
        realizo_intercambio_academico: Boolean(alumnoActualizado.realizo_intercambio_academico),
        articulos_publicados: Number(alumnoActualizado.articulos_publicados) || 0,
        actualizado_en: new Date().toISOString(),
      },
      { onConflict: "alumno_id" }
    );
  } catch {
    // Respaldo ya guardado
  }

  // 3) Sincronizar estatus de titulación en proceso_titulacion
  try {
    await supabase.from("proceso_titulacion").upsert(
      {
        alumno_id: id,
        estatus_titulacion: alumnoActualizado.titulado ? "titulado" : "en_proceso",
        actualizado_en: new Date().toISOString(),
      },
      { onConflict: "alumno_id" }
    );
  } catch {
    // Respaldo ya guardado
  }
}

/**
 * Actualiza los indicadores de un docente y los guarda en Supabase + respaldo compartido.
 */
export async function guardarIndicadorDocente(docenteActualizado) {
  const { id } = docenteActualizado;

  const respaldo = await leerRespaldoRemotoCompartido();
  respaldo.docentesMap[id] = {
    en_redes_investigacion: Boolean(docenteActualizado.en_redes_investigacion),
    participa_convocatoria: Boolean(docenteActualizado.participa_convocatoria),
    es_sni: Boolean(docenteActualizado.es_sni),
    era_sni_periodo_anterior: Boolean(docenteActualizado.era_sni_periodo_anterior),
    articulos_publicados: Number(docenteActualizado.articulos_publicados) || 0,
  };
  await guardarRespaldoRemotoCompartido(respaldo);

  try {
    await supabase.from("indicadores_docente").upsert(
      {
        profesor_id: id,
        en_redes_investigacion: Boolean(docenteActualizado.en_redes_investigacion),
        participa_convocatoria: Boolean(docenteActualizado.participa_convocatoria),
        es_sni: Boolean(docenteActualizado.es_sni),
        era_sni_periodo_anterior: Boolean(docenteActualizado.era_sni_periodo_anterior),
        articulos_publicados: Number(docenteActualizado.articulos_publicados) || 0,
        actualizado_en: new Date().toISOString(),
      },
      { onConflict: "profesor_id" }
    );
  } catch {
    // Respaldo ya guardado
  }
}

/**
 * Calcula automáticamente el porcentaje real y conteo exacto de los 11 KPIs
 * a partir de los alumnos, docentes y programas registrados.
 */
export function calcularAvanceKpis({ alumnos = [], docentes = [], programas = [] }) {
  const totalAlumnos = alumnos.length;
  const totalDocentes = docentes.length;
  const totalProgramas = programas.length;

  // Conteos reales de alumnos
  const alumnosConBeca = alumnos.filter((a) => a.tiene_beca_secihti).length;
  const alumnosEnConvocatoria = alumnos.filter((a) => a.participa_convocatoria_inv).length;
  const alumnosEnProyecto = alumnos.filter((a) => a.participa_proyecto_investigacion).length;
  const alumnosEnMovilidad = alumnos.filter((a) => a.realizo_intercambio_academico).length;
  const alumnosTitulados = alumnos.filter((a) => a.titulado).length;

  // Conteos de proyectos (basados en los proyectos de investigación registrados en alumnos)
  const proyectosRegistrados = alumnos.filter(
    (a) =>
      a.participa_proyecto_investigacion ||
      a.proyecto_financiado ||
      a.enfoque_sustentable_inclusion
  ).length;
  const proyectosFinanciados = alumnos.filter((a) => a.proyecto_financiado).length;
  const proyectosSustentables = alumnos.filter((a) => a.enfoque_sustentable_inclusion).length;
  const baseProyectos = proyectosRegistrados > 0 ? proyectosRegistrados : totalAlumnos;

  // Conteos reales de docentes
  const docentesEnRedes = docentes.filter((d) => d.en_redes_investigacion).length;
  const docentesEnConvocatoria = docentes.filter((d) => d.participa_convocatoria).length;
  const docentesSNI = docentes.filter((d) => d.es_sni).length;
  const docentesSNIAnterior = docentes.filter((d) => d.era_sni_periodo_anterior).length;

  // Variación SNI respecto al periodo anterior
  let variacionSNITexto = "Sin registro previo";
  if (docentesSNIAnterior > 0) {
    const varPct = Number(
      (((docentesSNI - docentesSNIAnterior) / docentesSNIAnterior) * 100).toFixed(1)
    );
    variacionSNITexto = `${varPct >= 0 ? "+" : ""}${varPct}% vs. periodo anterior`;
  } else if (docentesSNI > 0) {
    variacionSNITexto = `+${docentesSNI} nuevos en SNI`;
  }

  // Productividad (artículos)
  const articulosAlumnos = alumnos.reduce((acc, a) => acc + (Number(a.articulos_publicados) || 0), 0);
  const articulosDocentes = docentes.reduce(
    (acc, d) => acc + (Number(d.articulos_publicados) || 0),
    0
  );
  const totalArticulos = articulosAlumnos + articulosDocentes;
  const metaArticulos =
    totalDocentes > 0 ? Math.max(1, Math.ceil(totalDocentes * 1.5)) : Math.max(1, totalAlumnos);

  // Programas
  const programasActivos = programas.filter((p) => p.activo !== false).length;

  // Porcentajes reales
  const pctProyectosFinanciados = redondearPorcentaje(proyectosFinanciados, baseProyectos);
  const pctDocentesRedes = redondearPorcentaje(docentesEnRedes, totalDocentes);
  const pctDocentesConv = redondearPorcentaje(docentesEnConvocatoria, totalDocentes);
  const pctAlumnosConv = redondearPorcentaje(alumnosEnConvocatoria, totalAlumnos);
  const pctBecas = redondearPorcentaje(alumnosConBeca, totalAlumnos);
  const pctSNI = redondearPorcentaje(docentesSNI, totalDocentes);
  const pctAlumnosProyecto = redondearPorcentaje(alumnosEnProyecto, totalAlumnos);
  const pctArticulos =
    totalDocentes > 0 || totalAlumnos > 0
      ? redondearPorcentaje(totalArticulos, metaArticulos)
      : 0;
  const pctMovilidad = redondearPorcentaje(alumnosEnMovilidad, totalAlumnos);
  const pctSustentabilidad = redondearPorcentaje(proyectosSustentables, baseProyectos);
  const pctProgramas = redondearPorcentaje(programasActivos, totalProgramas);
  const pctEficienciaTerminal = redondearPorcentaje(alumnosTitulados, totalAlumnos);

  const metricas = [
    {
      codigo: "IND-01",
      dimension: "Investigación",
      indicador: "Proyectos de investigación científica y tecnológica financiados",
      baseTexto:
        proyectosRegistrados > 0
          ? "Base: Proyectos de investigación registrados"
          : "Base: Alumnos registrados",
      numerador: proyectosFinanciados,
      denominador: baseProyectos,
      conteoTexto: `${proyectosFinanciados} de ${baseProyectos} proyectos`,
      porcentaje: pctProyectosFinanciados,
      porcentajeBarra: Math.min(100, pctProyectosFinanciados),
      metaTexto: "Meta institucional: ≥ 75%",
      cumpleMeta: pctProyectosFinanciados >= 75,
    },
    {
      codigo: "IND-02",
      dimension: "Investigación",
      indicador: "Académicos que participan en redes de investigación",
      baseTexto: "Base: Docentes registrados en el NAB",
      numerador: docentesEnRedes,
      denominador: totalDocentes,
      conteoTexto: `${docentesEnRedes} de ${totalDocentes} docentes`,
      porcentaje: pctDocentesRedes,
      porcentajeBarra: Math.min(100, pctDocentesRedes),
      metaTexto: "Meta institucional: ≥ 80% del NAB",
      cumpleMeta: pctDocentesRedes >= 80,
    },
    {
      codigo: "IND-03",
      dimension: "Investigación",
      indicador: "Académicos participantes en convocatorias de investigación",
      baseTexto: "Base: Docentes registrados en el NAB",
      numerador: docentesEnConvocatoria,
      denominador: totalDocentes,
      conteoTexto: `${docentesEnConvocatoria} de ${totalDocentes} docentes`,
      porcentaje: pctDocentesConv,
      porcentajeBarra: Math.min(100, pctDocentesConv),
      metaTexto: "Meta institucional: 100% del NAB",
      cumpleMeta: pctDocentesConv >= 100,
    },
    {
      codigo: "IND-04",
      dimension: "Estudiantes",
      indicador: "Estudiantes participantes en convocatorias científicas",
      baseTexto: "Base: Alumnos registrados",
      numerador: alumnosEnConvocatoria,
      denominador: totalAlumnos,
      conteoTexto: `${alumnosEnConvocatoria} de ${totalAlumnos} alumnos`,
      porcentaje: pctAlumnosConv,
      porcentajeBarra: Math.min(100, pctAlumnosConv),
      metaTexto: "Meta institucional: ≥ 75% de matrícula",
      cumpleMeta: pctAlumnosConv >= 75,
    },
    {
      codigo: "IND-05",
      dimension: "Becas",
      indicador: "Estudiantes beneficiados con beca de posgrado",
      baseTexto: "Base: Alumnos registrados",
      numerador: alumnosConBeca,
      denominador: totalAlumnos,
      conteoTexto: `${alumnosConBeca} de ${totalAlumnos} alumnos`,
      porcentaje: pctBecas,
      porcentajeBarra: Math.min(100, pctBecas),
      metaTexto: "Meta institucional: ≥ 90% de cobertura",
      cumpleMeta: pctBecas >= 90,
    },
    {
      codigo: "IND-06",
      dimension: "Planta Docente",
      indicador: "Académicos registrados en el SNI (cobertura y variación)",
      baseTexto: variacionSNITexto,
      numerador: docentesSNI,
      denominador: totalDocentes,
      conteoTexto: `${docentesSNI} de ${totalDocentes} docentes`,
      porcentaje: pctSNI,
      porcentajeBarra: Math.min(100, pctSNI),
      metaTexto: "Meta: Variación ≥ 0%",
      cumpleMeta: docentesSNI >= docentesSNIAnterior && docentesSNI > 0,
    },
    {
      codigo: "IND-07",
      dimension: "Estudiantes",
      indicador: "Estudiantes incorporados en proyectos de investigación",
      baseTexto: "Base: Alumnos registrados",
      numerador: alumnosEnProyecto,
      denominador: totalAlumnos,
      conteoTexto: `${alumnosEnProyecto} de ${totalAlumnos} alumnos`,
      porcentaje: pctAlumnosProyecto,
      porcentajeBarra: Math.min(100, pctAlumnosProyecto),
      metaTexto: "Meta institucional: 100% de matrícula",
      cumpleMeta: pctAlumnosProyecto >= 100,
    },
    {
      codigo: "IND-08",
      dimension: "Productividad",
      indicador: "Artículos publicados en revistas indexadas",
      baseTexto: `Meta anual calculada: ${metaArticulos} artículos (1.5 por docente)`,
      numerador: totalArticulos,
      denominador: metaArticulos,
      conteoTexto: `${totalArticulos} de ${metaArticulos} artículos`,
      porcentaje: pctArticulos,
      porcentajeBarra: Math.min(100, pctArticulos),
      metaTexto: "Meta: ≥ 1.5 artículos por docente",
      cumpleMeta: pctArticulos >= 100,
    },
    {
      codigo: "IND-09",
      dimension: "Movilidad",
      indicador: "Estudiantes en programas de intercambio o estancia",
      baseTexto: "Base: Alumnos registrados",
      numerador: alumnosEnMovilidad,
      denominador: totalAlumnos,
      conteoTexto: `${alumnosEnMovilidad} de ${totalAlumnos} alumnos`,
      porcentaje: pctMovilidad,
      porcentajeBarra: Math.min(100, pctMovilidad),
      metaTexto: "Meta institucional: ≥ 20% por cohorte",
      cumpleMeta: pctMovilidad >= 20,
    },
    {
      codigo: "IND-10",
      dimension: "Sustentabilidad",
      indicador: "Proyectos con enfoque en inclusión y sustentabilidad",
      baseTexto:
        proyectosRegistrados > 0
          ? "Base: Proyectos de investigación registrados"
          : "Base: Alumnos registrados",
      numerador: proyectosSustentables,
      denominador: baseProyectos,
      conteoTexto: `${proyectosSustentables} de ${baseProyectos} proyectos`,
      porcentaje: pctSustentabilidad,
      porcentajeBarra: Math.min(100, pctSustentabilidad),
      metaTexto: "Meta institucional: ≥ 60%",
      cumpleMeta: pctSustentabilidad >= 60,
    },
    {
      codigo: "IND-11",
      dimension: "Oferta Educativa",
      indicador: "Programas de posgrado activos",
      baseTexto: "Base: Programas registrados en catálogo",
      numerador: programasActivos,
      denominador: totalProgramas,
      conteoTexto: `${programasActivos} de ${totalProgramas} programas`,
      porcentaje: pctProgramas,
      porcentajeBarra: Math.min(100, pctProgramas),
      metaTexto: "Meta institucional: 100% activos",
      cumpleMeta: totalProgramas > 0 && pctProgramas >= 100,
    },
  ];

  const promedioAvanceGlobal = Number(
    (
      metricas.reduce((acc, m) => acc + Math.min(100, m.porcentaje), 0) / metricas.length
    ).toFixed(1)
  );

  return {
    metricas,
    resumen: {
      totalAlumnos,
      alumnosConBeca,
      pctBecas,
      alumnosTitulados,
      pctEficienciaTerminal,
      totalDocentes,
      docentesSNI,
      pctSNI,
      variacionSNITexto,
      totalProgramas,
      programasActivos,
      pctProgramas,
      promedioAvanceGlobal,
    },
  };
}
