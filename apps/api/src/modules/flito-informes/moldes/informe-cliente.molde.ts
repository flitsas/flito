// Épica #14911 (ADR-0061, PR b) — molde del informe al cliente: instantánea del modelo + `DatosInforme` + hallazgos →
// HTML completo para `page.pdf()` (diseño §3.6).
//
// · Orden FIJO del catálogo (`SECCIONES_INFORME`, D-b8); la portada sale siempre aunque la instantánea no la traiga.
// · «Hallazgos» sale solo si el modelo la incluye y el texto no está vacío (D-b3).
// · Sin `<script>`, sin URLs `http(s)://`, sin fuentes ni imágenes remotas (el logo va en `data:`): el render corre
//   con JS apagado y la red abortada. Todo valor dinámico se escapa en las secciones (`./escapar.ts`).
// · Ni gestores ni PII: el molde solo lee `DatosInforme`, que no tiene esos campos. Ningún texto ni logo de un cliente
//   concreto: el molde es genérico.
import { SECCIONES_INFORME, type CuerpoModeloInforme, type DatosInforme, type SeccionInforme } from '@operaciones/shared-types';
import { esc } from './escapar.js';
import { ESTILOS_INFORME } from './estilos.js';
import { pintarAnsEquipo } from './secciones/ans-equipo.js';
import { pintarHallazgos } from './secciones/hallazgos.js';
import { pintarKpis } from './secciones/kpis.js';
import { pintarNotasMetodologicas } from './secciones/notas-metodologicas.js';
import { pintarPorOt } from './secciones/por-ot.js';
import { pintarPortada } from './secciones/portada.js';
import { pintarCausalesRechazo, pintarIdentidadFlit } from './secciones/sin-fuente.js';
import { pintarTiposTramite } from './secciones/tipos-tramite.js';
import { pintarVisionGeneral } from './secciones/vision-general.js';

export interface EntradaMolde {
  modelo: Pick<CuerpoModeloInforme, 'secciones'>;
  datos: DatosInforme;
  hallazgos: string;
  /** Instante de generación (ISO). */
  generadoEn: string;
}

/** Las secciones que salen, en el orden del catálogo, con la portada siempre. */
export function seccionesDelMolde(modelo: Pick<CuerpoModeloInforme, 'secciones'>): SeccionInforme[] {
  const pedidas = new Set<SeccionInforme>(modelo.secciones);
  return SECCIONES_INFORME.filter((s) => s === 'portada' || pedidas.has(s));
}

export function moldeInformeCliente(e: EntradaMolde): string {
  const s = e.datos.secciones;
  const pintores: Readonly<Record<SeccionInforme, () => string>> = {
    portada: () => pintarPortada(s.portada, e.generadoEn),
    kpis: () => pintarKpis(s.kpis),
    vision_general: () => pintarVisionGeneral(s.vision_general),
    ans_equipo: () => pintarAnsEquipo(s.ans_equipo),
    por_ot: () => pintarPorOt(s.por_ot),
    tipos_tramite: () => pintarTiposTramite(s.tipos_tramite),
    causales_rechazo: () => pintarCausalesRechazo(s.causales_rechazo),
    identidad_flit: () => pintarIdentidadFlit(s.identidad_flit),
    hallazgos: () => pintarHallazgos(e.hallazgos),
    notas_metodologicas: () => pintarNotasMetodologicas(s.notas_metodologicas),
  };
  const cuerpo = seccionesDelMolde(e.modelo).map((clave) => pintores[clave]()).filter(Boolean).join('\n');
  const titulo = s.portada?.estado === 'ok' ? `Informe de operación · ${s.portada.datos.cliente}` : 'Informe de operación';
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>${esc(titulo)}</title>
<style>${ESTILOS_INFORME}</style>
</head>
<body>
${cuerpo}
</body>
</html>`;
}
