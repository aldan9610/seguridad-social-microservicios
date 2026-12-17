// excelio.ts — exportación e importación de Excel (.xlsx) dirigida por los
// metadatos del registro (port de internal/excelio con ExcelJS en lugar de
// excelize). Los FK se exportan como columna de id (re-importable) más una
// columna informativa «(etiqueta)» que el importador ignora.

import ExcelJS from "exceljs";
import type { Field, Opc, Rec, Servicio } from "@seguridad-social/nucleo";

export interface LibroExportado {
  buffer: ArrayBuffer;
  nombre: string;
}

function nombreMarcaTiempo(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Genera un .xlsx con todos los registros del modelo, recorriendo el listado
 * por páginas de 500 (hallazgo H-8: una página enorme se recortaba a 50). */
export async function exportarExcel(svc: Servicio, key: string): Promise<LibroExportado> {
  const m = svc.modelo(key);
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet("Datos");

  // encabezados: id + campos (+ etiqueta legible tras cada FK)
  const encabezados: string[] = ["id"];
  for (const f of m.fields) {
    encabezados.push(f.label);
    if (f.type === "fk") encabezados.push(`${f.label} (etiqueta)`);
  }
  const filaEnc = hoja.addRow(encabezados);
  filaEnc.font = { bold: true, color: { argb: "FFFFFFFF" } };
  filaEnc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2F6F4F" } };

  const pagTam = 500;
  let exportadas = 0;
  for (let pagina = 1; ; pagina++) {
    const { filas, total } = await svc.listar(key, { page: pagina, pageSize: pagTam, order: ["id"] });
    for (const rec of filas) {
      const valores: unknown[] = [rec["id"]];
      for (const f of m.fields) {
        valores.push(rec[f.name] ?? "");
        if (f.type === "fk") valores.push(rec[`${f.name}_label`] ?? "");
      }
      hoja.addRow(valores);
    }
    exportadas += filas.length;
    if (filas.length < pagTam || exportadas >= total) break;
  }

  const buffer = await libro.xlsx.writeBuffer();
  return { buffer: buffer as ArrayBuffer, nombre: `${key}-${nombreMarcaTiempo()}.xlsx` };
}

/** Resultado de una importación. */
export interface ResultadoImport {
  insertados: number;
  /** filas con id existente (upsert, hallazgo H-8) */
  actualizados: number;
  errores: string[];
}

const VERDADEROS = new Set(["sí", "si", "true", "1", "x", "sí ✓"]);

/** Lee un .xlsx (encabezado = etiquetas o nombres de campos) y hace UPSERT
 * por la columna «id». Las celdas booleanas vacías no fuerzan false: dejan
 * que el valor por defecto del modelo se aplique. */
export async function importarExcel(
  svc: Servicio,
  opc: Opc,
  key: string,
  datos: ArrayBuffer,
): Promise<ResultadoImport> {
  const m = svc.modelo(key);
  const libro = new ExcelJS.Workbook();
  try {
    await libro.xlsx.load(datos);
  } catch {
    throw new Error("no se pudo abrir el Excel");
  }
  const hoja = libro.worksheets[0];
  if (!hoja) throw new Error("el libro no tiene hojas");
  const total = hoja.rowCount ?? 0;
  if (total < 2) return { insertados: 0, actualizados: 0, errores: [] };

  // mapea encabezados → campos; la columna id es la clave de emparejamiento
  const cabe = ((hoja.getRow(1).values as unknown[]) ?? [])
    .slice(1)
    .map((v) => String(v ?? "").trim());
  const mapa = new Map<number, Field>();
  let idxID = -1;
  cabe.forEach((h, i) => {
    if (h === "id" || h === "ID") {
      idxID = i;
      return;
    }
    const fld = m.fields.find((f) => f.label === h || f.name === h);
    if (fld) mapa.set(i, fld);
  });

  const res: ResultadoImport = { insertados: 0, actualizados: 0, errores: [] };
  for (let n = 2; n <= total; n++) {
    const vals = (hoja.getRow(n).values as unknown[]) ?? [];
    const data: Rec = {};
    for (const [i, fld] of mapa) {
      if (fld.autoNow || fld.readOnly) continue; // sellos: los gestiona el servidor
      const celda = String(vals[i + 1] ?? "").trim();
      if (fld.type === "bool") {
        if (celda === "") continue; // vacío: se respeta el valor por defecto
        data[fld.name] = VERDADEROS.has(celda.toLowerCase());
      } else {
        if (celda === "") continue; // vacío: opcional queda NULL; obligatorio fallará
        data[fld.name] = celda;
      }
    }
    // clave de emparejamiento: id existente → actualiza (exportar→editar→importar)
    let idFila = 0;
    if (idxID >= 0) {
      const num = Number(String(vals[idxID + 1] ?? "").trim());
      if (Number.isFinite(num) && num > 0) idFila = Math.trunc(num);
    }
    if (idFila > 0 && (await svc.obtener(key, idFila)) !== null) {
      const { errores } = await svc.actualizar(opc, key, idFila, data);
      if (errores.length > 0) res.errores.push(`fila ${n}: ${errores.join("; ")}`);
      else res.actualizados++;
      continue;
    }
    const { errores } = await svc.crear(opc, key, data);
    if (errores.length > 0) res.errores.push(`fila ${n}: ${errores.join("; ")}`);
    else res.insertados++;
  }
  return res;
}
