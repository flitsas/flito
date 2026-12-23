// Catálogo de columnas por tabla de vistas (ADR-0045). En CÓDIGO, no en base: la vista del sistema
// es esta lista en su orden. El servicio es genérico; solo este archivo sabe de Gestión Trámites.
//
// Reglas del catálogo:
//   · `clave` es estable: es lo que se persiste en `columnas`. No renombrar sin migración de datos.
//   · `funcion` es el permiso que desbloquea la columna. Sin `funcion`, la columna la ve quien ve la tabla.
//   · `fija` = no se puede ocultar (la columna identificadora de la fila).
//   · La columna de acciones y la casilla de selección NO van aquí: son fijas y no son datos.
//   · `pii: true` = dato personal del titular. Se registra en el log de acceso de la lectura que la proyecta
//     (AGENTS.md §16; lo hace la ruta de la tabla, no este catálogo). Decisión del humano (2026-11-18): su
//     función es `tramites.cola.ver`, sin función adicional.
import type { ModuloFrontera, TablaVistasId } from '@operaciones/shared-types';

export interface ColumnaVista {
  clave: string;
  etiqueta: string;
  pii: boolean;
  funcion?: string;
  fija: boolean;
  /**
   * Épica #14821: `false` = opt-in, la vista del sistema NO la incluye (p. ej. «Propietario» de SOAT).
   * Ausente = `true`: las columnas de los catálogos anteriores siguen visibles por defecto.
   */
  visiblePorDefecto?: boolean;
}

export interface TablaVistas {
  tablaId: TablaVistasId;
  /** Permiso para ver la tabla: la guarda de todas sus rutas (`exigirFuncion`). */
  funcionAcceso: string;
  columnas: readonly ColumnaVista[];
  /**
   * Frontera por enlace de la tabla = la del módulo que la pinta (`FRONTERA_POR_ENLACE` + servicio del proveedor).
   * Con módulo, quien entra al módulo con enlace también tiene sus vistas personales (bug del 2026-12-14: el proveedor
   * de SOAT veía la cola y recibía 403 en sus vistas). Sin módulo = cerrada a todo enlace, como el montaje de su
   * módulo (lotes: ADR-0057/ADR-0024). Lo aplica `vistasColumnasConFrontera` (el montaje de `app.ts`).
   */
  moduloFrontera?: ModuloFrontera;
  /** Vista del sistema: las columnas con `visiblePorDefecto !== false`, en el orden de la tabla. */
  columnasSistema: readonly string[];
}

const FUNCION_TRAMITES = 'tramites.cola.ver';

const COLUMNAS_TRAMITES: readonly ColumnaVista[] = [
  { clave: 'tramite', etiqueta: 'Trámite', pii: false, fija: true },
  { clave: 'fuente', etiqueta: 'Fuente', pii: false, fija: false },
  { clave: 'creado', etiqueta: 'Creado', pii: false, fija: false },
  { clave: 'aprobado', etiqueta: 'Aprobado', pii: false, fija: false },
  { clave: 'vehiculo', etiqueta: 'Vehículo', pii: false, fija: false },
  { clave: 'prenda', etiqueta: 'Prenda', pii: false, fija: false },
  { clave: 'comprador', etiqueta: 'Propietario', pii: true, funcion: FUNCION_TRAMITES, fija: false },
  { clave: 'correo', etiqueta: 'Correo', pii: true, funcion: FUNCION_TRAMITES, fija: false },
  { clave: 'nombre_gestor', etiqueta: 'Gestor', pii: true, funcion: FUNCION_TRAMITES, fija: false },
  { clave: 'correo_gestor', etiqueta: 'Correo del gestor', pii: true, funcion: FUNCION_TRAMITES, fija: false },
  { clave: 'empresa_gestora', etiqueta: 'Empresa gestora', pii: false, fija: false },
  // Épica #14821: «Concesión» de la compañía (espejo de la jerarquía). Visible por defecto y ocultable.
  { clave: 'concesion', etiqueta: 'Concesión', pii: false, fija: false },
  { clave: 'transito', etiqueta: 'Tránsito', pii: false, fija: false },
  { clave: 'ciudad', etiqueta: 'Ciudad', pii: false, fija: false },
  { clave: 'soat', etiqueta: 'SOAT', pii: false, fija: false },
  { clave: 'impuestos', etiqueta: 'Impuestos', pii: false, fija: false },
  { clave: 'logistica', etiqueta: 'Logística', pii: false, fija: false },
  { clave: 'derechos_transito', etiqueta: 'Derechos de tránsito', pii: false, fija: false },
  { clave: 'soportes', etiqueta: 'Soportes', pii: false, fija: false },
];

function tabla(
  tablaId: TablaVistasId, funcionAcceso: string, columnas: readonly ColumnaVista[], moduloFrontera?: ModuloFrontera,
): TablaVistas {
  return {
    tablaId, funcionAcceso, columnas,
    ...(moduloFrontera ? { moduloFrontera } : {}),
    columnasSistema: columnas.filter((c) => c.visiblePorDefecto !== false).map((c) => c.clave),
  };
}

// Épica #14821: SOAT e Impuestos. Catálogo mínimo: la identificadora y «Concesión». Las demás columnas de
// cada pantalla siguen fijas en el cliente hasta que su catálogo se amplíe (ver HANDOFF, decisiones).
// «Propietario» es PII (nombre y cédula): opt-in, no visible por defecto. La pantalla lo pide con `propietario=1`
// y la ruta registra la lectura (Habeas Data, AGENTS.md §16). Sin `funcion` adicional: igual que Trámites.
const COLUMNAS_SOAT: readonly ColumnaVista[] = [
  { clave: 'vehiculo', etiqueta: 'Vehículo', pii: false, fija: true },
  { clave: 'prenda', etiqueta: 'Prenda', pii: false, fija: false },
  { clave: 'concesion', etiqueta: 'Concesión', pii: false, fija: false },
  { clave: 'propietario', etiqueta: 'Propietario', pii: true, fija: false, visiblePorDefecto: false },
];

