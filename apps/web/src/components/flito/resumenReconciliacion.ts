// FLITO — Copy del resultado de la reconciliación al cambiar la modalidad de un organismo o la autogestión
// de una compañía (Épica #14713, docs/diseno/epica-14713-arranque-por-modalidad.md, sección «Copy»).
// Funciones puras: una frase por concepto; las partes en 0 se omiten. SOAT: «impuestos» → «SOAT».

import type {
  ArranqueReconciliacion, ResultadoReconciliacion, RetiroReconciliacion,
} from '@operaciones/shared-types';

type Concepto = RetiroReconciliacion['concepto'];

const SIN_TRAMITES = 'No había trámites de este año a los que aplicar el cambio.';

/** `1 impuesto` / `3 impuestos`; SOAT no cambia. */
const nombre = (c: Concepto, n: number) => (c === 'soat' ? 'SOAT' : n === 1 ? 'impuesto' : 'impuestos');
const pl = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

/** Retiro hecho en el mismo guardado (pasa a autogestionado). */
export function resumenRetiro(r: RetiroReconciliacion): string {
  if (r.revisados === 0) return SIN_TRAMITES;
  const { conDatos, excepcion, compartido } = r.conservados;
  const conservados = conDatos + excepcion + compartido;
  const frases: string[] = [];
  if (r.borrados > 0) {
    frases.push(`${pl(r.borrados, 'Se retiró', 'Se retiraron')} ${r.borrados} ${nombre(r.concepto, r.borrados)} `
      + `${pl(r.borrados, 'pendiente', 'pendientes')} sin gestión.`);
  }
  if (conservados > 0) {
    const motivos = [
      conDatos > 0 && `${conDatos} con documentos o datos cargados`,
      excepcion > 0 && `${excepcion} con excepción o gestión de Operaciones`,
      compartido > 0 && `${compartido} ${pl(compartido, 'compartido', 'compartidos')} con otra compañía o proceso`,
    ].filter(Boolean).join(', ');
    frases.push(`${pl(conservados, 'Se conservó', 'Se conservaron')} ${conservados}: ${motivos}.`);
  }
  return frases.length ? frases.join(' ') : SIN_TRAMITES;
}

/** Trabajo de arranque por lotes: en curso, terminado o cancelado. */
export function resumenArranque(a: ArranqueReconciliacion): string {
  const plural = a.concepto === 'soat' ? 'SOAT' : 'impuestos';
  if (a.estado === 'cancelado') {
    return `Se detuvo el arranque de ${plural} porque la configuración volvió a autogestionado. `
      + 'Lo que alcanzó a crearse se retiró en ese cambio.';
  }
  if (a.estado === 'en_curso') {
    const avance = [
      a.revisados > 0 && `${a.revisados} ${pl(a.revisados, 'revisado', 'revisados')}`,
      a.creados > 0 && `${a.creados} ${pl(a.creados, 'creado', 'creados')}`,
    ].filter(Boolean).join(', ');
    const base = `Arrancando ${plural} en los trámites de este año${avance ? `: ${avance} hasta ahora` : ''}. `
      + 'Puedes cerrar esta ventana; el proceso sigue.';
    return a.reintentando ? `${base} Hubo un problema al procesar; se está reintentando.` : base;
  }
  if (a.revisados === 0) return SIN_TRAMITES;
  const resto = Math.max(0, a.revisados - a.creados - a.bloqueados - a.fallidos);
  const partes = [
    a.creados > 0 && `${pl(a.creados, 'se creó', 'se crearon')} ${a.creados} ${nombre(a.concepto, a.creados)} `
      + `${pl(a.creados, 'pendiente', 'pendientes')} en trámites de este año.`,
    a.bloqueados > 0 && `${a.bloqueados} ${pl(a.bloqueados, 'no se creó', 'no se crearon')} porque el vehículo ya tiene `
      + `el ${nombre(a.concepto, 1)} del año solicitado o pagado.`,
    resto > 0 && `${resto} ${pl(resto, 'no cumplía', 'no cumplían')} las condiciones de arranque.`,
    a.fallidos > 0 && `${a.fallidos} ${pl(a.fallidos, 'no se pudo', 'no se pudieron')} procesar.`,
  ].filter((p): p is string => typeof p === 'string');
  return `Listo: ${partes.join(' ')}`;
}

/** Tono del aviso de un arranque: en curso informa, con reintento o fallidos alerta, terminado confirma. */
export function tonoArranque(a: ArranqueReconciliacion): 'info' | 'ok' | 'warn' {
  if (a.estado === 'en_curso') return a.reintentando ? 'warn' : 'info';
  if (a.estado === 'cancelado') return 'info';
  return a.fallidos > 0 ? 'warn' : 'ok';
}

/** Por concepto, el trabajo en curso o, si no hay, el último (la API ya trae en curso + último terminal). */
export function arranquesVisibles(lista: readonly ArranqueReconciliacion[]): ArranqueReconciliacion[] {
  const rango = (a: ArranqueReconciliacion) => (a.estado === 'en_curso' ? 1 : 0);
  const porConcepto = new Map<Concepto, ArranqueReconciliacion>();
  for (const a of lista) {
    const previo = porConcepto.get(a.concepto);
    if (!previo || rango(a) > rango(previo) || (rango(a) === rango(previo) && a.creadoEn > previo.creadoEn)) {
      porConcepto.set(a.concepto, a);
    }
  }
  return [...porConcepto.values()];
}

/** Resumen completo del guardado (toast de la compañía): retiros hechos y arranques encolados. */
export function resumenReconciliacion(r: ResultadoReconciliacion): string {
  return [...new Set([...r.retiros.map(resumenRetiro), ...r.arranques.map(resumenArranque)])].join(' ');
}
