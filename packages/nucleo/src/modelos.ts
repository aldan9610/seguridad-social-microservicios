// modelos.ts — los 23 modelos del sistema (puerto 1:1 de internal/domain:
// models_catalogos.go, models_saf.go, models_resto.go, models_auditoria.go)
// y el registro global con los sellos temporales de sincronización.

import {
  ACCION_ADICION, ACCION_EDICION, ACCION_ELIMINACION, SELLO_ACTUALIZADO, SELLO_CREADO,
  type Model, type Opcion, Registro,
} from "./tipos.js";
import {
  clasificarSituacion, clasificarTipo, fArea, fBool, fChoices, fChoice, fDate, fDec, fDT,
  fEmail, fFK, fInt, fPassword, fText, fTime,
} from "./campos.js";

/** Normaliza un modelo: valores por defecto de las banderas booleanas. */
function md(
  base: Omit<Model, "menu" | "soloLectura" | "interno"> &
    Partial<Pick<Model, "menu" | "soloLectura" | "interno">>,
): Model {
  return { menu: false, soloLectura: false, interno: false, ...base };
}

// ── catálogos (catalogos/models.py) ─────────────────────────────────────────

function ModeloConsejoPopular(): Model {
  const numero = fInt("numero", "número", true).uniq().enLista().buscable().entre(1, 999);
  return md({
    key: "consejos_populares", app: "catalogos", menu: true,
    name: "consejo popular", namePlural: "consejos populares",
    table: "consejos_populares", icono: "📍",
    orderBy: ["numero"], searchFields: ["nombre"], labelFields: ["nombre", "numero"],
    fields: [
      numero,
      fText("nombre", "nombre", false, 80).enLista().buscable().helpTxt("Nombre oficial, si se conoce."),
      fBool("activo", "activo", true).enLista(),
    ],
  });
}

function ModeloCircunscripcion(): Model {
  return md({
    key: "circunscripciones", app: "catalogos", menu: true,
    name: "circunscripción", namePlural: "circunscripciones",
    table: "circunscripciones", icono: "🗳️",
    orderBy: ["consejo_popular_id", "numero"], searchFields: [], labelFields: ["consejo_popular", "numero"],
    fields: [
      fFK("consejo_popular", "consejo popular", "consejos_populares", true, "CASCADE").enLista(),
      fInt("numero", "número", true).enLista().entre(1, 999),
    ],
    uniqueTogether: [["consejo_popular_id", "numero"]],
  });
}

function ModeloBodega(): Model {
  return md({
    key: "bodegas", app: "catalogos", menu: true,
    name: "bodega", namePlural: "bodegas",
    table: "bodegas", icono: "🏪",
    orderBy: ["zona_comercial", "nro_comercial", "nombre"],
    searchFields: ["nombre", "zona_comercial", "orc"],
    labelFields: ["nombre", "zona_comercial"],
    fields: [
      fText("orc", "O.R.C.", false, 20).enLista().helpTxt("Órgano de Recaudación y Control (ej. 1016 Vázquez)."),
      fText("zona_comercial", "zona comercial", true, 60).enLista().buscable().helpTxt("Ej. Vázquez, San Manuel…"),
      fInt("nro_comercial", "número comercial", false).enLista().nulo(),
      fText("nombre", "nombre", true, 100).enLista().buscable(),
      fText("direccion", "dirección", false, 200),
      fChoice("tipo", "tipo", false, ["U", "Urbano"], ["R", "Rural"], ["MIXTO", "Urbano y Rural"]).def("U").enLista(),
      fBool("activo", "activo", true).enLista(),
    ],
    uniqueTogether: [["zona_comercial", "nombre"]],
  });
}

function ModeloUnidadSAF(): Model {
  return md({
    key: "unidades_saf", app: "catalogos", menu: true,
    name: "unidad SAF", namePlural: "unidades SAF",
    table: "unidades_saf", icono: "🍲",
    orderBy: ["nombre"], searchFields: ["nombre"], labelFields: ["nombre"],
    fields: [
      fText("nombre", "unidad SAF", true, 100).uniq().enLista().buscable(),
      fText("direccion", "dirección", false, 200),
      fFK("consejo_popular", "consejo popular", "consejos_populares", false, "SET_NULL").enLista(),
      fFK("circunscripcion", "circunscripción", "circunscripciones", false, "SET_NULL"),
      fInt("plantilla_aprobada", "plantilla aprobada", false).nulo(),
      fInt("plantilla_cubierta", "plantilla cubierta", false).nulo(),
      fBool("activa", "activa", true).enLista(),
    ],
  });
}

