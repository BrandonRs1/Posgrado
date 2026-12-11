import { useState, useEffect, useMemo } from "react";
import { Navigate } from "react-router-dom";
import {
  Download,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
  BarChart3,
  Users,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext.jsx";
import { esCoordinador } from "../lib/permisos.js";
import {
  cargarDatosBaseKpis,
  calcularAvanceKpis,
  guardarIndicadorAlumno,
  guardarIndicadorDocente,
} from "../lib/kpisCoordinador.js";

function exportarCsvKpis(metricas, resumen) {
  const encabezados = ["Clave", "Categoria", "Indicador", "Base", "Conteo", "Avance (%)", "Meta"];
  const filas = metricas.map((m) => [
    m.codigo,
    m.dimension,
    `"${m.indicador.replace(/"/g, '""')}"`,
    `"${m.baseTexto.replace(/"/g, '""')}"`,
    `"${m.conteoTexto}"`,
    `${m.porcentaje}%`,
    `"${m.metaTexto}"`,
  ]);

  const resumenLineas = [
    "",
    `"Alumnos registrados",${resumen.totalAlumnos}`,
    `"Alumnos con beca",${resumen.alumnosConBeca} (${resumen.pctBecas}%)`,
    `"Docentes registrados",${resumen.totalDocentes}`,
    `"Docentes en SNI",${resumen.docentesSNI} (${resumen.pctSNI}%)`,
    `"Programas activos",${resumen.programasActivos} de ${resumen.totalProgramas} (${resumen.pctProgramas}%)`,
  ];

  const contenido =
    "\uFEFF" +
    [encabezados.join(","), ...filas.map((f) => f.join(",")), ...resumenLineas].join("\n");

  const blob = new Blob([contenido], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `reporte_kpis_posgrados_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function Reportes() {
  const { perfil } = useAuth();
  const autorizado = esCoordinador(perfil);

  const [vistaActiva, setVistaActiva] = useState("tabla"); // 'tabla' | 'registro'
  const [filtroCategoria, setFiltroCategoria] = useState("todas");
  const [busqueda, setBusqueda] = useState("");
  const [cargando, setCargando] = useState(true);
  const [sincronizando, setSincronizando] = useState(false);

  const [datosBase, setDatosBase] = useState({
    alumnos: [],
    docentes: [],
    programas: [],
    actualizadoEn: null,
  });

  const cargarTodo = async (mostrarToast = false) => {
    if (!autorizado) return;
    setSincronizando(true);
    try {
      const resultado = await cargarDatosBaseKpis();
      setDatosBase(resultado);
      if (mostrarToast) {
        toast.success("Avance de KPIs actualizado con la base de datos.");
      }
    } catch {
      if (mostrarToast) {
        toast.error("No se pudieron actualizar los indicadores en este momento.");
      }
    } finally {
      setCargando(false);
      setSincronizando(false);
    }
  };

  useEffect(() => {
    if (!autorizado) return;
    cargarTodo(false);
  }, [autorizado]);

  const { metricas, resumen } = useMemo(() => calcularAvanceKpis(datosBase), [datosBase]);

  // Seguridad en interfaz: solo el coordinador puede acceder a esta pantalla
  if (!autorizado) {
    return <Navigate to="/" replace />;
  }

  const actualizarAlumno = async (alumnoId, campo, valor) => {
    const actual = datosBase.alumnos.find((a) => a.id === alumnoId);
    if (!actual) return;

    const registroActualizado = { ...actual, [campo]: valor };
    // Si marca proyecto financiado o enfoque sustentable, implica participación en proyecto
    if ((campo === "proyecto_financiado" || campo === "enfoque_sustentable_inclusion") && valor) {
      registroActualizado.participa_proyecto_investigacion = true;
    }
    // Si desmarca participación en proyecto, limpiamos banderas dependientes
    if (campo === "participa_proyecto_investigacion" && !valor) {
      registroActualizado.proyecto_financiado = false;
      registroActualizado.enfoque_sustentable_inclusion = false;
    }

    setDatosBase((prev) => ({
      ...prev,
      alumnos: prev.alumnos.map((a) => (a.id === alumnoId ? registroActualizado : a)),
      actualizadoEn: new Date().toISOString(),
    }));

    await guardarIndicadorAlumno(registroActualizado);
  };

  const actualizarDocente = async (docenteId, campo, valor) => {
    const actual = datosBase.docentes.find((d) => d.id === docenteId);
    if (!actual) return;

    const registroActualizado = { ...actual, [campo]: valor };

    setDatosBase((prev) => ({
      ...prev,
      docentes: prev.docentes.map((d) => (d.id === docenteId ? registroActualizado : d)),
      actualizadoEn: new Date().toISOString(),
    }));

    await guardarIndicadorDocente(registroActualizado);
  };

  const metricasFiltradas = metricas.filter((m) => {
    const coincideCat =
      filtroCategoria === "todas" ||
      (filtroCategoria === "estudiantes" &&
        ["Estudiantes", "Becas", "Movilidad"].includes(m.dimension)) ||
      (filtroCategoria === "investigacion" &&
        ["Investigación", "Productividad", "Sustentabilidad"].includes(m.dimension)) ||
      (filtroCategoria === "docentes" && m.dimension === "Planta Docente") ||
      (filtroCategoria === "oferta" && m.dimension === "Oferta Educativa");

    const q = busqueda.trim().toLowerCase();
    const coincideTexto =
      !q ||
      m.codigo.toLowerCase().includes(q) ||
      m.indicador.toLowerCase().includes(q) ||
      m.dimension.toLowerCase().includes(q);

    return coincideCat && coincideTexto;
  });

  const alumnosFiltrados = datosBase.alumnos.filter((a) => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return true;
    return (
      a.nombre.toLowerCase().includes(q) ||
      a.matricula.toLowerCase().includes(q) ||
      a.correo.toLowerCase().includes(q)
    );
  });

  return (
    <section className="modulo-seccion">
      <div className="modulo-header">
        <div className="modulo-header__info">
          <div className="kpi-exclusivo-badge">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Acceso exclusivo · Perfil de Coordinador</span>
          </div>
          <h1 className="pagina__titulo">Avance de KPIs e Indicadores</h1>
          <p className="pagina__desc">
            Cálculo automático en tiempo real a partir de los alumnos ({resumen.totalAlumnos}),
            docentes ({resumen.totalDocentes}) y programas ({resumen.totalProgramas}) registrados en
            el sistema.
          </p>
        </div>

        <div className="modulo-acciones">
          <button
            type="button"
            className="boton-secundario"
            onClick={() => cargarTodo(true)}
            disabled={sincronizando}
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>{sincronizando ? "Actualizando…" : "Actualizar"}</span>
          </button>
          <button
            type="button"
            className="boton-secundario"
            onClick={() => {
              exportarCsvKpis(metricas, resumen);
              toast.success("Reporte de KPIs exportado en formato CSV / Excel.");
            }}
          >
            <FileSpreadsheet size={16} aria-hidden="true" />
            <span>Exportar Excel</span>
          </button>
          <button
            type="button"
            className="boton-principal"
            onClick={() => window.print()}
          >
            <Download size={16} aria-hidden="true" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {/* Tarjetas de resumen calculadas en vivo */}
      <div className="modulo-kpis-fila">
        <div className="modulo-kpi-item">
          <span className="modulo-kpi-item__label">Alumnos con beca (IND-05)</span>
          <span className="modulo-kpi-item__valor">{resumen.pctBecas}%</span>
          <span className="modulo-kpi-item__sub">
            {resumen.alumnosConBeca} de {resumen.totalAlumnos} alumnos registrados
          </span>
        </div>
        <div className="modulo-kpi-item">
          <span className="modulo-kpi-item__label">Eficiencia terminal</span>
          <span className="modulo-kpi-item__valor">{resumen.pctEficienciaTerminal}%</span>
          <span className="modulo-kpi-item__sub">
            {resumen.alumnosTitulados} de {resumen.totalAlumnos} alumnos titulados
          </span>
        </div>
        <div className="modulo-kpi-item">
          <span className="modulo-kpi-item__label">Docentes en SNI (IND-06)</span>
          <span className="modulo-kpi-item__valor">{resumen.pctSNI}%</span>
          <span className="modulo-kpi-item__sub">
            {resumen.docentesSNI} de {resumen.totalDocentes} docentes registrados
          </span>
        </div>
        <div className="modulo-kpi-item">
          <span className="modulo-kpi-item__label">Programas activos (IND-11)</span>
          <span className="modulo-kpi-item__valor">{resumen.pctProgramas}%</span>
          <span className="modulo-kpi-item__sub">
            {resumen.programasActivos} de {resumen.totalProgramas} programas vigentes
          </span>
        </div>
      </div>

      {/* Selector de vista y búsqueda */}
      <div className="modulo-toolbar">
        <div className="modulo-chips-filtros">
          <button
            type="button"
            className={`modulo-chip ${vistaActiva === "tabla" ? "modulo-chip--activo" : ""}`}
            onClick={() => setVistaActiva("tabla")}
          >
            <BarChart3 size={14} style={{ display: "inline", marginRight: 6 }} />
            1. Tabla de Avance de KPIs (11)
          </button>
          <button
            type="button"
            className={`modulo-chip ${vistaActiva === "registro" ? "modulo-chip--activo" : ""}`}
            onClick={() => setVistaActiva("registro")}
          >
            <Users size={14} style={{ display: "inline", marginRight: 6 }} />
            2. Alumnos y Docentes Registrados ({resumen.totalAlumnos + resumen.totalDocentes})
          </button>
        </div>

        <div className="modulo-buscar">
          <Search size={16} className="modulo-buscar__icono" aria-hidden="true" />
          <input
            type="text"
            placeholder={
              vistaActiva === "tabla"
                ? "Buscar indicador o clave…"
                : "Buscar alumno por nombre o matrícula…"
            }
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="modulo-buscar__input"
          />
        </div>
      </div>

      {cargando ? (
        <div className="modulo-vacio-card">
          <h2 className="modulo-vacio-titulo">Calculando avance de KPIs…</h2>
          <p className="modulo-vacio-desc">
            Consultando alumnos, docentes y programas registrados en Supabase.
          </p>
        </div>
      ) : vistaActiva === "tabla" ? (
        <>
          {/* Filtros de categoría de KPIs */}
          <div className="modulo-chips-filtros">
            {[
              { id: "todas", label: "Todos los KPIs (11)" },
              { id: "estudiantes", label: "Estudiantes, Becas y Movilidad" },
              { id: "investigacion", label: "Investigación y Productividad" },
              { id: "docentes", label: "Planta Docente" },
              { id: "oferta", label: "Oferta Educativa" },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={`modulo-chip ${filtroCategoria === chip.id ? "modulo-chip--activo" : ""}`}
                onClick={() => setFiltroCategoria(chip.id)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Tabla de Avance Real de los 11 KPIs */}
          <div className="modulo-tabla-card">
            <div className="table-responsive">
              <table className="styled-table">
                <thead>
                  <tr>
                    <th>Clave</th>
                    <th>Categoría</th>
                    <th className="text-left">Indicador (KPI)</th>
                    <th>Conteo Actual</th>
                    <th>Avance (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {metricasFiltradas.map((m) => (
                    <tr key={m.codigo}>
                      <td>
                        <span className="badge-codigo">{m.codigo}</span>
                      </td>
                      <td>
                        <span className="programa-badge programa-badge--suave">{m.dimension}</span>
                      </td>
                      <td className="text-left">
                        <span className="nombre-persona">{m.indicador}</span>
                        <span className="fecha-suave">{m.baseTexto}</span>
                      </td>
                      <td>
                        <span className="calificacion-pill">{m.conteoTexto}</span>
                      </td>
                      <td style={{ minWidth: "200px" }}>
                        <div className="kpi-avance-celda">
                          <div className="kpi-avance-celda__top">
                            <strong className="kpi-avance-celda__pct">{m.porcentaje}%</strong>
                            <span
                              className={`programa-badge ${
                                m.cumpleMeta ? "programa-badge--solido" : "programa-badge--neutro"
                              }`}
                            >
                              {m.cumpleMeta ? "Meta alcanzada" : "En avance"}
                            </span>
                          </div>
                          <div
                            className="reporte-barra-track"
                            role="progressbar"
                            aria-valuenow={m.porcentaje}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${m.indicador}: ${m.porcentaje}%`}
                          >
                            <div
                              className="reporte-barra-fill"
                              style={{ width: `${m.porcentajeBarra}%` }}
                            />
                          </div>
                          <span className="fecha-suave">{m.metaTexto}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="kpi-registro-stack">
          {/* Tabla editable de Alumnos Registrados -> recalcula IND-01, IND-04, IND-05, IND-07, IND-08, IND-09, IND-10 */}
          <div className="bloque-cabecera">
            <h2 className="bloque-cabecera__titulo">
              Alumnos Registrados ({datosBase.alumnos.length})
            </h2>
            <span className="bloque-cabecera__sub">
              Marca los indicadores de cada alumno para recalcular automáticamente los porcentajes
              en la tabla de KPIs.
            </span>
          </div>

          {alumnosFiltrados.length === 0 ? (
            <div className="modulo-vacio-card">
              <h3 className="modulo-vacio-titulo">Sin alumnos registrados para mostrar</h3>
              <p className="modulo-vacio-desc">
                Cuando existan alumnos registrados en la base de datos aparecerán aquí para llevar
                el seguimiento de becas, proyectos, convocatorias, movilidad y titulación.
              </p>
            </div>
          ) : (
            <div className="modulo-tabla-card">
              <div className="table-responsive">
                <table className="styled-table">
                  <thead>
                    <tr>
                      <th className="text-left">Alumno / Matrícula</th>
                      <th>Estatus</th>
                      <th title="IND-05">Beca</th>
                      <th title="IND-04">Convocatoria</th>
                      <th title="IND-07">En Proyecto</th>
                      <th title="IND-01">Proy. Financiado</th>
                      <th title="IND-10">Sustentable</th>
                      <th title="IND-09">Movilidad</th>
                      <th title="IND-08">Artículos</th>
                      <th>Titulado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alumnosFiltrados.map((a) => (
                      <tr key={a.id}>
                        <td className="text-left">
                          <span className="nombre-persona">{a.nombre}</span>
                          <span className="fecha-suave">
                            {a.matricula} · {a.correo}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`programa-badge ${
                              a.estatus === "aceptado"
                                ? "programa-badge--solido"
                                : "programa-badge--suave"
                            }`}
                          >
                            {a.estatus === "aceptado" ? "Aceptado" : a.estatus}
                          </span>
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={a.tiene_beca_secihti}
                            aria-label={`Beca para ${a.nombre}`}
                            onChange={(e) =>
                              actualizarAlumno(a.id, "tiene_beca_secihti", e.target.checked)
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={a.participa_convocatoria_inv}
                            aria-label={`Convocatoria para ${a.nombre}`}
                            onChange={(e) =>
                              actualizarAlumno(a.id, "participa_convocatoria_inv", e.target.checked)
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={a.participa_proyecto_investigacion}
                            aria-label={`Proyecto para ${a.nombre}`}
                            onChange={(e) =>
                              actualizarAlumno(
                                a.id,
                                "participa_proyecto_investigacion",
                                e.target.checked
                              )
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={a.proyecto_financiado}
                            aria-label={`Proyecto financiado para ${a.nombre}`}
                            onChange={(e) =>
                              actualizarAlumno(a.id, "proyecto_financiado", e.target.checked)
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={a.enfoque_sustentable_inclusion}
                            aria-label={`Enfoque sustentable para ${a.nombre}`}
                            onChange={(e) =>
                              actualizarAlumno(
                                a.id,
                                "enfoque_sustentable_inclusion",
                                e.target.checked
                              )
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={a.realizo_intercambio_academico}
                            aria-label={`Movilidad para ${a.nombre}`}
                            onChange={(e) =>
                              actualizarAlumno(
                                a.id,
                                "realizo_intercambio_academico",
                                e.target.checked
                              )
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            max="50"
                            className="kpi-numero-input"
                            value={a.articulos_publicados}
                            aria-label={`Artículos publicados de ${a.nombre}`}
                            onChange={(e) =>
                              actualizarAlumno(
                                a.id,
                                "articulos_publicados",
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={a.titulado}
                            aria-label={`Titulado ${a.nombre}`}
                            onChange={(e) => actualizarAlumno(a.id, "titulado", e.target.checked)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tabla editable de Docentes Registrados -> recalcula IND-02, IND-03, IND-06, IND-08 */}
          <div className="bloque-cabecera" style={{ marginTop: "8px" }}>
            <h2 className="bloque-cabecera__titulo">
              Docentes Registrados ({datosBase.docentes.length})
            </h2>
            <span className="bloque-cabecera__sub">
              Indicadores del Núcleo Académico Básico (Redes, Convocatorias, SNI y Artículos).
            </span>
          </div>

          {datosBase.docentes.length === 0 ? (
            <div className="modulo-vacio-card">
              <h3 className="modulo-vacio-titulo">Sin docentes registrados</h3>
              <p className="modulo-vacio-desc">
                Los docentes registrados en el sistema aparecerán aquí para calcular redes,
                convocatorias y SNI.
              </p>
            </div>
          ) : (
            <div className="modulo-tabla-card">
              <div className="table-responsive">
                <table className="styled-table">
                  <thead>
                    <tr>
                      <th className="text-left">Docente</th>
                      <th title="IND-02">En Redes</th>
                      <th title="IND-03">Convocatorias</th>
                      <th title="IND-06">SNI Actual</th>
                      <th title="IND-06">SNI Anterior</th>
                      <th title="IND-08">Artículos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datosBase.docentes.map((d) => (
                      <tr key={d.id}>
                        <td className="text-left">
                          <span className="nombre-persona">{d.nombre}</span>
                          <span className="fecha-suave">{d.correo}</span>
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={d.en_redes_investigacion}
                            aria-label={`En redes ${d.nombre}`}
                            onChange={(e) =>
                              actualizarDocente(d.id, "en_redes_investigacion", e.target.checked)
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={d.participa_convocatoria}
                            aria-label={`Convocatorias ${d.nombre}`}
                            onChange={(e) =>
                              actualizarDocente(d.id, "participa_convocatoria", e.target.checked)
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={d.es_sni}
                            aria-label={`SNI actual ${d.nombre}`}
                            onChange={(e) => actualizarDocente(d.id, "es_sni", e.target.checked)}
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="toggle-checkbox"
                            checked={d.era_sni_periodo_anterior}
                            aria-label={`SNI anterior ${d.nombre}`}
                            onChange={(e) =>
                              actualizarDocente(d.id, "era_sni_periodo_anterior", e.target.checked)
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            max="50"
                            className="kpi-numero-input"
                            value={d.articulos_publicados}
                            aria-label={`Artículos de ${d.nombre}`}
                            onChange={(e) =>
                              actualizarDocente(
                                d.id,
                                "articulos_publicados",
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
