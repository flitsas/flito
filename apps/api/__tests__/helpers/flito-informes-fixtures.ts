// Épica #14911 — bloques del motor de la torre del cliente para los tests de Informes. Lleva A PROPÓSITO un
// `porGestor` con nombres de gestores y un `porCompania`: el informe NUNCA debe leerlos (RN-INF-3). Y un cliente con
// documento: el documento no debe aparecer en ningún sitio del informe.
import type {
  BloquesTorreCliente, CifraTorreCliente, CuerpoModeloInforme, FilaOrganismoTorreCliente, FilaTablaTorreCliente,
} from '@operaciones/shared-types';

export const GESTORES_FIXTURE = ['Gestora Fixture Ramírez', 'Gestor Fixture Quintero'] as const;
export const DOCUMENTO_CLIENTE_FIXTURE = '900123456';
export const CLIENTE_FIXTURE = 'Concesionario Demo Norte S.A.S.';
export const HIJA_FIXTURE = 'Concesionario Demo Sur';

const c = (valor: number): CifraTorreCliente => ({ valor, detalle: null });
const fila = (clave: string | null, etiqueta: string, creados: number, aprobados: number, hoy: number): FilaTablaTorreCliente => ({
  clave, etiqueta, creados: c(creados), aprobados: c(aprobados), hoy: c(hoy),
});
const filaOrg = (etiqueta: string, creados: number, aprobados: number, rechazados: number): FilaOrganismoTorreCliente => ({
  ...fila(etiqueta, etiqueta, creados, aprobados, 1), rechazados: c(rechazados),
  pctRechazo: creados ? Math.round((rechazados / creados) * 1000) / 10 : null, medianaDiasRespuesta: 4.5,
});

export function bloquesFixture(): BloquesTorreCliente {
  return {
    alertas: { estado: 'ok', datos: [] },
    indicadores: {
      estado: 'ok',
      datos: {
        agrupacion: 'semana',
        creados: { ...c(120), anterior: 100, variacionPct: 20, serie: [] },
        aprobados: { ...c(90), anterior: 80, variacionPct: 12.5, serie: [] },
        tasaAprobacion: { pct: 75, anteriorPct: 70, numerador: c(90), denominador: c(120), radicados: c(110), serie: [] },
        tiempoAprobacion: { medianaDias: 6, p90Dias: 14, anteriorMedianaDias: 8, base: c(90), serie: [] },
        enCurso: { total: c(30), porEstado: [{ clave: 'radicado', etiqueta: 'Radicado', n: c(30) }] },
      },
    },
    tendencia: {
      estado: 'ok',
      datos: { agrupacion: 'semana', puntos: [{ clave: '2026-11-02', etiqueta: 'Sem. 2 nov.', parcial: false, creados: c(30), aprobados: c(20) }] },
    },
    avance: {
      estado: 'ok',
      datos: { pasos: [{ paso: 'creado', n: c(120), pct: 100 }, { paso: 'radicado', n: c(110), pct: 91.7 }, { paso: 'aprobado', n: c(90), pct: 75 }] },
    },
    antiguedad: { estado: 'ok', datos: { total: c(30), tramos: [{ tramo: '0_7' as never, etiqueta: '0 a 7 días', n: c(20), pct: 66.7 }] } },
    porOrganismo: {
      estado: 'ok',
      datos: { filas: [filaOrg('STT Bogotá', 80, 60, 4)], otros: null, total: filaOrg('Total', 120, 90, 6) },
    },
    porGestor: {
      estado: 'ok',
      datos: {
        filas: GESTORES_FIXTURE.map((g, i) => fila(g, g, 60 - i, 45 - i, 10)), otros: null, total: fila(null, 'Total', 120, 90, 30),
      },
    },
    porEstado: { estado: 'ok', datos: { filas: [fila('aprobado', 'Aprobado', 90, 90, 0), fila('radicado', 'Radicado', 30, 0, 30)], otros: null, total: fila(null, 'Total', 120, 90, 30) } },
    porTipo: { estado: 'ok', datos: { filas: [fila('traspaso', 'Traspaso', 70, 50, 20), fila('matricula', 'Matrícula inicial', 50, 40, 10)], otros: null, total: fila(null, 'Total', 120, 90, 30) } },
    porCompania: { estado: 'ok', datos: { filas: [fila('2', HIJA_FIXTURE, 20, 10, 5)], otros: null, total: fila(null, 'Total', 120, 90, 30) } },
    soat: { estado: 'error', motivo: 'no_disponible' },
    impuestos: { estado: 'error', motivo: 'no_disponible' },
    derechos: { estado: 'error', motivo: 'no_disponible' },
  };
}

export const MODELO_COMPLETO: CuerpoModeloInforme = {
  nombre: 'Mensual completo',
  secciones: ['portada', 'kpis', 'vision_general', 'ans_equipo', 'por_ot', 'tipos_tramite', 'causales_rechazo', 'identidad_flit', 'hallazgos', 'notas_metodologicas'],
  indicadores: ['creados', 'aprobados', 'tasa_aprobacion', 'tiempo_aprobacion', 'en_curso', 'radicados', 'pct_rechazo', 'dias_respuesta'],
  requiereRevision: true,
  permiteProgramacion: false,
};

export const PERIODO_FIXTURE = { desde: '2026-11-01', hasta: '2026-11-30' };
export const PORTADA_FIXTURE = { cliente: CLIENTE_FIXTURE, companias: [CLIENTE_FIXTURE, HIJA_FIXTURE], periodo: PERIODO_FIXTURE };

/**
 * Cadena falsa de drizzle: cualquier método devuelve la misma cadena y `await` resuelve a `valor` (o lanza si es una
 * función que lanza). Registra los argumentos de cada método llamado (`set`, `values`, `where`…) en `llamadas`.
 */
export function cadenaFalsa(valor: unknown | (() => unknown)): { cadena: unknown; llamadas: [string, unknown[]][] } {
  const llamadas: [string, unknown[]][] = [];
  const cadena: unknown = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') {
        return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
          try { return Promise.resolve(typeof valor === 'function' ? (valor as () => unknown)() : valor).then(res, rej); } catch (e) { return Promise.reject(e).then(res, rej); }
        };
      }
      return (...args: unknown[]) => { llamadas.push([String(k), args]); return cadena; };
    },
  });
  return { cadena, llamadas };
}