// ── cuentas (accounts/models.py) ────────────────────────────────────────────

function ModeloUsuario(): Model {
  return md({
    key: "usuarios", app: "cuentas", menu: true, interno: true,
    name: "usuario", namePlural: "usuarios",
    table: "usuarios", icono: "👤",
    orderBy: ["-is_active", "first_name", "last_name"],
    searchFields: ["username", "first_name", "last_name", "ci"],
    labelFields: ["first_name", "last_name", "username"],
    fields: [
      fText("username", "usuario", true, 150).uniq().enLista().buscable(),
      fPassword("password", "contraseña"),
      fText("first_name", "nombre", false, 150).enLista().buscable(),
      fText("last_name", "apellidos", false, 150).enLista().buscable(),
      fEmail("email", "correo electrónico"),
      fChoice("rol", "rol", false,
        ["ADMIN", "Administrador"],
        ["DIRECCION", "Dirección Municipal"],
        ["TRABAJADOR_SOCIAL", "Trabajador Social"],
      ).def("TRABAJADOR_SOCIAL").enLista().conIndice(),
      fText("ci", "carné de identidad", false, 11).helpTxt("11 dígitos.").buscable(),
      fText("telefono", "teléfono", false, 20),
      fFK("consejo_popular", "consejo popular", "consejos_populares", false, "PROTECT").enLista(),
      fFK("circunscripcion", "circunscripción", "circunscripciones", false, "PROTECT"),
      fBool("is_active", "activo", true).enLista(),
      fBool("is_staff", "personal (accede al panel)", false).enLista(),
      fBool("is_superuser", "superusuario", false).enLista(),
      fDT("last_login", "último acceso", false),
      fDT("date_joined", "fecha de alta", true),
    ],
  });
}

// ── prestaciones (prestaciones/models.py) ───────────────────────────────────

function ModeloPrestacion(): Model {
  return md({
    key: "prestaciones", app: "prestaciones", menu: true,
    name: "prestación", namePlural: "prestaciones",
    table: "prestaciones", icono: "💰",
    orderBy: ["-periodo", "consejo_popular_id", "nombre"],
    searchFields: ["expediente", "nombre", "ci", "periodo"],
    labelFields: ["expediente", "nombre"],
    fields: [
      fText("expediente", "expediente", true, 20).enLista().buscable().conIndice(),
      fText("nombre", "nombre y apellidos", true, 150).enLista().buscable(),
      fText("ci", "carné de identidad", false, 11).enLista().buscable().helpTxt("Entre 9 y 11 dígitos.").conIndice(),
      fFK("consejo_popular", "consejo popular", "consejos_populares", true, "PROTECT").enLista(),
      fFK("circunscripcion", "circunscripción", "circunscripciones", false, "PROTECT"),
      fText("prestacion_raw", "código de prestación (original)", false, 60).helpTxt("Código tal cual aparece en la base: PMT, PMTE, DB…"),
      fChoice("tipo", "tipo normalizado", false,
        ["PENSION", "Pensión / PMT"],
        ["SUBSIDIO", "Subsidio"],
        ["COMBINADA", "Pago combinado"],
        ["OTRO", "Otra prestación"],
      ).def("OTRO").enLista().conIndice(),
      fDec("total", "importe total ($)").def("0").enLista(),
      fDec("cuantia", "cuantía ($)").nulo(),
      fDec("adicion", "adicional ($)").nulo(),
      fArea("direccion", "dirección particular", false),
      fInt("cantidad_beneficiarios", "beneficiarios vinculados", false).nulo(),
      fText("periodo", "periodo", false, 20).enLista().def("JULIO").buscable().helpTxt("Periodo o mes de la base de datos de origen."),
      fBool("activo", "activo", true).enLista(),
    ],
  });
}

// ── SAF (saf/models.py) ─────────────────────────────────────────────────────

