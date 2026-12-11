import { useState, useEffect, useCallback } from "react";
import { Navigate } from "react-router-dom";
import {
  UserPlus,
  RefreshCw,
  Search,
  ShieldCheck,
  Eye,
  EyeOff,
  Check,
  UserCheck,
  UserX,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext.jsx";
import { esCoordinador } from "../lib/permisos.js";
import { supabase } from "../lib/supabase.js";

const ROLES_PROFESOR = [
  { id: "propedeutico", label: "Prof. propedéutico" },
  { id: "entrevistador", label: "Entrevistador" },
  { id: "asesor", label: "Asesor de tesis" },
];

const FORM_INICIAL = {
  tipo: "alumno",
  nombre: "",
  apellido_paterno: "",
  apellido_materno: "",
  correo: "",
  telefono: "",
  password: "",
  estatus: "aspirante",
  numero_control: "",
  posgrado_id: "",
  roles: ["asesor"],
  puesto: "secretaria",
};

async function peticionUsuarios(metodo = "GET", body = null) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error("Tu sesión expiró. Vuelve a iniciar sesión.");

  const res = await fetch("/api/usuarios", {
    method: metodo,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const texto = await res.text();
  let json = {};
  try {
    json = texto ? JSON.parse(texto) : {};
  } catch {
    throw new Error(
      "El servidor de gestión de usuarios no respondió en JSON. Verifica el despliegue en Vercel."
    );
  }

  if (!res.ok) {
    throw new Error(json.error || `Error ${res.status} al procesar la solicitud.`);
  }
  return json;
}

function etiquetaDetalleUsuario(u) {
  if (u.tipo === "administrativo") {
    return u.puesto === "coordinador" ? "Coordinador" : "Secretaría";
  }
  if (u.tipo === "profesor") {
    if (!u.roles?.length) return "Profesor";
    const nombres = {
      propedeutico: "Propedéutico",
      entrevistador: "Entrevistador",
      asesor: "Asesor",
    };
    return `Profesor · ${u.roles.map((r) => nombres[r] || r).join(", ")}`;
  }
  if (u.tipo === "alumno") {
    if (u.estatus === "aceptado") return "Alumno aceptado";
    if (u.estatus === "rechazado") return "Rechazado";
    return "Aspirante";
  }
  return u.tipo;
}

export default function Usuarios() {
  const { perfil } = useAuth();
  const autorizado = esCoordinador(perfil);

  const [usuarios, setUsuarios] = useState([]);
  const [posgrados, setPosgrados] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [busqueda, setBusqueda] = useState("");

  // Modal de creación
  const [modalAbierto, setModalAbierto] = useState(false);
  const [form, setForm] = useState(FORM_INICIAL);
  const [verPass, setVerPass] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cargarUsuarios = useCallback(
    async (mostrarToast = false) => {
      if (!autorizado) return;
      setCargando(true);
      try {
        const data = await peticionUsuarios("GET");
        setUsuarios(data.usuarios || []);
        setPosgrados(data.posgrados || []);
        if (mostrarToast) toast.success("Lista de usuarios actualizada.");
      } catch (err) {
        toast.error(err.message);
      } finally {
        setCargando(false);
      }
    },
    [autorizado]
  );

  useEffect(() => {
    cargarUsuarios(false);
  }, [cargarUsuarios]);

  if (!autorizado) {
    return <Navigate to="/" replace />;
  }

  const toggleRolProfesor = (rolId) => {
    setForm((prev) => {
      const existe = prev.roles.includes(rolId);
      return {
        ...prev,
        roles: existe ? prev.roles.filter((r) => r !== rolId) : [...prev.roles, rolId],
      };
    });
  };

  const crearUsuario = async (e) => {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true);
    try {
      await peticionUsuarios("POST", {
        ...form,
        posgrado_id: form.posgrado_id ? Number(form.posgrado_id) : null,
      });
      toast.success(`Usuario ${form.nombre} ${form.apellido_paterno} creado correctamente.`);
      setModalAbierto(false);
      setForm(FORM_INICIAL);
      setVerPass(false);
      await cargarUsuarios(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const cambiarActivo = async (u) => {
    const nuevoEstado = !u.activo;
    try {
      await peticionUsuarios("PATCH", { id: u.id, activo: nuevoEstado });
      setUsuarios((prev) =>
        prev.map((item) => (item.id === u.id ? { ...item, activo: nuevoEstado } : item))
      );
      toast.success(
        nuevoEstado
          ? `Cuenta de ${u.nombre} reactivada.`
          : `Cuenta de ${u.nombre} desactivada.`
      );
    } catch (err) {
      toast.error(err.message);
    }
  };

  const aceptarAlumno = async (u) => {
    try {
      await peticionUsuarios("PATCH", { id: u.id, estatus: "aceptado" });
      setUsuarios((prev) =>
        prev.map((item) => (item.id === u.id ? { ...item, estatus: "aceptado" } : item))
      );
      toast.success(`${u.nombre} ${u.apellido_paterno} pasó a estatus Aceptado.`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const usuariosFiltrados = usuarios.filter((u) => {
    const coincideTipo = filtroTipo === "todos" || u.tipo === filtroTipo;
    const q = busqueda.trim().toLowerCase();
    const nombre = `${u.nombre} ${u.apellido_paterno} ${u.apellido_materno || ""}`.toLowerCase();
    const coincideTexto =
      !q ||
      nombre.includes(q) ||
      (u.correo || "").toLowerCase().includes(q) ||
      (u.numero_control || "").toLowerCase().includes(q) ||
      (u.numero_aspirante || "").toLowerCase().includes(q);
    return coincideTipo && coincideTexto;
  });

  const totalAlumnos = usuarios.filter((u) => u.tipo === "alumno").length;
  const totalProfesores = usuarios.filter((u) => u.tipo === "profesor").length;
  const totalAdmins = usuarios.filter((u) => u.tipo === "administrativo").length;

  return (
    <section className="modulo-seccion">
      <div className="modulo-header">
        <div className="modulo-header__info">
          <div className="kpi-exclusivo-badge">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Acceso exclusivo · Perfil de Coordinador</span>
          </div>
          <h1 className="pagina__titulo">Gestión de Usuarios</h1>
          <p className="pagina__desc">
            Alta de alumnos, profesores y personal de secretaría con acceso inmediato al portal.
          </p>
        </div>

        <div className="modulo-acciones">
          <button
            type="button"
            className="boton-secundario"
            onClick={() => cargarUsuarios(true)}
            disabled={cargando}
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>{cargando ? "Cargando…" : "Actualizar"}</span>
          </button>
          <button
            type="button"
            className="boton-principal"
            onClick={() => {
              setForm(FORM_INICIAL);
              setModalAbierto(true);
            }}
          >
            <UserPlus size={16} aria-hidden="true" />
            <span>Nuevo usuario</span>
          </button>
        </div>
      </div>

      {/* Resumen de cuentas */}
      <div className="modulo-kpis-fila">
        <div className="modulo-kpi-item">
          <span className="modulo-kpi-item__label">Total de cuentas</span>
          <span className="modulo-kpi-item__valor">{usuarios.length}</span>
          <span className="modulo-kpi-item__sub">Registradas en el sistema</span>
        </div>
        <div className="modulo-kpi-item">
          <span className="modulo-kpi-item__label">Alumnos y aspirantes</span>
          <span className="modulo-kpi-item__valor">{totalAlumnos}</span>
          <span className="modulo-kpi-item__sub">Matrícula en seguimiento</span>
        </div>
        <div className="modulo-kpi-item">
          <span className="modulo-kpi-item__label">Profesores</span>
          <span className="modulo-kpi-item__valor">{totalProfesores}</span>
          <span className="modulo-kpi-item__sub">Docentes y asesores</span>
        </div>
        <div className="modulo-kpi-item">
          <span className="modulo-kpi-item__label">Administrativos</span>
          <span className="modulo-kpi-item__valor">{totalAdmins}</span>
          <span className="modulo-kpi-item__sub">Coordinación y secretaría</span>
        </div>
      </div>

      {/* Filtros y búsqueda */}
      <div className="modulo-toolbar">
        <div className="modulo-chips-filtros">
          {[
            { id: "todos", label: `Todos (${usuarios.length})` },
            { id: "alumno", label: `Alumnos (${totalAlumnos})` },
            { id: "profesor", label: `Profesores (${totalProfesores})` },
            { id: "administrativo", label: `Administrativos (${totalAdmins})` },
          ].map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`modulo-chip ${filtroTipo === chip.id ? "modulo-chip--activo" : ""}`}
              onClick={() => setFiltroTipo(chip.id)}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="modulo-buscar">
          <Search size={16} className="modulo-buscar__icono" aria-hidden="true" />
          <input
            type="text"
            placeholder="Buscar por nombre, correo o matrícula…"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="modulo-buscar__input"
          />
        </div>
      </div>

      {/* Tabla de usuarios */}
      {cargando ? (
        <div className="modulo-vacio-card">
          <p className="modulo-vacio-desc">Cargando usuarios registrados…</p>
        </div>
      ) : usuariosFiltrados.length === 0 ? (
        <div className="modulo-vacio-card">
          <h2 className="modulo-vacio-titulo">Sin usuarios en esta categoría</h2>
          <p className="modulo-vacio-desc">
            Usa el botón «Nuevo usuario» para dar de alta alumnos, profesores o personal de
            secretaría.
          </p>
        </div>
      ) : (
        <div className="modulo-tabla-card">
          <div className="table-responsive">
            <table className="styled-table">
              <thead>
                <tr>
                  <th className="text-left">Nombre y correo</th>
                  <th>Perfil / Rol</th>
                  <th className="text-left">Detalle escolar</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {usuariosFiltrados.map((u) => {
                  const nombreCompleto = [u.nombre, u.apellido_paterno, u.apellido_materno]
                    .filter(Boolean)
                    .join(" ");
                  const esMiCuenta = u.id === perfil?.id;
                  return (
                    <tr key={u.id}>
                      <td className="text-left">
                        <span className="nombre-persona">
                          {nombreCompleto} {esMiCuenta && "(Tú)"}
                        </span>
                        <span className="fecha-suave">
                          {u.correo} · {u.telefono}
                        </span>
                      </td>
                      <td>
                        <span className="programa-badge programa-badge--suave">
                          {etiquetaDetalleUsuario(u)}
                        </span>
                      </td>
                      <td className="text-left">
                        {u.tipo === "alumno" ? (
                          <>
                            <span className="badge-codigo">
                              {u.numero_control || u.numero_aspirante || "Sin folio"}
                            </span>
                            {u.posgrado_nombre && (
                              <span className="fecha-suave">{u.posgrado_nombre}</span>
                            )}
                          </>
                        ) : (
                          <span className="fecha-suave">—</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`programa-badge ${
                            u.activo ? "programa-badge--solido" : "programa-badge--neutro"
                          }`}
                        >
                          {u.activo ? "Activo" : "Inactivo"}
                        </span>
                      </td>
                      <td>
                        <div className="acciones-celda">
                          {u.tipo === "alumno" && u.estatus === "aspirante" && (
                            <button
                              type="button"
                              className="boton-principal boton-principal--sm"
                              onClick={() => aceptarAlumno(u)}
                              title="Cambiar estatus de aspirante a aceptado"
                            >
                              <UserCheck size={13} aria-hidden="true" />
                              <span>Aceptar</span>
                            </button>
                          )}
                          {!esMiCuenta && (
                            <button
                              type="button"
                              className="boton-secundario boton-secundario--sm"
                              onClick={() => cambiarActivo(u)}
                            >
                              {u.activo ? (
                                <>
                                  <UserX size={13} aria-hidden="true" />
                                  <span>Desactivar</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck size={13} aria-hidden="true" />
                                  <span>Reactivar</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal para dar de alta un nuevo usuario */}
      {modalAbierto && (
        <div className="modal-overlay" onClick={() => !guardando && setModalAbierto(false)}>
          <div
            className="modal-contenido"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-nuevo-usuario-titulo"
          >
            <div className="modal-header">
              <div>
                <span className="programa-card__codigo">ALTA EN SISTEMA</span>
                <h2 id="modal-nuevo-usuario-titulo" className="modal-titulo">
                  Registrar nuevo usuario
                </h2>
              </div>
              <button
                type="button"
                className="boton-icono"
                onClick={() => setModalAbierto(false)}
                disabled={guardando}
                aria-label="Cerrar ventana"
              >
                ✕
              </button>
            </div>

            <form onSubmit={crearUsuario} className="modal-cuerpo">
              <label className="campo">
                <span className="campo__etiqueta">Tipo de usuario *</span>
                <select
                  className="select-estilizado"
                  value={form.tipo}
                  onChange={(e) => setForm({ ...form, tipo: e.target.value })}
                >
                  <option value="alumno">Alumno / Aspirante</option>
                  <option value="profesor">Profesor</option>
                  <option value="administrativo">Administrativo (Secretaría / Coordinación)</option>
                </select>
              </label>

              <div className="modal-info-grid">
                <label className="campo">
                  <span className="campo__etiqueta">Nombre(s) *</span>
                  <input
                    type="text"
                    required
                    value={form.nombre}
                    onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                  />
                </label>

                <label className="campo">
                  <span className="campo__etiqueta">Apellido paterno *</span>
                  <input
                    type="text"
                    required
                    value={form.apellido_paterno}
                    onChange={(e) => setForm({ ...form, apellido_paterno: e.target.value })}
                  />
                </label>

                <label className="campo">
                  <span className="campo__etiqueta">Apellido materno</span>
                  <input
                    type="text"
                    value={form.apellido_materno}
                    onChange={(e) => setForm({ ...form, apellido_materno: e.target.value })}
                  />
                </label>

                <label className="campo">
                  <span className="campo__etiqueta">Teléfono *</span>
                  <input
                    type="tel"
                    required
                    placeholder="4431234567"
                    value={form.telefono}
                    onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                  />
                </label>
              </div>

              <div className="modal-info-grid">
                <label className="campo">
                  <span className="campo__etiqueta">Correo institucional *</span>
                  <input
                    type="email"
                    required
                    placeholder="usuario@morelia.tecnm.mx"
                    value={form.correo}
                    onChange={(e) => setForm({ ...form, correo: e.target.value })}
                  />
                </label>

                <label className="campo">
                  <span className="campo__etiqueta">Contraseña inicial *</span>
                  <div className="campo__con-icono campo__password">
                    <input
                      type={verPass ? "text" : "password"}
                      required
                      minLength={6}
                      placeholder="Mínimo 6 caracteres"
                      style={{ paddingLeft: "12px" }}
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                    />
                    <button
                      type="button"
                      className="campo__ver"
                      onClick={() => setVerPass(!verPass)}
                      aria-label={verPass ? "Ocultar contraseña" : "Ver contraseña"}
                    >
                      {verPass ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </label>
              </div>

              {/* Campos específicos según el tipo */}
              {form.tipo === "alumno" && (
                <div className="modal-info-grid">
                  <label className="campo">
                    <span className="campo__etiqueta">Estatus inicial</span>
                    <select
                      className="select-estilizado"
                      value={form.estatus}
                      onChange={(e) => setForm({ ...form, estatus: e.target.value })}
                    >
                      <option value="aspirante">Aspirante</option>
                      <option value="aceptado">Alumno aceptado</option>
                    </select>
                  </label>

                  <label className="campo">
                    <span className="campo__etiqueta">No. de control (opcional)</span>
                    <input
                      type="text"
                      placeholder="Ej. M26120001"
                      value={form.numero_control}
                      onChange={(e) => setForm({ ...form, numero_control: e.target.value })}
                    />
                  </label>

                  {posgrados.length > 0 && (
                    <label className="campo modal-info-grid__full">
                      <span className="campo__etiqueta">Programa de posgrado</span>
                      <select
                        className="select-estilizado"
                        value={form.posgrado_id}
                        onChange={(e) => setForm({ ...form, posgrado_id: e.target.value })}
                      >
                        <option value="">— Seleccionar programa —</option>
                        {posgrados.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}

              {form.tipo === "profesor" && (
                <div className="campo">
                  <span className="campo__etiqueta">Roles del profesor</span>
                  <div className="modulo-chips-filtros">
                    {ROLES_PROFESOR.map((rol) => {
                      const activo = form.roles.includes(rol.id);
                      return (
                        <button
                          key={rol.id}
                          type="button"
                          className={`modulo-chip ${activo ? "modulo-chip--activo" : ""}`}
                          onClick={() => toggleRolProfesor(rol.id)}
                          aria-pressed={activo}
                        >
                          {rol.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {form.tipo === "administrativo" && (
                <label className="campo">
                  <span className="campo__etiqueta">Puesto administrativo</span>
                  <select
                    className="select-estilizado"
                    value={form.puesto}
                    onChange={(e) => setForm({ ...form, puesto: e.target.value })}
                  >
                    <option value="secretaria">Secretaría</option>
                    <option value="coordinador">Coordinador</option>
                  </select>
                </label>
              )}

              <div className="modal-footer">
                <button
                  type="button"
                  className="boton-secundario"
                  onClick={() => setModalAbierto(false)}
                  disabled={guardando}
                >
                  Cancelar
                </button>
                <button type="submit" className="boton-principal" disabled={guardando}>
                  <Check size={16} aria-hidden="true" />
                  <span>{guardando ? "Registrando…" : "Crear usuario"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
