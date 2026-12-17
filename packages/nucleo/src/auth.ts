// auth.ts — autenticación de usuarios: bcrypt, sesiones firmadas (cookies
// HMAC) para web y panel, y JWT para el API (port de internal/auth).

import bcrypt from "bcryptjs";
import { createHmac } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { Rec } from "./bd.js";
import { ahoraISO, type Servicio } from "./servicio.js";

export const ERR_CREDENCIALES = "credenciales inválidas";

/** Tipos de token: acceso (Authorization: Bearer) y refresco (solo /auth/refresh). */
export type TipoToken = "access" | "refresh";

export interface ClaimsJWT {
  uid: number;
  usr: string;
  rol: string;
  typ: TipoToken;
  iss: string;
  exp: number;
  iat: number;
}

export interface ConfigAuth {
  jwtSecret: string;
  sessionSecret: string;
  /** horas de vida del token de acceso (24 por defecto) */
  jwtTTLHoras?: number;
  /** días de vida del token de refresco, con rotación (30 por defecto) */
  refreshTTLDias?: number;
}

const SESSION_TTL_HORAS = 12;
const ISSUER = "seguridad-social-microservicios";

export class GestorAuth {
  private jwtKey: Uint8Array;
  private jwtTTLSeg: number;
  private refreshTTLSeg: number;

  constructor(
    private svc: Servicio,
    private cfg: ConfigAuth,
  ) {
    if (!cfg.jwtSecret || !cfg.sessionSecret) {
      throw new Error("auth: se requieren jwtSecret y sessionSecret");
    }
    this.jwtKey = new TextEncoder().encode(cfg.jwtSecret);
    this.jwtTTLSeg = (cfg.jwtTTLHoras && cfg.jwtTTLHoras > 0 ? cfg.jwtTTLHoras : 24) * 3600;
    this.refreshTTLSeg = (cfg.refreshTTLDias && cfg.refreshTTLDias > 0 ? cfg.refreshTTLDias : 30) * 86400;
  }

  /** Valida usuario+contraseña contra la BD y devuelve el usuario.
   * La búsqueda es EXACTA (igualdad, no LIKE). */
  async autenticar(username: string, password: string): Promise<Rec> {
    const u = await this.svc.usuarioPorLogin(username);
    if (!u) throw new Error(ERR_CREDENCIALES);
    if (u["is_active"] !== true) throw new Error(ERR_CREDENCIALES);
    const hash = typeof u["password"] === "string" ? u["password"] : "";
    const ok = await bcrypt.compare(password, hash);
    if (!ok) throw new Error(ERR_CREDENCIALES);
    // sella last_login sin generar LogEntry (sello interno)
    try {
      await this.svc.actualizar({ sinAuditoria: true }, "usuarios", Number(u["id"]), {
        last_login: ahoraISO(),
      });
    } catch {
      // nunca bloquea el login
    }
    return u;
  }

  // ── Sesiones firmadas (cookie HMAC, sin estado) ─────────────────────────

  /** Genera el valor de cookie "userID.expira.firma". */
  firmarSesion(userID: number): string {
    const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_HORAS * 3600;
    const payload = `${userID}.${exp}`;
    const mac = createHmac("sha256", this.cfg.sessionSecret).update(payload).digest("base64url");
    return `${payload}.${mac}`;
  }

  /** Valida la cookie y devuelve el userID. */
  verificarSesion(valor: string): number {
    const parts = valor.split(".");
    if (parts.length !== 3) throw new Error("sesión inválida");
    const payload = `${parts[0]}.${parts[1]}`;
    const want = createHmac("sha256", this.cfg.sessionSecret).update(payload).digest("base64url");
    if (want !== parts[2]) throw new Error("firma de sesión inválida");
    const exp = Number(parts[1]);
    if (!Number.isFinite(exp) || Date.now() / 1000 > exp) throw new Error("sesión expirada");
    const uid = Number(parts[0]);
    if (!Number.isFinite(uid)) throw new Error("sesión inválida");
    return uid;
  }