function ModeloAtendidoSAF(): Model {
  return md({
    key: "atendidos_saf", app: "saf", menu: true,
    name: "atendido SAF", namePlural: "atendidos SAF",
    table: "atendidos_saf", icono: "🧑‍🦳",
    orderBy: ["unidad_id", "nombre"],
    searchFields: ["nombre", "ci", "direccion"], labelFields: ["nombre", "unidad"],
    fields: [
      fText("nombre", "nombre y apellidos", true, 150).enLista().buscable(),
      fText("direccion", "dirección", false, 200),
      fText("ci", "carné de identidad", false, 11).enLista().buscable().conIndice(),
      fFK("consejo_popular", "consejo popular", "consejos_populares", true, "PROTECT").enLista(),
      fFK("circunscripcion", "circunscripción", "circunscripciones", false, "PROTECT"),
      fText("situacion_raw", "situación planteada (original)", false, 60),
      fChoice("situacion", "situación normalizada", false,
        ["JUBILADO", "Jubilado"],
        ["NO_JUBILADO", "No jubilado"],
        ["CASO_SOCIAL", "Caso social"],
        ["DISCAPACITADO", "Discapacitado"],
        ["PMT", "PMT"],
        ["ASISTENCIA", "Asistencia social"],
        ["OTRO", "Otra situación"],
      ).def("OTRO").enLista().conIndice(),
      fDate("fecha_alta", "fecha de alta", false).nulo().enLista(),
      fFK("unidad", "unidad SAF", "unidades_saf", true, "PROTECT").enLista(),
      fChoice("estado", "estado", false, ["ACTIVO", "Activo"], ["BAJA", "Baja"]).def("ACTIVO").enLista().conIndice(),
      fText("motivo_baja", "motivo de baja", false, 80),
    ],
  });
}

function ModeloSituacionSAF(): Model {
  return md({
    key: "situaciones_saf", app: "saf", menu: true,
    name: "situación SAF (bitácora)", namePlural: "situaciones SAF (bitácora)",
    table: "situaciones_saf", icono: "📋",
    orderBy: ["-creado_en"],
    searchFields: ["titulo", "descripcion"], labelFields: ["titulo"],
    fields: [
      fText("titulo", "título", true, 140).enLista().buscable(),
      fArea("descripcion", "descripción de la situación", true),
      fChoice("tipo", "tipo", false,
        ["ALIMENTACION", "Alimentación"],
        ["SALUD", "Salud"],
        ["VIVIENDA", "Vivienda"],
        ["ECONOMICO", "Económico"],
        ["ABANDONO", "Abandono / desamparo"],
        ["DISCAPACIDAD", "Discapacidad"],
        ["OTRO", "Otra"],
      ).def("OTRO").enLista().conIndice(),
      fChoice("prioridad", "prioridad", false,
        ["BAJA", "Baja"], ["MEDIA", "Media"], ["ALTA", "Alta"],
      ).def("MEDIA").enLista().conIndice(),
      fChoice("estado", "estado", false,
        ["ABIERTA", "Abierta"], ["EN_PROCESO", "En proceso"], ["RESUELTA", "Resuelta"],
      ).def("ABIERTA").enLista().conIndice(),
      fFK("atendido", "persona atendida", "atendidos_saf", false, "SET_NULL").helpTxt("Deje vacío si la situación no está ligada a un atendido SAF."),
      fFK("consejo_popular", "consejo popular", "consejos_populares", false, "PROTECT"),
      fFK("circunscripcion", "circunscripción", "circunscripciones", false, "PROTECT"),
      fFK("abierta_por", "abierta por", "usuarios", false, "SET_NULL"),
      fDT("cerrada_en", "cerrada el", false).soloLectura().enLista(),
      fDT("creado_en", "creada el", true).enLista(),
      fDT("actualizado_en", "actualizada el", true),
    ],
  });
}

function ModeloSeguimientoSituacion(): Model {
  return md({
    key: "seguimientos_saf", app: "saf",
    name: "seguimiento de situación", namePlural: "seguimientos de situación",
    table: "seguimientos_saf", icono: "📝",
    orderBy: ["creado_en"], searchFields: ["texto"], labelFields: ["texto"],
    fields: [
      fFK("situacion", "situación", "situaciones_saf", true, "CASCADE"),
      fArea("texto", "seguimiento", true),
      fFK("registrado_por", "registrado por", "usuarios", false, "SET_NULL"),
      fDT("creado_en", "fecha", true).enLista(),
    ],
  });
}

