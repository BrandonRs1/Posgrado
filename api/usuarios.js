import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL;

const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;

function crearClienteAdmin() {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el servidor.");
  }
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function verificarCoordinador(req, admin) {
  const authHeader = req.headers.authorization || req.headers.Authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return { error: "Sesión requerida.", status: 401 };
  }

  const { data: userData, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !userData?.user) {
    return { error: "Sesión inválida o expirada.", status: 401 };
  }

  const { data: usuario, error: uErr } = await admin
    .from("usuarios")
    .select("id, tipo, activo")
    .eq("auth_uid", userData.user.id)
    .maybeSingle();

  if (uErr || !usuario || !usuario.activo || usuario.tipo !== "administrativo") {
    return { error: "Solo el coordinador puede gestionar usuarios.", status: 403 };
  }

  const { data: adm } = await admin
    .from("administrativos")
    .select("puesto")
    .eq("usuario_id", usuario.id)
    .maybeSingle();

  if (adm?.puesto !== "coordinador") {
    return { error: "Acceso exclusivo para el perfil de Coordinador.", status: 403 };
  }

  return { coordinadorId: usuario.id, authUid: userData.user.id };
}

export default async function handler(req, res) {
  let admin;
  try {
    admin = crearClienteAdmin();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  const verificacion = await verificarCoordinador(req, admin);
  if (verificacion.error) {
    return res.status(verificacion.status).json({ error: verificacion.error });
  }

  // ---------- LISTAR USUARIOS ----------
  if (req.method === "GET") {
    try {
      const [
        { data: usuarios, error: eU },
        { data: alumnos },
        { data: profRoles },
        { data: admins },
        { data: posgrados },
      ] = await Promise.all([
        admin
          .from("usuarios")
          .select("id, auth_uid, tipo, nombre, apellido_paterno, apellido_materno, correo, telefono, activo, creado_en")
          .order("creado_en", { ascending: false }),
        admin
          .from("alumnos")
          .select("usuario_id, estatus, numero_aspirante, numero_control, posgrado_id"),
        admin.from("profesor_roles").select("usuario_id, rol"),
        admin.from("administrativos").select("usuario_id, puesto"),
        admin.from("posgrados").select("id, clave, nombre, activo").order("nombre"),
      ]);

      if (eU) throw eU;

      const mapaAlu = Object.fromEntries((alumnos || []).map((a) => [a.usuario_id, a]));
      const mapaAdm = Object.fromEntries((admins || []).map((a) => [a.usuario_id, a]));
      const mapaPos = Object.fromEntries((posgrados || []).map((p) => [p.id, p.nombre]));
      const mapaRoles = {};
      for (const r of profRoles || []) {
        if (!mapaRoles[r.usuario_id]) mapaRoles[r.usuario_id] = [];
        mapaRoles[r.usuario_id].push(r.rol);
      }

      const lista = (usuarios || []).map((u) => {
        const alu = mapaAlu[u.id];
        const adm = mapaAdm[u.id];
        return {
          ...u,
          estatus: alu?.estatus ?? null,
          numero_aspirante: alu?.numero_aspirante ?? null,
          numero_control: alu?.numero_control ?? null,
          posgrado_id: alu?.posgrado_id ?? null,
          posgrado_nombre: alu?.posgrado_id ? mapaPos[alu.posgrado_id] ?? null : null,
          roles: mapaRoles[u.id] || [],
          puesto: adm?.puesto ?? null,
        };
      });

      return res.status(200).json({ usuarios: lista, posgrados: posgrados || [] });
    } catch (err) {
      return res.status(500).json({ error: err.message || "Error al consultar usuarios." });
    }
  }

  // ---------- CREAR USUARIO ----------
  if (req.method === "POST") {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const {
      tipo,
      nombre,
      apellido_paterno,
      apellido_materno,
      correo,
      telefono,
      password,
      estatus = "aspirante",
      numero_control = null,
      posgrado_id = null,
      roles = [],
      puesto = "secretaria",
    } = body;

    if (!["alumno", "profesor", "administrativo"].includes(tipo)) {
      return res.status(400).json({ error: "Tipo de usuario inválido." });
    }
    if (!nombre?.trim() || !apellido_paterno?.trim()) {
      return res.status(400).json({ error: "Nombre y apellido paterno son obligatorios." });
    }
    const correoLimpio = String(correo || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correoLimpio)) {
      return res.status(400).json({ error: "Ingresa un correo electrónico válido." });
    }
    const telefonoLimpio = String(telefono || "").trim();
    if (!/^[0-9+() -]{7,20}$/.test(telefonoLimpio)) {
      return res.status(400).json({ error: "El teléfono debe tener entre 7 y 20 dígitos." });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: "La contraseña debe tener al menos 6 caracteres." });
    }

    // 1) Crear cuenta en Supabase Auth (correo confirmado automáticamente)
    const { data: createdAuth, error: authError } = await admin.auth.admin.createUser({
      email: correoLimpio,
      password: String(password),
      email_confirm: true,
    });

    if (authError || !createdAuth?.user) {
      const yaExiste = /already|exists|registered/i.test(authError?.message || "");
      return res.status(400).json({
        error: yaExiste
          ? "Ya existe una cuenta registrada con ese correo electrónico."
          : authError?.message || "No se pudo crear el usuario en Auth.",
      });
    }

    const authUid = createdAuth.user.id;
    let usuarioId = null;

    try {
      // 2) Insertar en public.usuarios
      const { data: uRow, error: uErr } = await admin
        .from("usuarios")
        .insert({
          auth_uid: authUid,
          tipo,
          nombre: nombre.trim(),
          apellido_paterno: apellido_paterno.trim(),
          apellido_materno: apellido_materno?.trim() || null,
          correo: correoLimpio,
          telefono: telefonoLimpio,
          activo: true,
        })
        .select("id")
        .single();

      if (uErr || !uRow) throw uErr || new Error("No se pudo crear el perfil en usuarios.");
      usuarioId = uRow.id;

      // 3) Insertar en la tabla de subtipo correspondiente
      if (tipo === "alumno") {
        const estatusValido = ["aspirante", "aceptado", "rechazado"].includes(estatus)
          ? estatus
          : "aspirante";
        const payloadAlumno = {
          usuario_id: usuarioId,
          tipo: "alumno",
          estatus: estatusValido,
          fecha_aceptacion: estatusValido === "aceptado" ? new Date().toISOString().slice(0, 10) : null,
        };
        if (numero_control?.trim()) payloadAlumno.numero_control = numero_control.trim();
        if (posgrado_id) payloadAlumno.posgrado_id = Number(posgrado_id);

        const { error: aErr } = await admin.from("alumnos").insert(payloadAlumno);
        if (aErr) throw aErr;
      } else if (tipo === "profesor") {
        const { error: pErr } = await admin
          .from("profesores")
          .insert({ usuario_id: usuarioId, tipo: "profesor" });
        if (pErr) throw pErr;

        const rolesValidos = (Array.isArray(roles) ? roles : []).filter((r) =>
          ["propedeutico", "entrevistador", "asesor"].includes(r)
        );
        if (rolesValidos.length > 0) {
          const { error: rErr } = await admin
            .from("profesor_roles")
            .insert(rolesValidos.map((rol) => ({ usuario_id: usuarioId, rol })));
          if (rErr) throw rErr;
        }
      } else if (tipo === "administrativo") {
        const puestoValido = puesto === "coordinador" ? "coordinador" : "secretaria";
        const { error: admErr } = await admin
          .from("administrativos")
          .insert({ usuario_id: usuarioId, tipo: "administrativo", puesto: puestoValido });
        if (admErr) throw admErr;
      }

      return res.status(201).json({ id: usuarioId, correo: correoLimpio, tipo });
    } catch (err) {
      // Rollback limpio si falla algún paso
      if (usuarioId) {
        await admin.from("usuarios").delete().eq("id", usuarioId);
      }
      await admin.auth.admin.deleteUser(authUid);
      return res.status(400).json({ error: err?.message || "No se pudo completar el registro." });
    }
  }

  // ---------- ACTUALIZAR ESTATUS / ACTIVO ----------
  if (req.method === "PATCH") {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const { id, activo, estatus } = body;

    if (!id) return res.status(400).json({ error: "Falta el ID del usuario." });

    try {
      const { data: objetivo, error: eObj } = await admin
        .from("usuarios")
        .select("id, auth_uid, tipo")
        .eq("id", id)
        .maybeSingle();

      if (eObj || !objetivo) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }

      if (typeof activo === "boolean") {
        if (objetivo.id === verificacion.coordinadorId && !activo) {
          return res.status(400).json({ error: "No puedes desactivar tu propia cuenta." });
        }
        const { error: updErr } = await admin
          .from("usuarios")
          .update({ activo })
          .eq("id", id);
        if (updErr) throw updErr;

        if (objetivo.auth_uid) {
          await admin.auth.admin.updateUserById(objetivo.auth_uid, {
            ban_duration: activo ? "none" : "876000h",
          });
        }
      }

      if (estatus && objetivo.tipo === "alumno") {
        if (!["aspirante", "aceptado", "rechazado"].includes(estatus)) {
          return res.status(400).json({ error: "Estatus de alumno inválido." });
        }
        const { error: eAlu } = await admin
          .from("alumnos")
          .update({
            estatus,
            fecha_aceptacion: estatus === "aceptado" ? new Date().toISOString().slice(0, 10) : null,
          })
          .eq("usuario_id", id);
        if (eAlu) throw eAlu;
      }

      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(400).json({ error: err?.message || "No se pudo actualizar el usuario." });
    }
  }

  res.setHeader("Allow", "GET, POST, PATCH");
  return res.status(405).json({ error: "Método no permitido." });
}