  /** Carga el usuario a partir de la cookie firmada. */
  async usuarioDeSesion(valor: string): Promise<Rec> {
    const uid = this.verificarSesion(valor);
    const u = await this.svc.obtener("usuarios", uid);
    if (!u || u["is_active"] !== true) throw new Error(ERR_CREDENCIALES);
    return u;
  }

  // ── JWT para el API REST ────────────────────────────────────────────────

  /** Token de ACCESO para el usuario (24 h por defecto). */
  async emitirJWT(u: Rec): Promise<string> {
    return this.emitirToken(u, "access", this.jwtTTLSeg);
  }

  /** Token de REFRESCO de larga vida (30 días). Rotación: cada /auth/refresh
   * devuelve uno nuevo; los anteriores caducan solos. */
  async emitirRefreshJWT(u: Rec): Promise<string> {
    return this.emitirToken(u, "refresh", this.refreshTTLSeg);
  }

  private async emitirToken(u: Rec, tipo: TipoToken, ttlSeg: number): Promise<string> {
    let rol = typeof u["rol"] === "string" ? u["rol"] : "";
    if (rol === "Administrador") rol = "ADMIN";
    return new SignJWT({ uid: Number(u["id"]), usr: String(u["username"] ?? ""), rol, typ: tipo })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeg)
      .setIssuer(ISSUER)
      .sign(this.jwtKey);
  }

  async verificarJWT(token: string): Promise<ClaimsJWT> {
    let res: Awaited<ReturnType<typeof jwtVerify>>;
    try {
      res = await jwtVerify(token, this.jwtKey, { issuer: ISSUER, algorithms: ["HS256"] });
    } catch {
      throw new Error("token inválido");
    }
    const p = res.payload as Record<string, unknown>;
    if (typeof p["uid"] !== "number" || (p["typ"] !== "access" && p["typ"] !== "refresh")) {
      throw new Error("claims inválidos");
    }
    return {
      uid: p["uid"],
      usr: String(p["usr"] ?? ""),
      rol: String(p["rol"] ?? ""),
      typ: p["typ"] as TipoToken,
      iss: String(p["iss"] ?? ISSUER),
      exp: typeof p["exp"] === "number" ? p["exp"] : 0,
      iat: typeof p["iat"] === "number" ? p["iat"] : 0,
    };
  }

  /** Valida el token de ACCESO y carga el usuario completo desde la BD
   * (permisos vigentes por rol, no los del token). El token de refresco NO
   * sirve para llamar al API. */
  async usuarioDeJWT(token: string): Promise<Rec> {
    const c = await this.verificarJWT(token);
    if (c.typ === "refresh") {
      throw new Error("se requiere un token de acceso (el de refresco solo sirve en /auth/refresh)");
    }
    const u = await this.svc.obtener("usuarios", c.uid);
    if (!u || u["is_active"] !== true) throw new Error(ERR_CREDENCIALES);
    return u;
  }

  /** Valida un token de REFRESCO y devuelve el usuario si sigue activo. */
  async usuarioDeRefresh(token: string): Promise<Rec> {
    const c = await this.verificarJWT(token);
    if (c.typ !== "refresh") throw new Error("se requiere un token de refresco");
    const u = await this.svc.obtener("usuarios", c.uid);
    if (!u || u["is_active"] !== true) throw new Error(ERR_CREDENCIALES);
    return u;
  }
}

/** PuedeAccederPanel: true si el usuario puede entrar al panel admin
 * (equivalente a is_staff de Django). */
export function puedeAccederPanel(u: Rec | null): boolean {
  if (!u) return false;
  if (u["is_active"] !== true) return false;
  if (u["is_staff"] === true || u["is_superuser"] === true) return true;
  const rol = typeof u["rol"] === "string" ? u["rol"] : "";
  return rol === "ADMIN" || rol === "Administrador";
}

/** EsAdmin: true si el usuario es administrador pleno. */
export function esAdmin(u: Rec | null): boolean {
  if (!u) return false;
  if (u["is_superuser"] === true) return true;
  const rol = typeof u["rol"] === "string" ? u["rol"] : "";
  return rol === "ADMIN" || rol === "Administrador";
}
