// FLITO torre de control por cliente — el ZIP de «Mis trámites» del enlace público (Épica #14682, ADR-0058 addendum
// 2026-12-17, diseño §13.9). Reemplaza al ZIP consolidado de D12.
//
//   RN-TC-T12 El ZIP sale de LA MISMA fuente que la lista (`soportesPublicosDeTramites`): lo que el cliente ve como chip —con
//             los SOAT heredados y los impuestos compartidos— es lo que puede llevarse, sin que lista y ZIP vuelvan a
//             divergir. UN ARCHIVO POR SOPORTE, en UNA CARPETA POR TRÁMITE (`PLACA - ID_FLIT`; sin placa, `SIN-PLACA`),
//             con el nombre de la descarga individual (`sanearNombreArchivo`) y desempate `-2`, `-3` DENTRO de la carpeta.
//             Ya no hay consolidación a un PDF por trámite (sigue en Gestión/Impuestos/SOAT, que no cambian).
//             Entran la factura de venta del vehículo y el recibo de caja del impuesto (`flito_soportes`, tipos
//             `factura_venta_soporte` / `recibo_caja_impuesto` del contrato); NUNCA la factura de FLIT
//             (`facturaVentaFlitId`: dinero), facturas electrónicas, comprobantes, conciliación ni la foto del propietario:
//             la lista blanca origen × tipo (D10) es la de `soportes-publicos.ts` y este archivo no la ensancha.
//             Los tipos de ZIP ↔ (origen, tipo) salen de `SOPORTES_POR_TIPO_ZIP_TORRE_CLIENTE` (shared-types).
//             Presupuesto de bytes como el ZIP general (`FLITO_ZIP_SOPORTES_MAX_BYTES`; acta = cupo declarado) → 422.
//   Aviso     Las cabeceras `X-Soportes-*` son VERDADERAS antes del primer byte: cada documento se abre y se descarta
//             (primer trozo) ANTES de emitir. Lo ilegible se omite y se CUENTA (`omitidos`); no tumba el ZIP. Sin nada
//             legible → 409 `zip_sin_soportes`, igual que «sin soportes» y que un id ajeno (sin oráculo, RN-TC-T7).
//   Logs      Solo el nombre del error y conteos: nunca la placa, el `soporteId`, el `storageKey` ni el token.
import type { Readable } from 'node:stream';
import { tipoZipDeSoporteTorreCliente, type TipoZipTorreCliente } from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';
import { getEntityDocumentStream } from '../../services/storage.js';
import { soportesPublicosDeTramites, type SoportePublicoInterno } from '../../shared/soportes/soportes-publicos.js';
import {
  ZipDemasiadoGrandeError, ZipSinSoportesError, asomarse, clasificarBytes, nombrePorPlaca, type EntradaZip,
} from '../../shared/soportes/soportes-zip.js';
import { CUPO_DOCUMENTO_LOGISTICA_BYTES } from '../../shared/soportes/soportes-zip-logistica.js';
import type { AlcancePublico } from './flito-torre-cliente.bloques.js';
import { sanearNombreArchivo } from './flito-torre-cliente.public.comun.js';
import { identidadesZipCliente } from './flito-torre-cliente.tramites.service.js';

const log = loggerFor('flito-torre-cliente');

/** Cuántos documentos se verifican a la vez antes de emitir (I/O de storage, sin traer el archivo entero). */
export const CONCURRENCIA_SONDEO_ZIP = 8;

/** Lo que `entradasZipCliente` entrega a la ruta. `entradas` NUNCA está vacía (si no hay nada, lanza el 409). */
export interface ZipTorreCliente {
  /** Un archivo por soporte LEÍBLE, ya con carpeta y nombre desempatados. */
  entradas: EntradaZip[];
  /** Trámites pedidos que son de la concesión (los ajenos no cuentan ni se distinguen). Solo para el rastro PII. */
  autorizados: number;
  /** Documentos de los tipos pedidos que se encontraron y no se pudieron leer (cabecera `X-Soportes-Omitidos`). */
  omitidos: number;
}

/** `PLACA - ID_FLIT` sin separadores de ruta (`sanearNombreArchivo`); sin placa, `SIN-PLACA`. */
export function nombreCarpetaTramite(placa: string | null, idFlit: string | null): string {
  const id = idFlit?.trim() ? sanearNombreArchivo(idFlit).slice(0, 60) : '';
  return id ? `${nombrePorPlaca(placa)} - ${id}` : nombrePorPlaca(placa);
}

/** `Nombre.pdf` → `{ stem: 'Nombre', ext: 'pdf' }`; sin extensión en el nombre, `ext: null`. */
function partirNombre(nombreArchivo: string): { stem: string; ext: string | null } {
  const limpio = sanearNombreArchivo(nombreArchivo);
  const m = /^(.+)\.([A-Za-z0-9]{1,8})$/.exec(limpio);
  return m ? { stem: m[1]!, ext: m[2]! } : { stem: limpio, ext: null };
}

/** Bytes que se presupuestan para el soporte (el acta no guarda tamaño: cupo declarado, como el ZIP general). */
const bytesDe = (s: SoportePublicoInterno): number =>
  s.origen === 'logistica' ? CUPO_DOCUMENTO_LOGISTICA_BYTES : Number(s.tamanoBytes) || 0;

