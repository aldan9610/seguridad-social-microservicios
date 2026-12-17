// campos.ts — constructores de campos encadenables (port de fields.go)
// y utilidades: Slugify y los clasificadores de negocio (Prestacion.clasificar_tipo,
// Atendido.clasificar_situacion del proyecto Django original).

import type { Field, Opcion, TipoCampo } from "./tipos.js";

/** Campo mutable con modificadores encadenables, estilo Go. */
export class Campo implements Field {
  name: string;
  label: string;
  type: TipoCampo;
  choices: Opcion[] = [];
  fkModel?: string;
  required: boolean;
  maxLen?: number;
  help?: string;
  default?: string;
  list = false;
  search = false;
  orderable = false;
  readOnly = false;
  autoNow = false;
  index = false;
  unique = false;
  nullable = false;
  onDelete = "";
  writeOnly = false;
  min?: number;
  max?: number;

  constructor(init: Partial<Field> & { name: string; label: string; type: TipoCampo }) {
    this.name = init.name;
    this.label = init.label;
    this.type = init.type;
    this.choices = init.choices ?? [];
    this.fkModel = init.fkModel;
    this.required = init.required ?? false;
    this.maxLen = init.maxLen;
    this.help = init.help;
    this.default = init.default;
    this.list = init.list ?? false;
    this.search = init.search ?? false;
    this.orderable = init.orderable ?? false;
    this.readOnly = init.readOnly ?? false;
    this.autoNow = init.autoNow ?? false;
    this.index = init.index ?? false;
    this.unique = init.unique ?? false;
    this.nullable = init.nullable ?? false;
    this.onDelete = init.onDelete ?? "";
    this.writeOnly = init.writeOnly ?? false;
    this.min = init.min;
    this.max = init.max;
  }

  def(d: string): this {
    this.default = d;
    return this;
  }
  helpTxt(h: string): this {
    this.help = h;
    return this;
  }
  enLista(): this {
    this.list = true;
    return this;
  }
  buscable(): this {
    this.search = true;
    return this;
  }
  ordenable(): this {
    this.orderable = true;
    return this;
  }
  soloLectura(): this {
    this.readOnly = true;
    return this;
  }
  conIndice(): this {
    this.index = true;
    return this;
  }
  uniq(): this {
    this.unique = true;
    return this;
  }
  nulo(): this {
    this.nullable = true;
    return this;
  }
  entre(min: number, max: number): this {
    this.min = min;
    this.max = max;
    return this;
  }
  requerido(): this {
    this.required = true;
    return this;
  }
}

export function fText(name: string, label: string, req: boolean, maxLen: number): Campo {
  return new Campo({ name, label, type: "text", required: req, maxLen, orderable: true });
}

export function fArea(name: string, label: string, req: boolean): Campo {
  return new Campo({ name, label, type: "textarea", required: req });
}

export function fEmail(name: string, label: string): Campo {
  return new Campo({ name, label, type: "email", maxLen: 254 });
}

export function fPassword(name: string, label: string): Campo {
  return new Campo({ name, label, type: "password", required: true, maxLen: 128, writeOnly: true });
}

export function fInt(name: string, label: string, req: boolean): Campo {
  return new Campo({ name, label, type: "int", required: req, orderable: true });
}

export function fDec(name: string, label: string): Campo {
  return new Campo({ name, label, type: "decimal", orderable: true });
}

export function fBool(name: string, label: string, def: boolean): Campo {
  return new Campo({ name, label, type: "bool", default: def ? "true" : "false" });
}

export function fDate(name: string, label: string, req: boolean): Campo {
  return new Campo({ name, label, type: "date", required: req, orderable: true });
}

export function fDT(name: string, label: string, auto: boolean): Campo {
  const f = new Campo({ name, label, type: "datetime" });
  if (auto) {
    f.autoNow = true;
    f.readOnly = true;
  } else {
    f.nullable = true;
  }
  return f;
}

export function fTime(name: string, label: string): Campo {
  return new Campo({ name, label, type: "time", nullable: true });
}

export function fChoice(name: string, label: string, req: boolean, ...choices: [string, string][]): Campo {
  const f = new Campo({ name, label, type: "choice", required: req, orderable: true });
  f.choices = choices.map(([value, lab]) => ({ value, label: lab }));
  return f;
}

export function fChoices(name: string, label: string, req: boolean, ops: Opcion[]): Campo {
  const f = new Campo({ name, label, type: "choice", required: req, orderable: true });
  f.choices = [...ops];
  return f;
}

export function fFK(name: string, label: string, model: string, req: boolean, onDelete: string): Campo {
  return new Campo({ name, label, type: "fk", fkModel: model, required: req, onDelete, orderable: true });
}

// ── Utilidades de negocio ───────────────────────────────────────────────────

/** Slugify genera un slug simple (equivalente a slugify de Django). */
export function slugify(s: string): string {
  const repl: Record<string, string> = {
    á: "a", é: "e", í: "i", ó: "o", ú: "u", ñ: "n",
    Á: "a", É: "e", Í: "i", Ó: "o", Ú: "u", Ñ: "n",
    ü: "u", " ": "-", _: "-",
  };
  const bajo = s.trim().toLowerCase();
  let out = "";
  for (const ch of bajo) {
    if (repl[ch] !== undefined) out += repl[ch];
    else if (/[a-z0-9-]/.test(ch)) out += ch;
  }
  while (out.includes("--")) out = out.replaceAll("--", "-");
  return out.replace(/^-+|-+$/g, "");
}

/** ClasificarTipo normaliza los códigos sueltos de la hoja de prestaciones. */
export function clasificarTipo(raw: string): string {
  const r = raw.replaceAll("\n", " ").trim().toUpperCase();
  if (r === "" || r.startsWith("-")) return "OTRO";
  if (r.includes("/")) return r.includes("COMB") ? "COMBINADA" : "PENSION";
  if (r.includes("COMB") || r.includes(" Y ")) return "COMBINADA";
  if (r.startsWith("PMT")) return "PENSION";
  if (r === "DB") return "SUBSIDIO";
  return "OTRO";
}

/** ClasificarSituacion normaliza la situación del atendido SAF. */
export function clasificarSituacion(raw: string): string {
  let r = raw.trim().toUpperCase();
  r = r.replace(/^[. ]+/, "");
  r = r.replaceAll("JUB.", "JUB");
  if (r.startsWith("NO JUB")) return "NO_JUBILADO";
  if (r.startsWith("JUB")) return "JUBILADO";
  if (r.includes("SOC")) return "CASO_SOCIAL";
  if (r.startsWith("DISC")) return "DISCAPACITADO";
  if (r.startsWith("PMT")) return "PMT";
  if (r.startsWith("ASISTEN")) return "ASISTENCIA";
  return "OTRO";
}
