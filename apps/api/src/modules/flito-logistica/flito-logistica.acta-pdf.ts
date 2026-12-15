// FLITO Logística — PDF del acta (tabla + dos firmas) (HU #14108 / #14112, ADR-0030 §9 y §11).
// La cédula del firmante se imprime COMPLETA (Q6b). Se descifra solo aquí; los DTO no la llevan.
// Cada generación con cédula y cada descarga registran `logPiiAccess` (NQ4).
// Épica #15021 (ADR-0062 (e), §13.6): la firma confirmada con la sesión se imprime «Confirmado en FLITO por
// <usuario>, <fecha>»; cada fila dice su tipo de documento y la placa no deja vacíos N.º licencia / N.º LT.
// Épica #15021 (B4): «Dirección de entrega» imprime la copia completa del acta (dirección, municipio e indicaciones),
// partida al ancho de la página. El teléfono del contacto NO se imprime.

import { and, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Request } from 'express';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { TipoDocumentoLogistica } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoLogisticaActaFirmas, flitoLogisticaActas, flitoLogisticaDocumentos,
  flitoLogisticaRecogidaFirmantes, organismosTransitoConfig, vehicles,
} from '../../db/schema.js';
import { getEntityDocumentStream, presignedGetEntityDocument, uploadEntityDocument } from '../../services/storage.js';
import { piiDecryptFailuresTotal } from '../../shared/metrics.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { sanWinAnsi } from '../tramites/docs/pdf-utils.js';
import { revelarDocumento } from './flito-logistica.cifrado.js';
import { LogisticaError } from './flito-logistica.base.js';

async function embeberFirma(pdf: PDFDocument, key: string): Promise<Awaited<ReturnType<PDFDocument['embedPng']>> | null> {
  try {
    const chunks: Buffer[] = [];
    for await (const c of await getEntityDocumentStream(key)) chunks.push(c as Buffer);
    return await pdf.embedPng(Buffer.concat(chunks));
  } catch { return null; }
}

type TablaCedula = 'flito_logistica_acta_firmas' | 'flito_logistica_recogida_firmantes';

/** `table` es la tabla real de la fila, para la métrica. La AAD siempre nombra `flito_logistica_acta_firmas`. */
export function revelarONulo(cifrado: string, firmaId: string, table: TablaCedula): string | null {
  try {
    return revelarDocumento(cifrado, firmaId);
  } catch {
    piiDecryptFailuresTotal.inc({ table, column: 'documento_cifrado' });
    return null;
  }
}

/** Cédula completa del firmante: cifrado de `recibe` / firmante de organismo; fallback al legado en claro. */
async function cedulaDelFirmante(cab: {
  punto: string | null; firmanteId: string | null; recibeCifrado: string | null; recibeFirmaId: string | null;
  receptorDocumento: string | null;
}): Promise<{ documento: string | null; nombreOrganismo: string | null }> {
  if (cab.punto === 'organismo' && cab.firmanteId) {
    const [f] = await db.select({
      id: flitoLogisticaRecogidaFirmantes.id, cifrado: flitoLogisticaRecogidaFirmantes.documentoCifrado,
      nombre: flitoLogisticaRecogidaFirmantes.nombre,
    }).from(flitoLogisticaRecogidaFirmantes).where(eq(flitoLogisticaRecogidaFirmantes.id, cab.firmanteId)).limit(1);
    if (f?.cifrado) return { documento: revelarONulo(f.cifrado, f.id, 'flito_logistica_recogida_firmantes'), nombreOrganismo: f.nombre };
    return { documento: null, nombreOrganismo: f?.nombre ?? null };
  }
  if (cab.recibeCifrado && cab.recibeFirmaId) {
    return { documento: revelarONulo(cab.recibeCifrado, cab.recibeFirmaId, 'flito_logistica_acta_firmas'), nombreOrganismo: null };
  }
  const claro = cab.receptorDocumento?.trim();
  return { documento: claro || null, nombreOrganismo: null };
}

/** Rótulo corto de la columna «Documento» (el de shared-types no cabe en la tabla). */
const TIPO_CORTO: Record<TipoDocumentoLogistica, string> = { licencia_transito: 'Licencia', placa: 'Placa', otro: 'Otro' };

const fechaActa = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ');