const COLUMNAS_IMPUESTOS: readonly ColumnaVista[] = [
  { clave: 'vehiculo', etiqueta: 'Vehículo', pii: false, fija: true },
  { clave: 'prenda', etiqueta: 'Prenda', pii: false, fija: false },
  { clave: 'concesion', etiqueta: 'Concesión', pii: false, fija: false },
];

// Épica #14782 (ADR-0057): «Lotes enviados» y los ítems de un lote para FLIT 2. Acceso = ver lotes. «Vehículo» de los
// ítems proyecta la placa (cuasi-PII): opt-in, y la lectura la registra `POST /api/flito/lotes/:loteId/items/buscar`.
const FUNCION_LOTES = 'tramites.lotes.ver';
const COLUMNAS_LOTES: readonly ColumnaVista[] = [
  { clave: 'lote', etiqueta: 'Lote', pii: false, fija: true },
  { clave: 'creado', etiqueta: 'Creado', pii: false, fija: false },
  { clave: 'creado_por', etiqueta: 'Creado por', pii: false, fija: false, visiblePorDefecto: false },
  { clave: 'tramites', etiqueta: 'Trámites', pii: false, fija: false, visiblePorDefecto: false },
  { clave: 'companias', etiqueta: 'Compañías', pii: false, fija: false, visiblePorDefecto: false },
  { clave: 'avance', etiqueta: 'Avance', pii: false, fija: false },
  { clave: 'vence', etiqueta: 'Vence', pii: false, fija: false, visiblePorDefecto: false },
  { clave: 'estado', etiqueta: 'Estado', pii: false, fija: false },
];
const COLUMNAS_LOTES_PENDIENTES: readonly ColumnaVista[] = [
  { clave: 'tramite', etiqueta: 'Trámite', pii: false, fija: true },
  { clave: 'vehiculo', etiqueta: 'Vehículo', pii: true, fija: false, visiblePorDefecto: false },
  { clave: 'empresa_gestora', etiqueta: 'Empresa gestora', pii: false, fija: false },
  { clave: 'concesion', etiqueta: 'Concesión', pii: false, fija: false, visiblePorDefecto: false },
  { clave: 'transito', etiqueta: 'Tránsito', pii: false, fija: false, visiblePorDefecto: false },
  { clave: 'estado_flit2', etiqueta: 'Estado en FLIT 2', pii: false, fija: false },
  { clave: 'detectado', etiqueta: 'Detectado', pii: false, fija: false, visiblePorDefecto: false },
];

// Épica #14782 PR3: «Listos para entregar» del módulo Entregas a FLIT 2. Mismo acceso que los lotes. «Vehículo»
// proyecta la placa (cuasi-PII) y aquí va visible por defecto: la lectura la registra la ruta de la tabla.
const COLUMNAS_ENTREGAS_LISTOS: readonly ColumnaVista[] = [
  { clave: 'tramite', etiqueta: 'Trámite', pii: false, fija: true },
  { clave: 'vehiculo', etiqueta: 'Vehículo', pii: true, fija: false },
  { clave: 'empresa_gestora', etiqueta: 'Empresa gestora', pii: false, fija: false },
  { clave: 'en_asignado', etiqueta: 'En Asignado', pii: false, fija: false },
  { clave: 'resuelto', etiqueta: 'Resuelto en FLITO', pii: false, fija: false },
  { clave: 'concesion', etiqueta: 'Concesión', pii: false, fija: false, visiblePorDefecto: false },
  { clave: 'transito', etiqueta: 'Tránsito', pii: false, fija: false, visiblePorDefecto: false },
  { clave: 'asignado_desde', etiqueta: 'Asignado desde', pii: false, fija: false, visiblePorDefecto: false },
];

export const TABLAS_VISTAS: Readonly<Record<TablaVistasId, TablaVistas>> = {
  'flito-tramites': tabla('flito-tramites', 'tramites.cola.ver', COLUMNAS_TRAMITES, 'tramites'),
  'flito-soat': tabla('flito-soat', 'soat.cola.ver', COLUMNAS_SOAT, 'soat'),
  'flito-impuestos': tabla('flito-impuestos', 'impuestos.cola.ver', COLUMNAS_IMPUESTOS, 'impuestos'),
  // Las tres de lotes SIN módulo: cerradas a todo enlace, igual que `/api/flito/lotes` (ADR-0057, ADR-0024).
  'flito-lotes': tabla('flito-lotes', FUNCION_LOTES, COLUMNAS_LOTES),
  'flito-lotes-pendientes': tabla('flito-lotes-pendientes', FUNCION_LOTES, COLUMNAS_LOTES_PENDIENTES),
  'flito-entregas-listos': tabla('flito-entregas-listos', FUNCION_LOTES, COLUMNAS_ENTREGAS_LISTOS),
};

/** Búsqueda segura: solo claves propias del catálogo (nada de `__proto__` ni heredadas). */
export function obtenerTablaVistas(tablaId: string): TablaVistas | undefined {
  return Object.prototype.hasOwnProperty.call(TABLAS_VISTAS, tablaId)
    ? TABLAS_VISTAS[tablaId as TablaVistasId]
    : undefined;
}

/** Funciones de columna distintas de una tabla: lo que la ruta debe preguntar al usuario. */
export function funcionesDeColumnas(tablaVistas: TablaVistas): string[] {
  const set = new Set<string>();
  for (const c of tablaVistas.columnas) if (c.funcion) set.add(c.funcion);
  return [...set];
}