// ── módulo alimentario (modulo/models.py) ───────────────────────────────────

function ModeloAsignacionModulo(): Model {
  return md({
    key: "asignaciones_modulo", app: "modulo", menu: true,
    name: "asignación de módulo", namePlural: "asignaciones de módulo",
    table: "asignaciones_modulo", icono: "📦",
    orderBy: ["consejo_popular_id", "circunscripcion_id", "nombre_titular"],
    searchFields: ["nombre_titular", "ci_titular", "campana"], labelFields: ["nombre_titular"],
    fields: [
      fText("campana", "campaña", false, 60).def("Módulo por una vez — CAM Agosto 2026").enLista().buscable(),
      fFK("consejo_popular", "consejo popular", "consejos_populares", true, "PROTECT").enLista(),
      fFK("circunscripcion", "circunscripción", "circunscripciones", false, "PROTECT"),
      fInt("cantidad_beneficiarios", "beneficiarios en la familia", false).def("1").enLista().entre(1, 50),
      fText("nombre_titular", "nombre y apellidos del titular", true, 150).enLista().buscable(),
      fText("ci_titular", "CI del titular", false, 11).buscable(),
      fText("direccion", "dirección particular", false, 200),
      fText("autorizado_nombre", "autorizado: nombre y apellidos", false, 150),
      fText("autorizado_ci", "autorizado: CI", false, 11),
      fBool("autorizado_firma", "firma registrada", false).enLista(),
      fBool("entregado", "entregado", false).enLista(),
      fDate("fecha_entrega", "fecha de entrega", false).nulo().enLista(),
      fArea("observaciones", "observaciones", false),
    ],
    partialUnique: ["campana", "ci_titular"],
    partialWhere: "ci_titular <> ''",
  });
}

function ModeloEntregaModuloEvento(): Model {
  return md({
    key: "eventos_entrega_modulo", app: "modulo",
    name: "evento de entrega de módulo", namePlural: "eventos de entrega de módulo",
    table: "eventos_entrega_modulo", icono: "🗓️",
    orderBy: ["-creado_en"], searchFields: ["notas"], labelFields: ["estado", "notas"],
    fields: [
      fFK("asignacion", "asignación de módulo", "asignaciones_modulo", true, "CASCADE"),
      fChoice("estado", "estado", false,
        ["REGISTRO", "Asignación registrada"],
        ["ENTREGADO", "Entregado"],
        ["PENDIENTE", "Pendiente de entrega"],
        ["NO_LOCALIZADO", "No localizado"],
        ["RECHAZADO", "Rechazado por la familia"],
        ["NOTA", "Nota de seguimiento"],
      ).def("REGISTRO").enLista().conIndice(),
      fArea("notas", "notas", false).enLista(),
      fFK("registrado_por", "registrado por", "usuarios", false, "SET_NULL"),
      fDT("creado_en", "fecha", true).enLista(),
    ],
  });
}

// ── agenda (agenda/models.py) ───────────────────────────────────────────────

function ModeloEventoAgenda(): Model {
  return md({
    key: "eventos_agenda", app: "agenda", menu: true,
    name: "evento de agenda", namePlural: "eventos de agenda",
    table: "eventos_agenda", icono: "📅",
    orderBy: ["fecha", "hora", "prioridad"],
    searchFields: ["titulo", "direccion", "resultado"], labelFields: ["titulo", "fecha"],
    fields: [
      fText("titulo", "título del compromiso", true, 150).enLista().buscable(),
      fChoice("tipo", "tipo", false,
        ["VISITA", "Visita domiciliaria"],
        ["CITA", "Cita en la oficina"],
        ["ENTREGA", "Entrega de medio/ayuda"],
        ["GESTION", "Gestión institucional"],
        ["OTRO", "Otro"],
      ).def("VISITA").enLista().conIndice(),
      fChoice("estado", "estado", false,
        ["PENDIENTE", "Pendiente"],
        ["REALIZADA", "Realizada"],
        ["CANCELADA", "Cancelada"],
        ["REPROGRAMADA", "Reprogramada"],
      ).def("PENDIENTE").enLista().conIndice(),
      fChoice("prioridad", "prioridad", false,
        ["1", "Alta"], ["2", "Media"], ["3", "Baja"],
      ).def("2").enLista().conIndice(),
      fDate("fecha", "fecha", true).enLista(),
      fTime("hora", "hora").enLista(),
      fInt("duracion_min", "duración estimada (min)", false).def("30"),
      fFK("asistenciado", "asistenciado (si aplica)", "atendidos_saf", false, "SET_NULL"),
      fFK("consejo_popular", "consejo popular", "consejos_populares", true, "PROTECT").enLista(),
      fFK("circunscripcion", "circunscripción", "circunscripciones", false, "PROTECT"),
      fText("direccion", "dirección de la actividad", false, 200),
      fFK("asignado_a", "asignado a", "usuarios", false, "SET_NULL").helpTxt("Trabajador social responsable del compromiso."),
      fArea("resultado", "resultado de la actividad", false).helpTxt("Se llena al marcar la actividad como realizada."),
      fDT("creado_en", "creado el", true),
      fDT("actualizado_en", "actualizado el", true),
    ],
  });
}