/** Abre el documento, mira el primer trozo y lo descarta: `null` si no se puede abrir o está vacío. */
async function asomarDocumento(storageKey: string): Promise<Buffer | null> {
  let stream: Readable | null = null;
  try {
    stream = await getEntityDocumentStream(storageKey) as unknown as Readable;
    const cabeza = await asomarse(stream);
    return cabeza && cabeza.length > 0 ? cabeza : null;
  } catch (e) {
    log.warn({ err: e instanceof Error ? e.name : undefined }, 'soporte ilegible: se omite del ZIP de la torre del cliente');
    return null;
  } finally {
    stream?.destroy();
  }
}

/** `map` con concurrencia acotada, en el orden de entrada. */
async function mapAcotado<T, R>(items: readonly T[], limite: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const salida = new Array<R>(items.length);
  let i = 0;
  const trabajador = async (): Promise<void> => {
    for (;;) {
      const k = i; i += 1;
      if (k >= items.length) return;
      salida[k] = await f(items[k]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, items.length) }, trabajador));
  return salida;
}

interface Candidato { tramiteId: string; carpeta: string; tipoZip: TipoZipTorreCliente; s: SoportePublicoInterno }

/**
 * RN-TC-T12: las entradas del ZIP, o el 409/422.
 * @throws ZipSinSoportesError  ningún trámite de la concesión aporta un documento legible de los tipos pedidos.
 * @throws ZipDemasiadoGrandeError  la suma de bytes (declarados) se pasa de `FLITO_ZIP_SOPORTES_MAX_BYTES`.
 */
export async function entradasZipCliente(
  alc: AlcancePublico, tramiteIds: readonly string[], tipos: readonly TipoZipTorreCliente[],
): Promise<ZipTorreCliente> {
  const pedidos = new Set<TipoZipTorreCliente>(tipos);
  // (a) la frontera: solo trámites de la concesión, en orden estable (creado asc, id).
  const tramites = await identidadesZipCliente(alc, [...new Set(tramiteIds)]);
  // (b) la misma lectura que la lista (heredados y compartidos incluidos).
  const publicos = tramites.length > 0 ? await soportesPublicosDeTramites(tramites.map((t) => t.id)) : new Map<string, SoportePublicoInterno[]>();

  // (c) los de los tipos pedidos, de más antiguo a más reciente (el más antiguo se queda con el nombre limpio).
  const candidatos: Candidato[] = [];
  const carpetas = new Map<string, number>();
  for (const t of tramites) {
    const vistos = new Set<string>();
    const propios = (publicos.get(t.id) ?? [])
      .filter((s) => { const z = tipoZipDeSoporteTorreCliente(s.origen, s.tipo); return z !== null && pedidos.has(z); })
      .sort((a, b) => a.subidoEn.localeCompare(b.subidoEn) || a.id.localeCompare(b.id));
    const base = nombreCarpetaTramite(t.placa, t.idFlit);
    const n = (carpetas.get(base) ?? 0) + 1;
    const carpeta = n === 1 ? base : `${base}-${n}`;
    for (const s of propios) {
      if (vistos.has(s.id)) continue;
      vistos.add(s.id);
      candidatos.push({ tramiteId: t.id, carpeta, tipoZip: tipoZipDeSoporteTorreCliente(s.origen, s.tipo)!, s });
    }
    if (propios.length > 0) carpetas.set(base, n);
  }
  if (candidatos.length === 0) throw new ZipSinSoportesError();

  const topeBytes = env.FLITO_ZIP_SOPORTES_MAX_BYTES;
  if (candidatos.reduce((acc, c) => acc + bytesDe(c.s), 0) > topeBytes) throw new ZipDemasiadoGrandeError(topeBytes);

  // (d) cada documento se abre ANTES del primer byte: así las cabeceras del aviso son ciertas.
  const cabezas = await mapAcotado(candidatos, CONCURRENCIA_SONDEO_ZIP, (c) => asomarDocumento(c.s.storageKey));
  const usados = new Set<string>();
  const entradas: EntradaZip[] = [];
  let omitidos = 0;
  candidatos.forEach((c, i) => {
    const cabeza = cabezas[i];
    if (!cabeza) { omitidos += 1; return; }
    const { stem, ext: extNombre } = partirNombre(c.s.nombreArchivo);
    const ext = extNombre ?? clasificarBytes(cabeza) ?? 'bin';
    let stemUnico = stem;
    for (let n = 2; usados.has(`${c.carpeta}/${stemUnico}.${ext}`.toLowerCase()); n += 1) stemUnico = `${stem}-${n}`;
    usados.add(`${c.carpeta}/${stemUnico}.${ext}`.toLowerCase());
    const storageKey = c.s.storageKey;
    entradas.push({
      nombreBase: `${c.carpeta}/${stemUnico}`, nombreRegistro: c.carpeta, tipo: c.tipoZip, registroId: c.tramiteId,
      bytes: bytesDe(c.s),
      abrir: async () => ({ stream: await getEntityDocumentStream(storageKey) as unknown as Readable, extension: ext }),
    });
  });
  if (entradas.length === 0) { log.error({ omitidos }, 'ZIP de la torre del cliente sin ningún documento legible'); throw new ZipSinSoportesError(); }
  return { entradas, autorizados: tramites.length, omitidos };
}
