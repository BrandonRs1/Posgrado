import { lazy } from "react";
import {
  IconInicio,
  IconProgramas,
  IconEvaluaciones,
  IconCriterios,
  IconReportes,
  IconConfiguracion,
  IconExpediente,
  IconCursos,
  IconCitas,
  IconUsuarios,
} from "../components/Iconos.jsx";
import {
  esAdministrativo,
  esCoordinador,
  esProfesor,
  esProfesorPropedeutico,
  esAlumno,
} from "../lib/permisos.js";

const Inicio = lazy(() => import("../pages/Inicio.jsx"));
const MiExpediente = lazy(() => import("../pages/MiExpediente.jsx"));
const MisCursos = lazy(() => import("../pages/MisCursos.jsx"));
const Programas = lazy(() => import("../pages/Programas.jsx"));
const Evaluaciones = lazy(() => import("../pages/Evaluaciones.jsx"));
const Criterios = lazy(() => import("../pages/Criterios.jsx"));
const Reportes = lazy(() => import("../pages/Reportes.jsx"));
const Configuracion = lazy(() => import("../pages/Configuracion.jsx"));
const CitasAsesoria = lazy(() => import("../pages/CitasAsesoria.jsx"));
const Usuarios = lazy(() => import("../pages/Usuarios.jsx"));

// ÚNICO lugar donde se decide quién ve qué sección.
// Para agregar una página: crea su archivo en /pages, impórtalo aquí y agrega una línea.
// "permiso" recibe el perfil y regresa true/false.
export const secciones = [
  { ruta: "/", nombre: "Inicio", icono: IconInicio, elemento: Inicio, permiso: () => true },
  { ruta: "/mi-expediente", nombre: "Mi expediente", icono: IconExpediente, elemento: MiExpediente, permiso: esAlumno },
  { ruta: "/citas", nombre: "Citas de asesoría", icono: IconCitas, elemento: CitasAsesoria, permiso: (p) => esAlumno(p) || esProfesor(p) || esAdministrativo(p) },
  { ruta: "/mis-cursos", nombre: "Mis cursos", icono: IconCursos, elemento: MisCursos, permiso: esProfesorPropedeutico },
  { ruta: "/programas", nombre: "Programas", icono: IconProgramas, elemento: Programas, permiso: esAdministrativo },
  { ruta: "/evaluaciones", nombre: "Evaluaciones", icono: IconEvaluaciones, elemento: Evaluaciones, permiso: (p) => esAdministrativo(p) || esProfesor(p) },
  { ruta: "/criterios", nombre: "Criterios", icono: IconCriterios, elemento: Criterios, permiso: (p) => esAdministrativo(p) || esProfesor(p) },
  { ruta: "/reportes", nombre: "Reportes KPI", icono: IconReportes, elemento: Reportes, permiso: esCoordinador },
  { ruta: "/usuarios", nombre: "Usuarios", icono: IconUsuarios, elemento: Usuarios, permiso: esCoordinador },
  { ruta: "/configuracion", nombre: "Configuración", icono: IconConfiguracion, elemento: Configuracion, permiso: esCoordinador },
];

export const seccionesPermitidas = (perfil) => secciones.filter((s) => s.permiso(perfil));