// ── inventario (inventario/models.py) ───────────────────────────────────────

function ModeloItemInventario(): Model {
  return md({
    key: "items_inventario", app: "inventario", menu: true,
    name: "artículo de inventario", namePlural: "artículos de inventario",
    table: "items_inventario", icono: "🩺",
    orderBy: ["categoria", "nombre"],
    searchFields: ["nombre", "ubicacion_fisica"], labelFields: ["nombre"],
    fields: [
      fText("nombre", "nombre del artículo", true, 150).enLista().buscable(),
      fChoice("categoria", "categoría", true,
        ["AYUDA_TECNICA", "Ayuda técnica"],
        ["MEDICAMENTO", "Medicamento"],
        ["MEDIO_BASICO", "Medio básico / insumo"],
        ["ORTOPEDICO", "Ortopédico"],
        ["OTRO", "Otro"],
      ).enLista().conIndice(),
      fText("unidad_medida", "unidad de medida", false, 30).def("unidad").helpTxt("Ej.: unidad, caja, paquete, litro."),
      fFK("consejo_popular", "consejo popular (ubicación física)", "consejos_populares", true, "PROTECT").enLista(),
      fFK("circunscripcion", "circunscripción", "circunscripciones", false, "PROTECT"),
      fText("ubicacion_fisica", "ubicación física", false, 150).helpTxt("Almacén, unidad SAF, bodega…"),
      fInt("cantidad", "existencia actual", false).def("0").enLista(),
      fInt("stock_minimo", "stock mínimo de alerta", false).def("5").enLista(),
      fDate("fecha_vencimiento", "fecha de vencimiento", false).nulo().enLista().helpTxt("Solo para medicamentos e insumos perecederos."),
      fBool("activo", "activo", true).enLista(),
      fArea("observaciones", "observaciones", false),
    ],
  });
}

function ModeloMovimientoInventario(): Model {
  return md({
    key: "movimientos_inventario", app: "inventario", menu: true,
    name: "movimiento de inventario", namePlural: "movimientos de inventario",
    table: "movimientos_inventario", icono: "🔁",
    orderBy: ["-fecha", "-creado_en"],
    searchFields: ["entregado_a", "documento"], labelFields: ["tipo", "item"],
    fields: [
      fFK("item", "artículo", "items_inventario", true, "CASCADE"),
      fChoice("tipo", "tipo de movimiento", true,
        ["ENTRADA", "Entrada (recepción)"],
        ["SALIDA", "Salida (entrega)"],
        ["AJUSTE", "Ajuste (conteo físico)"],
      ).enLista().conIndice(),
      fInt("cantidad", "cantidad", true).enLista().entre(0, 1000000),
      fDate("fecha", "fecha", true).enLista(),
      fText("entregado_a", "entregado a / recibido de", false, 150).helpTxt("Nombre del beneficiario en salidas o del proveedor en entradas."),
      fText("documento", "documento de respaldo", false, 80).helpTxt("Vale, resolución, nota de entrega…"),
      fFK("realizado_por", "registrado por", "usuarios", false, "SET_NULL"),
      fArea("observaciones", "observaciones", false),
      fDT("creado_en", "creado el", true).enLista(),
    ],
  });
}

// ── mapa (mapa/models.py) ───────────────────────────────────────────────────