/** Texto libre (la libreta) para Helvetica: WinAnsi (`sanWinAnsi`) y sin controles ni saltos de línea. */
const esControl = (ch: string) => { const c = ch.charCodeAt(0); return c < 0x20 || (c >= 0x7f && c <= 0x9f); };
const textoPdf = (s: string) => Array.from(sanWinAnsi(s), (ch) => (esControl(ch) ? ' ' : ch)).join('').replace(/\s+/g, ' ').trim();

/** Parte `texto` en líneas de hasta `ancho` puntos, por palabras (una palabra más ancha que la línea se corta). */
export function partirEnLineas(texto: string, ancho: number, medir: (s: string) => number): string[] {
  const lineas: string[] = [];
  let actual = '';
  for (const palabra of texto.split(' ').filter(Boolean)) {
    const candidata = actual ? `${actual} ${palabra}` : palabra;
    if (medir(candidata) <= ancho) { actual = candidata; continue; }
    if (actual) lineas.push(actual);
    actual = palabra;
    while (actual.length > 1 && medir(actual) > ancho) {
      let corte = actual.length - 1;
      while (corte > 1 && medir(actual.slice(0, corte)) > ancho) corte--;
      lineas.push(actual.slice(0, corte));
      actual = actual.slice(corte);
    }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

/** ADR-0062 (e): la firma de la sesión no lleva imagen; lo que la respalda es quién y cuándo (la IP, en `audit()`). */
function confirmadaConSesion(modo: string | null, nombre: string | null, firmadoEn: Date | null): string | null {
  if (modo !== 'sesion') return null;
  const quien = nombre?.trim() || '—';
  return `Confirmado en FLITO por ${quien.length > 40 ? `${quien.slice(0, 39)}…` : quien}${firmadoEn ? `, ${fechaActa(firmadoEn)}` : ''}`;
}

const firmaEntregaTabla = alias(flitoLogisticaActaFirmas, 'firma_entrega');

/** Genera el PDF del acta (empresa, tabla de documentos, dos firmas), lo sube y fija pdfStorageKey (CA-13). */
export async function generarActaPdf(actaId: string, req?: Request): Promise<string> {
  const [cab] = await db.select({
    companiaNombre: clients.name, direccion: flitoLogisticaActas.direccionEntrega,
    municipio: flitoLogisticaActas.direccionMunicipio, indicaciones: flitoLogisticaActas.direccionIndicaciones,
    contactoNombre: flitoLogisticaActas.contactoNombre, creadoEn: flitoLogisticaActas.createdAt,
    firmaEntregaKey: flitoLogisticaActas.firmaEntregaStorageKey, entregaNombre: flitoLogisticaActas.entregaNombre,
    firmaRecibeKey: flitoLogisticaActas.firmaStorageKey, receptorNombre: flitoLogisticaActas.receptorNombre,
    receptorDocumento: flitoLogisticaActas.receptorDocumento, entregadoEn: flitoLogisticaActas.entregadoEn,
    punto: flitoLogisticaActas.punto, firmanteId: flitoLogisticaActas.firmanteId,
    recibeCifrado: flitoLogisticaActaFirmas.documentoCifrado, recibeFirmaId: flitoLogisticaActaFirmas.id,
    recibeNombre: flitoLogisticaActaFirmas.nombre,
    recibeModo: flitoLogisticaActaFirmas.modo, recibeFirmadoEn: flitoLogisticaActaFirmas.firmadoEn,
    entregaModo: firmaEntregaTabla.modo, entregaFirmaNombre: firmaEntregaTabla.nombre,
    entregaFirmadoEn: firmaEntregaTabla.firmadoEn,
  }).from(flitoLogisticaActas)
    .leftJoin(clients, eq(flitoLogisticaActas.companiaId, clients.id))
    .leftJoin(flitoLogisticaActaFirmas, and(
      eq(flitoLogisticaActaFirmas.actaId, flitoLogisticaActas.id),
      eq(flitoLogisticaActaFirmas.rol, 'recibe'),
    ))
    // Una firma por (acta, rol) (`uq_flito_log_acta_firmas_acta_rol`): el join no multiplica la fila.
    .leftJoin(firmaEntregaTabla, and(eq(firmaEntregaTabla.actaId, flitoLogisticaActas.id), eq(firmaEntregaTabla.rol, 'entrega')))
    .where(eq(flitoLogisticaActas.id, actaId)).limit(1);
  if (!cab) throw new LogisticaError('Acta no encontrada', 404);
  const firmante = await cedulaDelFirmante(cab);
  if (req && firmante.documento) {
    await logPiiAccess(req, {
      resourceTipo: 'flito_logistica_acta_pdf', accion: 'read', camposAccedidos: ['documento'],
      motivo: `generar:${actaId}`,
    });
  }

  const docs = await db.select({
    placa: vehicles.plate, secretaria: organismosTransitoConfig.alias, organismoCodigo: flitoLogisticaDocumentos.organismoCodigo,
    propietario: flitoLogisticaDocumentos.propietarioNombre, numeroLicencia: flitoLogisticaDocumentos.numeroLicencia,
    numeroLt: flitoLogisticaDocumentos.numeroLt, tipo: flitoLogisticaDocumentos.tipo,
  }).from(flitoLogisticaDocumentos)
    .innerJoin(vehicles, eq(flitoLogisticaDocumentos.vehiculoId, vehicles.id))
    .leftJoin(organismosTransitoConfig, eq(flitoLogisticaDocumentos.organismoCodigo, organismosTransitoConfig.codigo))
    .where(eq(flitoLogisticaDocumentos.actaId, actaId));

  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const azul = rgb(0.086, 0.153, 0.267);
  const gris = rgb(0.5, 0.55, 0.6);
  let y = 800;
  const linea = (text: string, opts: { x?: number; size?: number; negrita?: boolean; color?: ReturnType<typeof rgb> } = {}) => {
    page.drawText(text, { x: opts.x ?? 40, y, size: opts.size ?? 10, font: opts.negrita ? bold : font, color: opts.color ?? azul });
    y -= (opts.size ?? 10) + 6;
  };
  const clip = (s: string | null, max: number) => { const v = s ?? '—'; return v.length > max ? `${v.slice(0, max - 1)}…` : v; };

  // §13.6: con placas (u otros) el acta ya no es solo de licencias. Un acta solo de LT se imprime como siempre.
  const soloLicencias = docs.every((d) => (d.tipo ?? 'licencia_transito') === 'licencia_transito');
  const unidad = soloLicencias ? 'licencia(s)' : 'documento(s)';
  linea(soloLicencias ? 'Acta de entrega de licencias de tránsito' : 'Acta de entrega de documentos de tránsito', { size: 16, negrita: true });
  linea(`Para: ${cab.companiaNombre ?? '—'}`, { size: 12, negrita: true });
  if (cab.direccion) {
    // B4: la copia completa del acta, al ancho útil de la página (A4 menos los márgenes de 40). Sin teléfono.
    const medir = (t: string) => font.widthOfTextAtSize(t, 9);
    const lugar = [cab.direccion, cab.municipio].map((t) => (t ? textoPdf(t) : '')).filter(Boolean).join(', ');
    for (const l of partirEnLineas(`Dirección de entrega: ${lugar}`, 515, medir)) linea(l, { size: 9 });
    const indicaciones = cab.indicaciones ? textoPdf(cab.indicaciones) : '';
    if (indicaciones) for (const l of partirEnLineas(`Indicaciones: ${indicaciones}`, 515, medir)) linea(l, { size: 9 });
  }
  linea(`Acta N.º ${actaId}`, { size: 8, color: gris });
  linea(`Generada: ${fechaActa(cab.creadoEn)}  ·  ${docs.length} ${unidad}`, { size: 8, color: gris });
  y -= 6;
  // La LT y la placa del mismo vehículo comparten placa: se nombra una vez.
  linea(`Placas: ${clip([...new Set(docs.map((d) => d.placa ?? '—'))].join(', '), 110)}`, { size: 9 });
  y -= 6;

  // Tabla: Placa | Documento | Secretaría | Propietario | N.º licencia | N.º LT.
  const cols = [
    { t: 'Placa', x: 40, w: 55 }, { t: 'Documento', x: 95, w: 55 }, { t: 'Secretaría', x: 150, w: 95 },
    { t: 'Propietario', x: 245, w: 125 }, { t: 'N.º licencia', x: 370, w: 95 }, { t: 'N.º LT', x: 465, w: 90 },
  ];
  const filaAlto = 16;
  const dibujarEncabezado = () => {
    page.drawRectangle({ x: 38, y: y - 3, width: 519, height: filaAlto, color: rgb(0.93, 0.95, 0.98) });
    cols.forEach((c) => page.drawText(c.t, { x: c.x + 2, y: y, size: 8, font: bold, color: azul }));
    y -= filaAlto;
  };
  dibujarEncabezado();
  const maxFilas = Math.max(0, Math.floor((y - 150) / filaAlto));
  docs.slice(0, maxFilas).forEach((d) => {
    const tipo = (d.tipo ?? 'licencia_transito') as TipoDocumentoLogistica;
    // La placa no tiene número de licencia ni de LT: «No aplica», no una celda vacía.
    const esLicencia = tipo === 'licencia_transito';
    const vals = [
      clip(d.placa, 10), TIPO_CORTO[tipo] ?? clip(d.tipo, 10), clip(d.secretaria ?? d.organismoCodigo, 16), clip(d.propietario, 22),
      esLicencia ? clip(d.numeroLicencia, 15) : 'No aplica', esLicencia ? clip(d.numeroLt, 14) : 'No aplica',
    ];
    vals.forEach((v, i) => page.drawText(v, { x: cols[i].x + 2, y, size: 8, font, color: azul }));
    page.drawLine({ start: { x: 38, y: y - 3 }, end: { x: 557, y: y - 3 }, thickness: 0.3, color: rgb(0.85, 0.87, 0.9) });
    y -= filaAlto;
  });
  if (docs.length > maxFilas) linea(`… y ${docs.length - maxFilas} ${unidad} más (ver detalle en la consola)`, { x: 40, size: 8, color: gris });

  // Dos firmas: ENTREGA (Operaciones, en consola) y RECIBE (receptor, en campo).
  const firmaEntrega = cab.firmaEntregaKey ? await embeberFirma(pdf, cab.firmaEntregaKey) : null;
  const firmaRecibe = cab.firmaRecibeKey ? await embeberFirma(pdf, cab.firmaRecibeKey) : null;
  const bloqueFirma = async (titulo: string, x: number, img: typeof firmaEntrega, l1: string, l2: string) => {
    if (img) { const dims = img.scale(Math.min(180 / img.width, 46 / img.height)); page.drawImage(img, { x: x + 4, y: 96, width: dims.width, height: dims.height }); }
    page.drawLine({ start: { x, y: 92 }, end: { x: x + 235, y: 92 }, thickness: 0.6, color: azul });
    page.drawText(titulo, { x, y: 78, size: 9, font: bold, color: azul });
    page.drawText(l1, { x, y: 64, size: 8, font, color: azul });
    if (l2) page.drawText(l2, { x, y: 52, size: 8, font, color: gris });
  };
  const entregaSesion = confirmadaConSesion(cab.entregaModo, cab.entregaFirmaNombre, cab.entregaFirmadoEn);
  await bloqueFirma('Entrega (Operaciones)', 40, firmaEntrega,
    cab.entregaNombre ?? '—', entregaSesion ?? (firmaEntrega ? '' : 'Pendiente de firma'));
  const recibeSesion = confirmadaConSesion(cab.recibeModo, cab.recibeNombre, cab.recibeFirmadoEn);
  const nombreRecibe = firmante.nombreOrganismo ?? cab.recibeNombre ?? cab.receptorNombre;
  // Con la sesión no hay cédula (es la de un usuario de FLITO): no se imprime «C.C. —».
  const lineaRecibe = nombreRecibe
    ? (recibeSesion ? nombreRecibe : `${nombreRecibe}  C.C. ${firmante.documento ?? '—'}`)
    : '—';
  await bloqueFirma('Recibe (cliente)', 320, firmaRecibe,
    lineaRecibe,
    recibeSesion ?? (cab.entregadoEn ? `Recibido: ${fechaActa(cab.entregadoEn)}` : (firmaRecibe ? '' : 'Pendiente de firma')));

  const bytes = await pdf.save();
  const key = await uploadEntityDocument('flito-logistica-actas', actaId, `acta-${actaId}.pdf`, Buffer.from(bytes), 'application/pdf');
  await db.update(flitoLogisticaActas).set({ pdfStorageKey: key, updatedAt: new Date() }).where(eq(flitoLogisticaActas.id, actaId));
  return key;
}

/** URL prefirmada para ver/descargar el PDF del acta; lo genera si aún no existe. */
export async function urlActaPdf(actaId: string, req?: Request): Promise<string> {
  const [a] = await db.select({ key: flitoLogisticaActas.pdfStorageKey }).from(flitoLogisticaActas)
    .where(eq(flitoLogisticaActas.id, actaId)).limit(1);
  if (!a) throw new LogisticaError('Acta no encontrada', 404);
  const key = a.key ?? await generarActaPdf(actaId, req);
  return presignedGetEntityDocument(key, 300);
}
