// Comprobantes universales — Bug #15217: qué le falta a cada pendiente del listado y con qué trámites se resuelve.
//
// Todo por conjuntos: tres consultas para la página entera (lecturas, candidatos, sugeridos), sean 1 o 200 filas. La
// extracción y la evidencia se leen aquí para calcular y NO salen: solo su resultado.

import { inArray } from 'drizzle-orm';
import {
  CampoComprobante, ConceptoCosto, FaltaComprobante,
  type CandidatoFilaDto, type CandidatoTramiteDto, type LecturaSegura, type ResolucionComprobanteDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoComprobantes } from '../../db/schema.js';
import { candidatosDeLlaves, candidatosPorTexto, repartirPorLlave } from './flito-comprobantes.cruce.js';
import { exigeDosFuentes, normalizarPlaca, placasDe, valorContradicho, veredictoPlaca, type EvidenciaLectura } from './flito-comprobantes.evidencia.js';
import { VENTANA_REINTENTO_DIAS } from './flito-comprobantes.expr.js';
import { lecturaSeguraDe, type FilaLeida } from './flito-comprobantes.motivo.js';
import { elegirParecidas, variantesDePlaca } from './flito-comprobantes.parecidas.js';

/** Lo que el listado ya sabe de un pendiente. */
export interface Pendiente {
  id: string;
  estado: string | null;
  tipoDocumento: string | null;
  concepto: ConceptoCosto | null;
  esPago: boolean | null;
  placaLeida: string | null;
  vinLeido: string | null;
  idFlitLeido: string | null;
  detallePendiente: string | null;
  createdAt: Date | string;
  otroRecibo: boolean;
  /** El sistema lo volverá a intentar (encendido y sin otro recibo igual). */
  seReintenta: boolean;
  /** `CONDICION_ESPERA`: solo falta que avance el trámite. */
  esperaTramite: boolean;
}

const DIA_MS = 86_400_000;

function diasDeReintento(createdAt: Date | string): number {
  const quedan = VENTANA_REINTENTO_DIAS - (Date.now() - new Date(createdAt).getTime()) / DIA_MS;
  return Math.min(VENTANA_REINTENTO_DIAS, Math.max(1, Math.ceil(quedan)));
}

const aFila = (c: CandidatoTramiteDto): CandidatoFilaDto => ({
  tramiteId: c.tramiteId, idFlit: c.idFlit, placa: c.placa, tipoTramite: c.tipoTramite, flitEstado: c.flitEstado, liquidado: c.liquidado, admite: c.admite,
});

/** Las placas que se leyeron, sin repetir. Un documento anterior a la evidencia solo tiene la de su columna. */
const placasLeidas = (placaLeida: string | null, e: EvidenciaLectura | null): string[] =>
  [...new Set([...(e ? placasDe(e) : []), normalizarPlaca(placaLeida)].filter((p): p is string => p !== null))];

const contradicen = (e: EvidenciaLectura | null): boolean => e !== null && veredictoPlaca(e) === 'contradicen';

/** La primera causa que se cumpla, en el orden de `FaltaComprobante`. `vigentes` = los trámites que la llave leída alcanza AHORA. */
export function faltaDe(p: Pendiente, l: FilaLeida, seguro: LecturaSegura, vigentes: readonly CandidatoTramiteDto[]): FaltaComprobante | null {
  const e = l.evidencia;
  if (!l.extraccion || Object.keys(l.extraccion).length === 0) return FaltaComprobante.SIN_LECTURA;
  if (p.otroRecibo) return FaltaComprobante.OTRO_RECIBO;
  if (p.detallePendiente) return null;
  if (contradicen(e)) return FaltaComprobante.PLACAS_DISTINTAS;
  const placas = placasLeidas(p.placaLeida, e);
  if (vigentes.length === 0) return placas.length === 0 ? FaltaComprobante.SIN_PLACA : FaltaComprobante.PLACA_NO_EXISTE;

  const admiten = p.concepto ? vigentes.filter((c) => c.admite[p.concepto!] === 'admite') : [];
  if (vigentes.length > 1 && admiten.length !== 1) return FaltaComprobante.VARIOS_TRAMITES;
  if (p.concepto && admiten.length === 0) {
    const admision = vigentes[0]!.admite[p.concepto];
    if (admision === 'ya_pagado') return FaltaComprobante.YA_PAGADO;
    return p.concepto === ConceptoCosto.DERECHO && admision === 'estado_no_permitido' ? FaltaComprobante.TRAMITE_SIN_APROBAR : FaltaComprobante.NO_ADMITE;
  }

  if (p.concepto === ConceptoCosto.IMPUESTO && seguro.sinSello) return FaltaComprobante.SIN_SELLO;
  if (exigeDosFuentes(p.concepto) && (!e || veredictoPlaca(e) === 'insuficiente')) return placas.length === 0 ? FaltaComprobante.SIN_PLACA : FaltaComprobante.UNA_LECTURA;
  const valor = l.extraccion[CampoComprobante.VALOR_TOTAL];
  if (!valor?.confiable || !valor.valor || (e !== null && valorContradicho(e, valor.valor))) return FaltaComprobante.VALOR_DUDOSO;
  return p.concepto ? FaltaComprobante.REVISAR : FaltaComprobante.SIN_CONCEPTO;
}