function ModeloUbicacionAsistenciado(): Model {
  return md({
    key: "ubicaciones_asistenciado", app: "mapa", menu: true,
    name: "ubicación de asistenciado", namePlural: "ubicaciones de asistenciados",
    table: "ubicaciones_asistenciado", icono: "🗺️",
    orderBy: ["consejo_popular_id", "nombre_vivienda"],
    searchFields: ["nombre_vivienda", "observaciones"], labelFields: ["nombre_vivienda"],
    fields: [
      fFK("atendido", "asistenciado", "atendidos_saf", false, "SET_NULL").helpTxt("Si el caso está registrado en el SAF, enlázalo aquí."),
      fText("nombre_vivienda", "nombre o titular de la vivienda", true, 150).enLista().buscable().helpTxt("Ej.: 'Casa de Juan Pérez' o el nombre del caso."),
      fFK("consejo_popular", "consejo popular", "consejos_populares", true, "PROTECT").enLista(),
      fFK("circunscripcion", "circunscripción", "circunscripciones", false, "PROTECT"),
      fDec("latitud", "latitud").requerido().enLista(),
      fDec("longitud", "longitud").requerido().enLista(),
      fChoice("prioridad", "prioridad", false,
        ["1", "Alta (caso social)"], ["2", "Media"], ["3", "Baja (control)"],
      ).def("2").enLista(),
      fChoice("color", "color del marcador", false,
        ["emerald", "Verde"], ["amber", "Ámbar"], ["rose", "Rojo"],
        ["sky", "Azul"], ["violet", "Violeta"],
      ).def("emerald"),
      fArea("observaciones", "observaciones", false),
      fFK("creado_por", "creado por", "usuarios", false, "SET_NULL"),
      fDT("creado_en", "creado el", true),
      fDT("actualizado_en", "actualizado el", true),
    ],
  });
}

// ── tutoriales (tutoriales/models.py) ───────────────────────────────────────

function ModeloCategoriaTutorial(): Model {
  return md({
    key: "tutoriales_categorias", app: "tutoriales", menu: true,
    name: "categoría de tutoriales", namePlural: "categorías de tutoriales",
    table: "tutoriales_categorias", icono: "📚",
    orderBy: ["orden", "nombre"], searchFields: ["nombre"], labelFields: ["nombre"],
    fields: [
      fText("nombre", "nombre", true, 80).uniq().enLista().buscable(),
      fText("slug", "slug", false, 90).uniq().soloLectura(),
      fText("icono", "icono", false, 8).helpTxt("Emoji que identifica la sección").enLista(),
      fArea("descripcion", "descripción", false),
      fInt("orden", "orden", false).def("0").enLista(),
    ],
  });
}

function ModeloTema(): Model {
  return md({
    key: "tutoriales_temas", app: "tutoriales", menu: true,
    name: "tema", namePlural: "temas",
    table: "tutoriales_temas", icono: "📄",
    orderBy: ["orden", "titulo"], searchFields: ["titulo", "resumen", "contenido"], labelFields: ["titulo"],
    fields: [
      fFK("categoria", "categoría", "tutoriales_categorias", true, "PROTECT").enLista(),
      fText("titulo", "título", true, 180).uniq().enLista().buscable(),
      fText("slug", "slug", false, 200).uniq().soloLectura(),
      fArea("resumen", "resumen", false).helpTxt("Una o dos líneas que resumen el tema, visible en el índice."),
      fArea("contenido", "contenido", true).helpTxt("Mini-markdown del tutorial."),
      fChoice("nivel", "nivel", false,
        ["BASICO", "Básico"], ["INTERMEDIO", "Intermedio"], ["AVANZADO", "Avanzado"],
      ).def("BASICO").enLista().conIndice(),
      fBool("publicado", "publicado", true).enLista(),
      fInt("orden", "orden", false).def("0").enLista(),
      fDT("fecha_creacion", "fecha de creación", true),
      fDT("fecha_modificacion", "fecha de modificación", true),
    ],
  });
}

function ModeloTerminoGlosario(): Model {
  return md({
    key: "tutoriales_glosario", app: "tutoriales", menu: true,
    name: "término del glosario", namePlural: "glosario",
    table: "tutoriales_glosario", icono: "🔤",
    orderBy: ["termino"], searchFields: ["termino", "definicion"], labelFields: ["termino"],
    fields: [
      fText("termino", "término", true, 120).uniq().enLista().buscable(),
      fText("slug", "slug", false, 140).uniq().soloLectura(),
      fArea("definicion", "definición", true),
    ],
  });
}

