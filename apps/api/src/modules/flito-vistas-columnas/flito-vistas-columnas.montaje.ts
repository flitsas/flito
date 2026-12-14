// Montaje de /api/flito/vistas-columnas con la frontera por enlace POR TABLA (bug del 2026-12-14).
//
// Las vistas de columnas son de quien entra al módulo de la tabla, sin permiso aparte: un usuario con enlace que
// ve la cola de SOAT tiene que poder leer y guardar SUS vistas de `flito-soat`. Por eso la frontera de cada tabla es
// la MISMA que la del módulo que la pinta (`moduloFrontera` del catálogo): `FRONTERA_POR_ENLACE` + el servicio del
// proveedor (`proveedorAlcanzaModulo`), aplicadas por `guardiaFrontera` al final de `authMiddleware` igual que en el
// módulo. No es una ruta transversal: abrirla a todo enlace dejaría a una compañía leer la configuración de tablas de
// módulos que su enlace cierra (lotes, p. ej.).
//
// Cómo: el primer segmento del path es el `tablaId`. Si su tabla declara módulo, la petición va al router envuelto
// con `conAlcance(modulo, router)`; si no (tabla desconocida o de lotes), al router plano, que la frontera cierra a
// todo enlace (un 404 de tabla desconocida solo lo ve quien no tiene enlace). Los envoltorios se crean UNA vez al
// arrancar, uno por módulo, no por petición.
import type { RequestHandler } from 'express';
import type { ModuloFrontera } from '@operaciones/shared-types';
import { conAlcance } from '../../shared/middleware/frontera-enlace.js';
import { TABLAS_VISTAS, obtenerTablaVistas } from './flito-vistas-columnas.catalogo.js';

/** `tablaId` del path relativo al montaje (`/flito-soat/vistas` → `flito-soat`), decodificado como lo hace Express. */
function tablaIdDe(pathRelativo: string): string {
  const segmento = pathRelativo.split('/')[1] ?? '';
  try {
    return decodeURIComponent(segmento);
  } catch {
    return segmento; // mal codificado: no casa con ninguna tabla → router plano → cerrado a todo enlace
  }
}

export function vistasColumnasConFrontera(router: RequestHandler): RequestHandler {
  const porModulo = new Map<ModuloFrontera, RequestHandler>();
  const porTabla: Record<string, ModuloFrontera> = {};
  for (const tabla of Object.values(TABLAS_VISTAS)) {
    if (!tabla.moduloFrontera) continue;
    porTabla[tabla.tablaId] = tabla.moduloFrontera;
    if (!porModulo.has(tabla.moduloFrontera)) porModulo.set(tabla.moduloFrontera, conAlcance(tabla.moduloFrontera, router));
  }

  const despacho: RequestHandler = (req, res, next) => {
    const modulo = obtenerTablaVistas(tablaIdDe(req.path))?.moduloFrontera;
    const destino = modulo ? porModulo.get(modulo) : undefined;
    (destino ?? router)(req, res, next);
  };
  // Para el centinela de la frontera (HU #12875 AC3): qué tabla declara qué módulo, y el router para recorrer sus
  // rutas. Enumerables por lo mismo que `fronteraModulo` de `conAlcance` (express-async-errors copia solo esas).
  Object.defineProperty(despacho, 'fronteraPorTabla', { value: Object.freeze(porTabla), enumerable: true });
  Object.defineProperty(despacho, 'fronteraRouter', { value: router, enumerable: true });
  return despacho;
}