type Sugerir = (placas: readonly string[], concepto: ConceptoCosto | null) => CandidatoTramiteDto[];

/** Trámites de las placas leídas que existen o, si no hay ninguna, de placas parecidas que admitan el concepto. */
function sugeridor(tramites: readonly CandidatoTramiteDto[]): Sugerir {
  const recientes = new Map(tramites.map((t, i) => [t.tramiteId, i]));
  const porPlaca = new Map<string | null, CandidatoTramiteDto[]>();
  for (const t of tramites) porPlaca.set(normalizarPlaca(t.placa), [...(porPlaca.get(normalizarPlaca(t.placa)) ?? []), t]);
  const de = (placas: Iterable<string>): CandidatoTramiteDto[] => [...new Set(placas)].flatMap((p) => porPlaca.get(p) ?? []);
  return (placas, concepto) => {
    const leidos = de(placas);
    if (leidos.length > 0) return leidos;
    const cercanos = de(placas.flatMap((p) => [...variantesDePlaca(p).keys()])).filter((t) => !concepto || t.admite[concepto] === 'admite');
    return elegirParecidas(placas, cercanos.sort((a, b) => recientes.get(a.tramiteId)! - recientes.get(b.tramiteId)!));
  };
}

export async function resolucionesDe(pendientes: readonly Pendiente[]): Promise<Map<string, ResolucionComprobanteDto>> {
  if (pendientes.length === 0) return new Map();
  const lecturas = new Map((await db.select({
    id: flitoComprobantes.id, extraccion: flitoComprobantes.extraccion, extraccionDestino: flitoComprobantes.extraccionDestino, evidencia: flitoComprobantes.evidencia,
  }).from(flitoComprobantes).where(inArray(flitoComprobantes.id, pendientes.map((p) => p.id)))).map((l) => [l.id, l]));

  const presentes = (de: (p: Pendiente) => string | null): string[] => pendientes.map(de).filter((v): v is string => !!v?.trim());
  const alcanzados = repartirPorLlave(await candidatosDeLlaves({
    idFlits: presentes((p) => p.idFlitLeido), vins: presentes((p) => p.vinLeido), placas: presentes((p) => p.placaLeida),
  }));

  const casos = pendientes.map((p) => {
    const leida = lecturas.get(p.id);
    const l: FilaLeida = {
      estado: p.estado, tipoDocumento: p.tipoDocumento, concepto: p.concepto, esPago: p.esPago,
      extraccion: leida?.extraccion ?? null, extraccionDestino: leida?.extraccionDestino ?? null, evidencia: leida?.evidencia ?? null,
    };
    const vigentes = alcanzados({ idFlit: p.idFlitLeido, vin: p.vinLeido, placa: p.placaLeida });
    const candidatos = contradicen(l.evidencia) ? [] : vigentes;
    const placas = candidatos.length > 0 ? [] : placasLeidas(p.placaLeida, l.evidencia);
    return { p, l, vigentes, candidatos, placas };
  });

  const porSugerir = casos.flatMap((c) => c.placas);
  const sugerir = sugeridor(await candidatosDeLlaves({ placas: porSugerir.flatMap((placa) => [placa, ...variantesDePlaca(placa).keys()]) }));

  return new Map(casos.map(({ p, l, vigentes, candidatos, placas }) => {
    const seguro = lecturaSeguraDe(l);
    return [p.id, {
      falta: faltaDe(p, l, seguro, vigentes),
      espera: p.seReintenta && p.esperaTramite,
      diasReintento: p.seReintenta ? diasDeReintento(p.createdAt) : null,
      seguro,
      candidatos: candidatos.map(aFila),
      sugeridos: sugerir(placas, p.concepto).map(aFila),
    }];
  }));
}

/** `POST /tramites/buscar`: lo que coincide con el texto y, si no hay nada y parece una placa, trámites de placas parecidas. */
export async function buscarTramites(buscar: string, concepto: ConceptoCosto | null): Promise<{ candidatos: CandidatoTramiteDto[]; sugeridos: CandidatoTramiteDto[] }> {
  const candidatos = await candidatosPorTexto(buscar);
  if (candidatos.length > 0) return { candidatos, sugeridos: [] };
  const parecidos = await candidatosDeLlaves({ placas: [...variantesDePlaca(buscar).keys()] });
  return { candidatos, sugeridos: sugeridor(parecidos)([buscar], concepto) };
}