function ModeloPreguntaFrecuente(): Model {
  return md({
    key: "tutoriales_faq", app: "tutoriales", menu: true,
    name: "pregunta frecuente", namePlural: "preguntas frecuentes",
    table: "tutoriales_faq", icono: "❓",
    orderBy: ["orden", "id"], searchFields: ["pregunta", "respuesta"], labelFields: ["pregunta"],
    fields: [
      fText("pregunta", "pregunta", true, 250).uniq().enLista().buscable(),
      fArea("respuesta", "respuesta", true),
      fInt("orden", "orden", false).def("0").enLista(),
    ],
  });
}

function ModeloFuente(): Model {
  return md({
    key: "tutoriales_fuentes", app: "tutoriales", menu: true,
    name: "fuente documental", namePlural: "fuentes documentales",
    table: "tutoriales_fuentes", icono: "📖",
    orderBy: ["orden", "nombre"], searchFields: ["nombre", "descripcion"], labelFields: ["nombre"],
    fields: [
      fText("nombre", "nombre", true, 180).enLista().buscable(),
      fText("url", "enlace", false, 300),
      fChoice("tipo", "tipo", false,
        ["OFICIAL", "Normativa / oficial"],
        ["ACADEMICA", "Académica"],
        ["PRENSA", "Prensa cubana"],
        ["OTRO", "Otra"],
      ).def("OFICIAL").enLista().conIndice(),
      fArea("descripcion", "descripción", false),
      fInt("orden", "orden", false).def("0").enLista(),
    ],
  });
}

// ── auditoría y control de acceso (models_auditoria.go) ────────────────────

/** Opciones choice para el campo «modelo»: todas las claves de modelos. */
function clavesAuditoria(extra: string[]): Opcion[] {
  return extra.map((k) => ({
    value: k,
    label: k.split("_").map((p) => (p.length > 0 ? p[0].toUpperCase() + p.slice(1) : p)).join(" "),
  }));
}

function ModeloRol(): Model {
  return md({
    key: "roles", app: "cuentas", menu: true, interno: true,
    name: "rol", namePlural: "roles",
    table: "roles", icono: "🎭",
    orderBy: ["nombre"], searchFields: ["nombre", "descripcion"], labelFields: ["nombre"],
    fields: [
      fText("nombre", "nombre del rol", true, 100).uniq().enLista().buscable().helpTxt("Debe coincidir con el campo «rol» de los usuarios (ej. ADMIN, DIRECCION, TRABAJADOR_SOCIAL)."),
      fArea("descripcion", "descripción", false),
      fBool("es_superusuario", "equivale a superusuario", false).enLista().helpTxt("Los roles marcados tienen todos los permisos."),
    ],
  });
}

function ModeloPermiso(claves: string[]): Model {
  return md({
    key: "permisos", app: "cuentas", menu: true, interno: true,
    name: "permiso", namePlural: "permisos",
    table: "permisos", icono: "🔑",
    orderBy: ["rol_id", "modelo"], searchFields: ["modelo"], labelFields: ["modelo"],
    fields: [
      fFK("rol", "rol", "roles", true, "CASCADE").enLista(),
      fChoices("modelo", "modelo", true, clavesAuditoria(claves)).enLista().conIndice(),
      fBool("puede_ver", "puede ver", true).enLista(),
      fBool("puede_crear", "puede crear", false).enLista(),
      fBool("puede_editar", "puede editar", false).enLista(),
      fBool("puede_eliminar", "puede eliminar", false).enLista(),
    ],
    uniqueTogether: [["rol_id", "modelo"]],
  });
}

function ModeloLogEntry(claves: string[]): Model {
  return md({
    key: "logentries", app: "auditoria", menu: true, soloLectura: true, interno: true,
    name: "entrada de registro", namePlural: "entradas de registro",
    table: "logentries", icono: "📜",
    orderBy: ["-creado_en", "-id"],
    searchFields: ["objeto_repr", "usuario_nombre", "mensaje"], labelFields: ["objeto_repr"],
    fields: [
      fFK("usuario", "usuario", "usuarios", false, "SET_NULL").helpTxt("Usuario que realizó la acción (NULL si fue el sistema)."),
      fText("usuario_nombre", "nombre de usuario", false, 150).enLista().buscable().helpTxt("Se conserva aunque el usuario se elimine."),
      fChoices("modelo", "modelo", true, clavesAuditoria(claves)).enLista().conIndice().helpTxt("Tipo de contenido afectado (equivalente a content_type)."),
      fText("objeto_id", "id del objeto", false, 50).enLista().helpTxt("Identificador del registro afectado (object_id)."),
      fText("objeto_repr", "objeto", false, 300).enLista().buscable().helpTxt("Representación legible del objeto (object_repr)."),
      fChoice("accion", "acción", true,
        [ACCION_ADICION, "Añadido"],
        [ACCION_EDICION, "Modificado"],
        [ACCION_ELIMINACION, "Eliminado"],
      ).enLista().conIndice().helpTxt("action_flag: 1 añadido · 2 modificado · 3 eliminado."),
      fArea("mensaje", "mensaje del cambio", false).buscable().helpTxt("Campos modificados (change_message)."),
      fDT("creado_en", "fecha", true).enLista().helpTxt("action_time."),
    ],
  });
}

// ── registro global ─────────────────────────────────────────────────────────

function tieneCampo(m: Model, name: string): boolean {
  return m.fields.some((f) => f.name === name);
}

function promoverSello(m: Model, name: string, index: boolean): void {
  for (const f of m.fields) {
    if (f.name !== name) continue;
    f.orderable = true;
    f.autoNow = true;
    f.readOnly = true;
    if (index) f.index = true;
  }
}

/** Garantiza creado_en/actualizado_en en todos los modelos salvo logentries:
 * la sincronización incremental por modelo es una petición con
 * ?actualizado_desde= (hallazgo H-5 del cliente Android). */
function asegurarSellosTemporales(r: Registro): void {
  for (const m of r.all()) {
    if (m.key === "logentries") continue;
    if (!tieneCampo(m, SELLO_ACTUALIZADO)) {
      m.fields.push(fDT(SELLO_ACTUALIZADO, "actualizado el", true).ordenable().conIndice());
    } else {
      promoverSello(m, SELLO_ACTUALIZADO, true);
    }
    if (m.key === "usuarios") continue; // ya tiene date_joined como sello de alta
    if (!tieneCampo(m, SELLO_CREADO)) {
      m.fields.push(fDT(SELLO_CREADO, "creado el", true).ordenable());
    } else {
      promoverSello(m, SELLO_CREADO, false);
    }
  }
}

let registroGlobal: Registro | null = null;

/** Registro construido una sola vez con los 23 modelos del sistema. */
export function registro(): Registro {
  if (registroGlobal) return registroGlobal;
  const r = new Registro();
  // catálogos
  r.register(ModeloConsejoPopular());
  r.register(ModeloCircunscripcion());
  r.register(ModeloBodega());
  r.register(ModeloUnidadSAF());
  // cuentas
  r.register(ModeloUsuario());
  // prestaciones
  r.register(ModeloPrestacion());
  // saf
  r.register(ModeloAtendidoSAF());
  r.register(ModeloSituacionSAF());
  r.register(ModeloSeguimientoSituacion());
  // módulo alimentario
  r.register(ModeloAsignacionModulo());
  r.register(ModeloEntregaModuloEvento());
  // agenda
  r.register(ModeloEventoAgenda());
  // inventario
  r.register(ModeloItemInventario());
  r.register(ModeloMovimientoInventario());
  // mapa
  r.register(ModeloUbicacionAsistenciado());
  // tutoriales
  r.register(ModeloCategoriaTutorial());
  r.register(ModeloTema());
  r.register(ModeloTerminoGlosario());
  r.register(ModeloPreguntaFrecuente());
  r.register(ModeloFuente());
  // auditoría y control de acceso: se registran al final para incluir todas
  // las claves en las opciones del campo «modelo».
  const claves = [...r.clavesRegistradas(), "logentries", "roles", "permisos"];
  r.register(ModeloRol());
  r.register(ModeloPermiso(claves));
  r.register(ModeloLogEntry(claves));
  asegurarSellosTemporales(r);
  registroGlobal = r;
  return r;
}

// Los clasificadores de negocio se re-exportan (los usan api, mcp y hooks).
export { clasificarSituacion, clasificarTipo };
