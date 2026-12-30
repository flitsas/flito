// HU #12083 — Paridad de la reconducción (AC7, CF-16: «nadie gana ni pierde acceso»), y AC8.
//
// Cuatro fuentes, ninguna derivada de otra:
//   · QUÉ rutas se reconducen: `RUTAS_RECONDUCIDAS` (fixture escrita a mano, sin glob).
//   · DÓNDE está montado el código: `montajesDeFunciones()`, que LEE el fuente de los 22 ficheros.
//   · ANTES: la foto congelada `inventario.generado.ts` — qué roles exigía el `requireRole` de cada ruta.
//   · MOTOR: `resolverPermisos` REAL, con `fijarFuenteDePermisos` alimentado desde el SQL de la 0179 y
//     la 0181 parseado (`helpers/permisos-seed-sql.ts`). Ni la foto ni el catálogo entran ahí.
//
// Un caso de Vitest POR RUTA que recorre los 12 roles de `USER_ROLES` y decide como decide la guarda
// (`p.ok && p.funciones.has(codigo)`, exigir-funcion.ts). Al cerrar la HU: 228 rutas × 12 roles.
//
// Mutaciones del AC8 que este fichero atrapa:
//   · quitar `('auditor', 'soat.cola.ver')` de la 0179 → «flito-soat/flito-soat.routes.ts GET / · rol
//     auditor: antes SÍ, motor NO»;
//   · devolver `requireRole('admin')` a una ruta reconducida → «fila sin montaje» aquí y rojo en
//     `permisos.reconduccion-cierre.test.ts`.
// Y la de CONTROL que debe sobrevivir: cambiar el nombre de negocio de una función. Aquí no se mira.
//
// Por qué a nivel de resolutor y no por HTTP: montar los 22 routers reales exige los mocks de base
// de cada módulo (81 specs distintos); que `exigirFuncion` decide con `has(codigo)` lo fija el
// laboratorio de la #12082. Este test prueba lo que aquel no podía: que el conjunto SEMBRADO
// reproduce el `requireRole`. Con `TEST_DATABASE_URL` presente, un segundo `describe` repite la matriz
// leyendo `permisos_rol_funcion` de la base real en vez del SQL; en CI (sin Postgres) solo corre el
// primero.

import { describe, it, expect, beforeAll } from 'vitest';
import postgres from 'postgres';
import { USER_ROLES } from '@operaciones/shared-types';
import { RUTAS_RECONDUCIDAS, type RutaReconducida } from '../fixtures/permisos-rutas-reconducidas.js';
// HU #12873: el seed de la reconducción es el del mundo PLANO (≤ 0231); el árbol (0232/0233) y sus
// pérdidas por la regla «todos» los vigilan `migracion-0233.test.ts` y el reporte en seco de la HU.
import { leerRepartoSembrado, MIGRACIONES_ANTES_DEL_ARBOL } from '../helpers/permisos-seed-sql.js';
import { montajesDeFunciones, llaveDe } from '../../src/modules/permisos/inventario-guardas.js';
import { GUARDAS_MEDIDAS } from '../../src/modules/permisos/inventario.generado.js';
import {
  ACCIONES_ARBOL, ACCIONES_UNIVERSALES, expandirSinCadena, operacionesDe, PARTIDAS_DE_OPERACIONES_NUEVAS as PARTIDA_DE_OPERACION_NUEVA,
} from '../../src/modules/permisos/arbol/expansion.js';
import { FUNCIONES_EXCLUSIVAS_ADMIN } from '../../src/modules/permisos/catalogo-operaciones.js';
import { OPERACIONES_NACIDAS_EN_EL_ARBOL } from '../../src/modules/permisos/arbol/acciones-finanzas.js';

/**
 * HU #13427: en el mundo PLANO (seed ≤ 0231) una operación nueva que parte una guarda vieja se decide con su código de
 * PARTIDA (`finanzas.reporte_costos.exportar` → `finanzas.reporte_costos.ver`; gastos diarios → su página).
 */
const enPlano = (codigo: string) => PARTIDA_DE_OPERACION_NUEVA[codigo] ?? codigo;

/**
 * HU #13428 (P-22): las guardas de Perfil no tienen equivalente en el mundo plano — antes NO había guarda y las
 * pasaba cualquiera; su partida (`pagina.perfil`) solo la tenía admin. Su paridad no es la de la foto sino la
 * del reparto universal: plegado hasta la 0237, cada rol tiene la acción que las concede (caso propio, abajo).
 */
const DE_TODOS = new Set(ACCIONES_UNIVERSALES.flatMap((u) => operacionesDe(u.accion)));

/**
 * HU #13945: las operaciones absorbidas por una acción EXCLUSIVA del Administrador (`FUNCIONES_EXCLUSIVAS_ADMIN`)
 * nacen en el árbol, sin partida en el mundo plano: la siembra de su acción es posterior (0255) y el plano no puede
 * decidirlas (solo el grupo `operaciones`: el `apoyo` de lectura sí es del plano). Se excluyen SOLO de la matriz plana; la de la base real sí las mide (admin SÍ, el resto NO).
 */
const DE_EXCLUSIVAS = new Set([
  ...FUNCIONES_EXCLUSIVAS_ADMIN.flatMap((a) => ACCIONES_ARBOL[a]?.operaciones ?? []),
  // Épica #14163: nace en el árbol (0274), sin partida en el mundo plano; la concede `apoyo` de su acción.
  ...OPERACIONES_NACIDAS_EN_EL_ARBOL,
]);
import {
  fijarFuenteDePermisos, invalidarPermisosDe, resolverPermisos, type FilasPermisos,
} from '../../src/shared/permisos-efectivos.js';
import { ROLES_NUEVOS_TORRE } from '../../src/modules/permisos/arbol/sql-torre.js';
import { OPERACIONES_TORRE } from '../../src/modules/permisos/arbol/acciones-torre.js';
import { OPERACIONES_IA_CONSUMO } from '../../src/modules/permisos/arbol/acciones-ia-consumo.js'; // Épica #14548 (ADR-0051)

const ROLES = [...USER_ROLES] as string[];
/** Un `sub` por rol, fijo: el resolutor cachea por usuario y aquí cada rol es un usuario. */
const subDe = (rol: string) => 1000 + ROLES.indexOf(rol);

const etiqueta = (r: RutaReconducida) => `${r.fichero} ${r.metodo} ${r.ruta}${r.condicion ? ` [${r.condicion}]` : ''}`;

/** La fuente del motor: por rol, EXACTAMENTE los pares del reparto dado y nada más. */
function fuenteDesde(reparto: Map<string, Set<string>>) {
  return async (sub: number): Promise<FilasPermisos | null> => {
    const rol = ROLES[sub - 1000];
    if (!rol) return null;
    return {
      rol,
      tipoPrincipal: rol === 'cliente' ? 'externo' : 'interno',
      funcionesDelRol: [...(reparto.get(rol) ?? [])],
      excepciones: [],
    };
  };
}

/** La decisión de ANTES: la foto por llave. Una fila sin foto es una ruta sin historial → lanza. */
function antesDe(r: RutaReconducida): string[] {
  const g = GUARDAS_MEDIDAS.find((x) => llaveDe(x) === etiqueta(r));
  if (!g) throw new Error(`${etiqueta(r)}: no está en la foto inventario.generado.ts (ruta sin historial)`);
  return g.roles;
}

/**
 * HU #13429: el mundo PLANO (≤ 0231) no tiene elementos, ítems en cadena ni acciones; con el resolutor en cadena sus
 * operaciones sueltas ya no entrarían (fallo cerrado). Esta matriz mide una propiedad HISTÓRICA —el SQL de la
 * reconducción reproduce el `requireRole`— y la decide con la regla que regía ese mundo: `(R ∪ C) \ V` sin cadena
 * (`expandirSinCadena`). Que el mundo de HOY (0001..0239) no pierde nada con la cadena lo vigilan, rol a rol,
 * `permisos-arbol-legado.test.ts` (paridad del pliegue) y el reporte en seco de la #13429.
 */
function matriz(
  nombre: string, reparto: () => Map<string, Set<string>>, codigoDe: (c: string) => string = (c) => c,
  fuera: ReadonlySet<string> = new Set(),
) {
  describe(nombre, () => {
    for (const fila of RUTAS_RECONDUCIDAS.filter((f) => !DE_TODOS.has(f.codigo) && !fuera.has(f.codigo))) {
      it(`${etiqueta(fila)} → ${fila.codigo}: los 12 roles deciden como antes`, async () => {
        const antes = antesDe(fila);
        const desacuerdos: string[] = [];
        for (const rol of ROLES) {
          const motor = expandirSinCadena(reparto().get(rol) ?? []).has(codigoDe(fila.codigo));
          // HU #14114 (migración 0283, decisión de David: «solo Operaciones/admin»): el mensajero ya no registra viajes.
          // La foto estática aún le da POST /traslados; EXCEPCIÓN estrecha: solo ese rol + esa función. Para el
          // mensajero el motor debe decir NO; cualquier otro rol o función sigue medido contra la foto.
          const previo = antes.includes(rol) && !(rol === 'mensajero' && fila.codigo === 'logistica.traslado.registrar');
          if (motor !== previo) {
            desacuerdos.push(`${etiqueta(fila)} · rol ${rol}: antes ${previo ? 'SÍ' : 'NO'}, motor ${motor ? 'SÍ' : 'NO'}`);
          }
        }
        expect(desacuerdos).toEqual([]);
      });
    }
  });
}

describe('AC7 — las cuatro fuentes se corresponden una a una', () => {
  it('la lista es explícita y sin repetidos', () => {
    const llaves = RUTAS_RECONDUCIDAS.map(etiqueta);
    expect(new Set(llaves).size).toBe(llaves.length);
    expect(RUTAS_RECONDUCIDAS.length).toBeGreaterThan(0);
  });

  it('cada fila tiene su código MONTADO en el fuente (exigirFuncion a nivel de ruta, o tieneFuncion en línea), y ningún montaje queda fuera de la lista', () => {
    const montajes = montajesDeFunciones();
    const enFuente = new Set(montajes.map((m) => (m.metodo === null
      ? `${m.fichero} tieneFuncion → ${m.codigo}`
      : `${m.fichero} ${m.metodo} ${m.ruta} → ${m.codigo}`)));
    const enLista = new Set(RUTAS_RECONDUCIDAS.map((r) => (r.condicion
      ? `${r.fichero} tieneFuncion → ${r.codigo}`
      : `${r.fichero} ${r.metodo} ${r.ruta} → ${r.codigo}`)));
    const sinMontaje = [...enLista].filter((x) => !enFuente.has(x));
    const sinFila = [...enFuente].filter((x) => !enLista.has(x));
    expect(sinMontaje, 'filas de la lista SIN exigirFuncion/tieneFuncion en el código').toEqual([]);
    expect(sinFila, 'montajes del código SIN fila en la lista').toEqual([]);
  });

  it('cada fila está en la foto: nadie reconduce una ruta sin historial', () => {
    for (const fila of RUTAS_RECONDUCIDAS) expect(() => antesDe(fila)).not.toThrow();
  });

  it('el SQL sembrado conoce cada código de la lista (0179 ∪ 0181)', () => {
    const sembrados = new Set([...leerRepartoSembrado(MIGRACIONES_ANTES_DEL_ARBOL).values()].flatMap((s) => [...s]));
    const desconocidos = RUTAS_RECONDUCIDAS.filter((r) => !sembrados.has(enPlano(r.codigo))).map(etiqueta);
    // Un código que NINGÚN rol tiene sembrado es una guarda que responde 403 a todo el mundo. Solo hay
    // una, a propósito: el reemplazo del comprobante de pago nace sin rol (AC7 de la HU #13269) y el
    // administrador lo concede desde el panel. HU #13889 (ADR-0028): las cuatro del expediente documental
    // tampoco tienen reparto de partida: nacen en el árbol y las concede su acción (la 0248 solo marca a `admin`).
    // Cualquier otra es un olvido.
    expect(desconocidos).toEqual([
      // HU #13941: las tres funciones de Dr. Flit nacen en el árbol (la 0254 las da con su acción a `admin`).
      'flito-dr-flit/dr-flit.funciones.ts POST * [usar_ia]',
      'flito-dr-flit/dr-flit.funciones.ts POST * [radicar_soporte]',
      'flito-dr-flit/dr-flit.funciones.ts POST * [consultar_gestion]',
      'flito-bolsas-documentos/flito-bolsas-documentos.routes.ts GET /companias/:companiaId',
      'flito-bolsas-documentos/flito-bolsas-documentos.routes.ts GET /companias/:companiaId/tipos/:tipo/historial',
      'flito-bolsas-documentos/flito-bolsas-documentos.routes.ts POST /companias/:companiaId/tipos/:tipo',
      'flito-bolsas-documentos/flito-bolsas-documentos.routes.ts GET /documentos/:documentoId/archivo',
      // HU #13890 (ADR-0028 §5 E4): la fecha manual reutiliza `bolsas.documentos.cargar`, sin reparto de partida.
      'flito-bolsas-documentos/flito-bolsas-documentos.routes.ts PUT /documentos/:documentoId/fecha-expedicion',
      // HU #13964 (ADR-0028 adenda E7): retirar la vigente reutiliza `bolsas.documentos.cargar`, sin reparto de partida.
      'flito-bolsas-documentos/flito-bolsas-documentos.routes.ts POST /documentos/:documentoId/retirar',
      // HU #13893 (ADR-0028 §5 E6): el estado del lote reutiliza `bolsas.documentos.ver`, sin reparto de partida.
      'flito-bolsas-documentos/flito-bolsas-documentos.routes.ts POST /estado-lote',
      // Épica #14596, bloque 6 (D7): `procesos_automaticos.corridas.configurar` nace en el árbol (0336;
      // `accion.procesos_automaticos.configurar`, a `admin` y calcada a quien tiene `tramites.sincronizacion.configurar`); no se siembra.
      'flito-sync/flito-sync-procesos-automaticos.routes.ts PUT /detector-adquirido/interruptor',
      'flito-sync/flito-sync-procesos-automaticos.routes.ts PUT /detector-adquirido/hora',
      'flito-sync/flito-sync-procesos-automaticos.routes.ts POST /detector-adquirido/reintento',
      'flito-sync/flito-sync-procesos-automaticos.routes.ts PUT /vigencia-soat/interruptor',
      'flito-sync/flito-sync-procesos-automaticos.routes.ts PUT /vigencia-soat/hora',
      // Épica #14782: la 0341 retiró la compuerta y su «Entregar» (ADR-0057); el lote entregado que la reemplaza
      // nace en el árbol (0340; `tramites.lotes.generar` y `tramites.lotes.ver`, con sus acciones); no se siembra.
      'flito-lotes/flito-lotes.routes.ts POST /previsualizar',
      'flito-lotes/flito-lotes.routes.ts POST /',
      'flito-lotes/flito-lotes.routes.ts POST /:loteId/anular',
      'flito-lotes/flito-lotes.routes.ts GET /',
      'flito-lotes/flito-lotes.routes.ts GET /:loteId',
      'flito-lotes/flito-lotes.routes.ts POST /:loteId/items/buscar',
      // Épica #14713 (ADR-0056): `impuestos.clases_bajo_cilindraje.editar` nace en el árbol (0330;
      // `accion.impuestos.editar_clases_bajo_cilindraje`, solo `admin`); no se siembra.
      'flito-impuestos/flito-impuestos.clases-bajo-cilindraje.routes.ts POST /',
      'flito-impuestos/flito-impuestos.clases-bajo-cilindraje.routes.ts DELETE /:id',
      'flito-impuestos/flito-impuestos.recibo-reemplazo.routes.ts POST /:id/recibos/reemplazar-pago',
      // Épica #14163: `impuestos.certificacion_directa.gestionar` nace en el árbol (0274; `accion.impuestos.certificar_sin_tramite`, solo `admin`); no se siembra.
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts GET /certificacion-directa/catalogo',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts POST /certificacion-directa/extraer',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts GET /certificacion-directa',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts POST /certificacion-directa',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts GET /certificacion-directa/:id/factura',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts GET /certificacion-directa/:id/certificado',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts POST /certificacion-directa/:id/consultar',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts GET /certificacion-directa/:id',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts PATCH /certificacion-directa/:id',
      // HU #14665: eliminar, eliminar en lote y el ZIP de certificados reutilizan el mismo código, sin reparto de partida.
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts DELETE /certificacion-directa/:id',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts POST /certificacion-directa/eliminar-lote',
      'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts POST /certificacion-directa/certificados/zip',
      // Épica #14560 (ADR-0045): `tramites.vistas_columnas.administrar` nace en el árbol (0305;
      // `accion.tramites.administrar_vistas_columnas`, solo `admin`); no se siembra.
      'flito-vistas-columnas/flito-vistas-columnas.routes.ts PUT /:tablaId/predeterminada/general',
      'flito-vistas-columnas/flito-vistas-columnas.routes.ts POST * [compartidas]',
      // Épica #14783 (ADR-0052): `tramites.soportes.cambiar` nace en el árbol (0324 provisional;
      // `accion.tramites.cambiar_soportes`, solo `admin`); no se siembra.
      'flito-soportes-cambio/flito-soportes-cambio.routes.ts POST /:id/soportes/:soporteId/reemplazar',
      'flito-soportes-cambio/flito-soportes-cambio.routes.ts POST /:id/soportes/:soporteId/eliminar',
      // Bug #15126: `tramites.soportes.registrar_manual` nace en el árbol (0375;
      // `accion.tramites.registrar_soportes_manual`, solo `admin`); no se siembra.
      // Bug #15272: `tramites.excel.exportar` nace en el árbol (0396); no se siembra.
      'flito-tramites/flito-tramites.routes.ts POST /exportar',
      'flito-tramites/flito-tramites.routes.ts POST /:id/soat-manual',
      'flito-tramites/flito-tramites.routes.ts POST /:id/impuesto-manual',
      // Épica #14706 (addendum 2026-12-11 de ADR-0059): las cuatro mutaciones del MFA propio piden `perfil.mfa.gestionar`,
      // que nace en el árbol (la 0350 la reparte con su acción a quien tiene Perfil).
      'auth/auth-mfa.routes.ts POST /vincular',
      'auth/auth-mfa.routes.ts POST /vincular/confirmar',
      'auth/auth-mfa.routes.ts POST /rotar',
      'auth/auth-mfa.routes.ts POST /desactivar',
      // HU #13945: `clients.clientes.estado` nace absorbida por la acción exclusiva del Administrador
      // `accion.clientes.activar_desactivar`; la siembra la 0255 (solo `admin`), no el seed plano.
      'clients/clients.routes.ts GET /:id/impacto',
      'clients/clients.routes.ts PATCH /:id/estado',
      // HU #13954: `clients.clientes.eliminar`, absorbida por `accion.clientes.eliminar` (0258, solo `admin`).
      'clients/clients.routes.ts DELETE /:id',
      // HU #14354 (F5): los impactos de `proveedores-soat` y `proveedores-logistica` se retiraron; queda el de la gestión unificada.
      // HU #14148: la baja de proveedores de logística reutiliza `…proveedores.eliminar` (0263).
      // HU #14334: la gestión unificada reutiliza `…proveedores.estado` y `…proveedores.eliminar`, absorbidas (0261, 0263).
      'flito-parametrizacion/flito-proveedores.routes.ts GET /:id/impacto',
      'flito-parametrizacion/flito-proveedores.routes.ts PATCH /:id/estado',
      'flito-parametrizacion/flito-proveedores.routes.ts DELETE /:id',
      // HU #13960: `parametrizacion.proveedores.eliminar`, absorbida por `accion.clientes.eliminar_proveedores` (0263).
      // Épica #14590: las de la Torre de Control nacen en el árbol (la 0303 las da con su acción).
      'flito-torre/flito-torre.routes.ts POST /metricas/consultar',
      'flito-torre/flito-torre.routes.ts POST /metricas/exportar',
      'flito-torre/flito-torre.routes.ts POST /placa/buscar',
      'flito-torre/flito-torre.routes.ts GET /umbrales',
      'flito-torre/flito-torre.routes.ts PUT /umbrales/:clave',
      'flito-torre/flito-torre.tableros.routes.ts POST /ejecutivo',
      'flito-torre/flito-torre.tableros.routes.ts POST /comercial',
      'flito-torre/flito-torre.tableros.routes.ts POST /operativa',
      'flito-torre/flito-torre.tableros.routes.ts POST /financiera',
      // Y las nueve que la siguen: `GET /opciones`, los cuatro `/<tablero>/exportar` y el dinero EN LÍNEA (×4).
      'flito-torre/flito-torre.routes.ts GET /opciones',
      // ADR-0044 (Explorador flexible): las sugerencias de placa reutilizan `torre.placa.buscar`, también del árbol.
      'flito-torre/flito-torre.routes.ts POST /placa/sugerencias',
      'flito-torre/flito-torre.tableros.routes.ts POST /ejecutivo/exportar',
      'flito-torre/flito-torre.tableros.routes.ts POST /comercial/exportar',
      'flito-torre/flito-torre.tableros.routes.ts POST /operativa/exportar',
      'flito-torre/flito-torre.tableros.routes.ts POST /financiera/exportar',
      // Épica #14590 (B2): pestañas del Operativo; reutilizan `torre.tablero_operativo.ver` (nace en el árbol).
      'flito-torre/flito-torre.tableros.routes.ts POST /operativa/inventario',
      'flito-torre/flito-torre.tableros.routes.ts POST /operativa/soportes',
      'flito-torre/flito-torre.routes.ts POST /metricas/consultar [dinero]',
      'flito-torre/flito-torre.routes.ts POST /metricas/exportar [dinero]',
      'flito-torre/flito-torre.tableros.routes.ts POST * [dinero_tablero]',
      'flito-torre/flito-torre.tableros.routes.ts POST * [dinero_exportar]',
      // ADR-0047 (B1): el detalle universal; sus dos funciones nacen en el árbol (su migración), y en línea reutiliza el
      // dinero y las funciones de los tableros y del Explorador (también del árbol).
      'flito-torre/flito-torre.detalle.routes.ts POST /consultar',
      'flito-torre/flito-torre.detalle.routes.ts POST /exportar',
      'flito-torre/flito-torre.detalle.routes.ts POST * [dinero_detalle]',
      'flito-torre/flito-torre.detalle.routes.ts POST * [origen_ejecutivo]',
      'flito-torre/flito-torre.detalle.routes.ts POST * [origen_comercial]',
      'flito-torre/flito-torre.detalle.routes.ts POST * [origen_operativo]',
      'flito-torre/flito-torre.detalle.routes.ts POST * [origen_financiero]',
      'flito-torre/flito-torre.detalle.routes.ts POST * [origen_explorador]',
      // Épica #14590 (B3): el área Productos; su función nace en el árbol (0308).
      'flito-torre/flito-torre.tableros.routes.ts POST /productos',
      'flito-torre/flito-torre.tableros.routes.ts POST /productos/exportar',
      'flito-torre/flito-torre.detalle.routes.ts POST * [origen_productos]',
      // Épica #14590 (B4): el área Logística (su función nace en el árbol, 0309) y las subvistas de Financiera.
      'flito-torre/flito-torre.tableros.routes.ts POST /logistica',
      'flito-torre/flito-torre.tableros.routes.ts POST /logistica/exportar',
      'flito-torre/flito-torre.detalle.routes.ts POST * [origen_logistica]',
      // Épica #14590 (B5): la pestaña Equipo de Operativa (su función nace en el árbol, 0310; sin `/exportar`).
      'flito-torre/flito-torre.tableros.routes.ts POST /operativa/equipo',
      'flito-torre/flito-torre.detalle.routes.ts POST * [origen_equipo]',
      'flito-torre/flito-torre.tableros.routes.ts POST /financiera/facturacion',
      'flito-torre/flito-torre.tableros.routes.ts POST /financiera/bolsas',
      'flito-torre/flito-torre.tableros.routes.ts POST /financiera/facturacion/exportar',
      'flito-torre/flito-torre.tableros.routes.ts POST /financiera/bolsas/exportar',
      // Épica #14548 (ADR-0051): el visor de consumo de IA nace en el árbol (0321) y no tiene reparto de partida.
      'ia-consumo/ia-consumo.routes.ts GET /catalogos',
      'ia-consumo/ia-consumo.routes.ts POST /registros/buscar',
      'ia-consumo/ia-consumo.routes.ts GET /registros/:id',
      // Bloque B: la exportación y el contenido, también sin reparto de partida.
      'ia-consumo/ia-consumo.routes.ts POST /registros/exportar',
      'ia-consumo/ia-consumo.routes.ts POST /registros/:id/contenido',
      // Épica #14682 (ADR-0058, B1): `clients.torre_cliente.gestionar` nace en el árbol (0342;
      // `accion.clientes.torre_cliente`, exclusiva de `admin`); no se siembra.
      'flito-torre-cliente/flito-torre-cliente.routes.ts GET /companias/:clienteId/enlace',
      'flito-torre-cliente/flito-torre-cliente.routes.ts PUT /companias/:clienteId/enlace',
      'flito-torre-cliente/flito-torre-cliente.routes.ts POST /companias/:clienteId/enlace/regenerar',
      // B3: el Excel de la torre del cliente desde la ficha (misma función).
      'flito-torre-cliente/flito-torre-cliente.routes.ts POST /companias/:clienteId/exportar',
      // Bug #14921: `descarte.masivo.ejecutar` nace en el árbol (0343; `accion.procesos_automaticos.descarte_masivo`,
      // exclusiva de `admin`); no se siembra.
      'flito-descarte/flito-descarte.routes.ts POST /previsualizar',
      'flito-descarte/flito-descarte.routes.ts POST /ejecutar',
      // Épica #14712: las cuatro del envío de soportes nacen en el árbol (0346, `accion.envios.*` y
      // `accion.envios_config.configurar`, a `admin`); no se siembran.
      // Épica #14712 (0372): `envio_soportes.ajustes.gestionar` nace en el árbol (`accion.envios_config.ajustes`, exclusiva de admin).
      'flito-envio-soportes/flito-envio-soportes.routes.ts POST /probar',
      'flito-envio-soportes/flito-envio-soportes.routes.ts POST /enviar',
      'flito-envio-soportes/flito-envio-soportes.routes.ts GET /avisos',
      'flito-envio-soportes/flito-envio-soportes.routes.ts POST /avisos/:id/reconocer',
      'flito-envio-soportes/flito-envio-soportes.routes.ts GET /ajustes',
      'flito-envio-soportes/flito-envio-soportes.routes.ts PUT /ajustes',
      'flito-envio-soportes/flito-envio-soportes.routes.ts GET /config/companias',
      'flito-envio-soportes/flito-envio-soportes.routes.ts GET /config/usuarios-prueba',
      'flito-envio-soportes/flito-envio-soportes.routes.ts GET /config/:companiaId',
      'flito-envio-soportes/flito-envio-soportes.routes.ts PUT /config/:companiaId',
      'flito-envio-soportes/flito-envio-soportes.routes.ts POST /config/:companiaId/estado',
      // Bug #15200: programaciones por línea (nacen en el árbol; reutilizan `envio_soportes.config.editar`).
      'flito-envio-soportes/flito-envio-soportes.routes.ts POST /config/:companiaId/programaciones',
      'flito-envio-soportes/flito-envio-soportes.routes.ts PUT /config/:companiaId/programaciones/:configId',
      'flito-envio-soportes/flito-envio-soportes.routes.ts POST /config/:companiaId/programaciones/:configId/eliminar',
      'flito-envio-soportes/flito-envio-soportes.routes.ts GET /config/:companiaId/historial',
      'flito-envio-soportes/flito-envio-soportes.routes.ts GET /companias/:companiaId/correos',
      'flito-envio-soportes/flito-envio-soportes.routes.ts PUT /companias/:companiaId/correos',
      'flito-envio-soportes/flito-envio-soportes.routes.ts POST /bandeja/buscar',
      'flito-envio-soportes/flito-envio-soportes.routes.ts GET /tramites/:tramiteId/envios',
      'flito-envio-soportes/flito-envio-soportes.routes.ts POST /reenviar',
      // Épica #14911 (ADR-0061): las tres de la ficha «Cliente 360» nacen en el árbol (0351, `accion.clientes_360.*`, a
      // `admin`); no se siembran.
      'flito-clientes-360/flito-clientes-360.routes.ts GET /clientes',
      'flito-clientes-360/flito-clientes-360.routes.ts POST /clientes/:clienteId/ficha',
      'flito-clientes-360/flito-clientes-360.routes.ts POST /clientes/:clienteId/detalle',
      // Épica #14911 (ADR-0061, PR b): la rutina de la ficha (0355) y las once de informes (0354) nacen en el árbol; no se
      // siembran.
      'flito-clientes-360/flito-clientes-360.routes.ts GET /clientes/:clienteId/rutina',
      'flito-clientes-360/flito-clientes-360.routes.ts PUT /clientes/:clienteId/rutina',
      'flito-clientes-360/flito-clientes-360.routes.ts DELETE /clientes/:clienteId/rutina/:filaId',
      'flito-informes/flito-informes.routes.ts GET /clientes',
      'flito-informes/flito-informes.routes.ts GET /modelos',
      'flito-informes/flito-informes.routes.ts POST /modelos',
      'flito-informes/flito-informes.routes.ts PUT /modelos/:id',
      'flito-informes/flito-informes.routes.ts DELETE /modelos/:id',
      'flito-informes/flito-informes.routes.ts POST /informes/buscar',
      'flito-informes/flito-informes.routes.ts POST /informes',
      'flito-informes/flito-informes.routes.ts GET /informes/:id',
      'flito-informes/flito-informes.routes.ts GET /informes/:id/pdf',
      'flito-informes/flito-informes.routes.ts PUT /informes/:id/hallazgos',
      'flito-informes/flito-informes.routes.ts POST /informes/:id/confirmar',
      // Épica #14911 (ADR-0061, PR c1): envío y programaciones (0357) nacen en el árbol; no se siembran.
      'flito-informes/flito-informes.routes.ts GET /informes/:id/envio',
      'flito-informes/flito-informes.routes.ts POST /informes/:id/enviar',
      'flito-informes/flito-informes.routes.ts POST /programaciones/buscar',
      'flito-informes/flito-informes.routes.ts GET /programaciones/:id',
      'flito-informes/flito-informes.routes.ts POST /programaciones',
      'flito-informes/flito-informes.routes.ts PUT /programaciones/:id',
      'flito-informes/flito-informes.routes.ts DELETE /programaciones/:id',
      // Épica #15147 (ADR-0066): las de la conexión de Outlook nacen en el árbol (0379, `accion.comprobantes_outlook.*`, a `admin`); no se siembran. + GET /historial (mismo código `ver`).
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts GET /conexion',
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts GET /remitentes',
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts GET /historial',
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts POST /oauth/iniciar',
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts POST /desconectar',
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts PATCH /conexion',
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts PUT /remitentes',
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts GET /admin/conexiones',
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts PUT /admin/conexiones/:id/remitentes',
      // Épica #15149 (ADR-0067): las de Drives y secretarías nacen en el árbol (0385, `accion.drives_secretarias.*`, a `admin`); no se siembran.
      // Eran trece; el PR-b retiró `GET /conexiones/:id/archivos` (lo sustituye `POST …/archivos/buscar`).
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts GET /conexiones',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts POST /conexiones',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts PATCH /conexiones/:id',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts POST /conexiones/resolver-enlace',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts POST /conexiones/:id/probar',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts POST /conexiones/:id/resolver-enlace',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts GET /conexiones/:id/historial',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts GET /conexiones/:id/historial/:archivoId',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts POST /conexiones/:id/procesar',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts PATCH /conexiones/:id/automatico',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts POST /conexiones/:id/desactivar',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts POST /conexiones/:id/reactivar',
      // Épica #15149 (D14, subcarpetas): +3, reutilizan `listar_archivos` (2) y `gestionar`; no se siembran.
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts POST /conexiones/:id/archivos/buscar',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts GET /conexiones/:id/carpetas/excluidas',
      'flito-drives-secretarias/flito-drives-secretarias.routes.ts PUT /conexiones/:id/carpetas/:carpetaId/exclusion',
      // Épica #15202 (ADR-0069): las de los tickets nacen en el árbol (0398, a `admin`); no se siembran.
      'flito-tickets/flito-tickets.routes.ts GET /opciones',
      'flito-tickets/flito-tickets.routes.ts GET /opciones/modulos',
      'flito-tickets/flito-tickets.routes.ts POST /opciones/companias/buscar',
      'flito-tickets/flito-tickets.routes.ts GET /asignables',
      'flito-tickets/flito-tickets.routes.ts POST /',
      'flito-tickets/flito-tickets.routes.ts POST / [asignar]',
      'flito-tickets/flito-tickets.routes.ts POST /buscar',
      'flito-tickets/flito-tickets.routes.ts GET /numero/:numero',
      'flito-tickets/flito-tickets.routes.ts GET /:id',
      'flito-tickets/flito-tickets.routes.ts GET /:id/eventos',
      'flito-tickets/flito-tickets.routes.ts POST /:id/adjuntos',
      'flito-tickets/flito-tickets.routes.ts GET /:id/adjuntos/:adjuntoId',
      'flito-tickets/flito-tickets.routes.ts POST /:id/estado',
      'flito-tickets/flito-tickets.routes.ts POST /:id/clasificacion',
      'flito-tickets/flito-tickets.routes.ts POST /:id/asignar',
      'flito-tickets/flito-tickets.routes.ts POST /:id/notas',
      'flito-tickets/flito-tickets.routes.ts POST /:id/respuestas',
      'flito-tickets/flito-tickets.routes.ts POST /:id/respuestas/vista',
      'flito-tickets/flito-tickets.routes.ts POST /:id/resolver',
      'flito-tickets/flito-tickets.routes.ts POST /:id/reabrir',
      'flito-tickets/flito-tickets.routes.ts POST /:id/enlace/reenviar',
      'flito-tickets/flito-tickets.routes.ts POST /:id/enlace/revocar',
      'flito-tickets/flito-tickets.config.routes.ts GET /catalogos',
      'flito-tickets/flito-tickets.config.routes.ts POST /catalogos/tipos',
      'flito-tickets/flito-tickets.config.routes.ts PATCH /catalogos/tipos/:id',
      'flito-tickets/flito-tickets.config.routes.ts POST /catalogos/areas',
      'flito-tickets/flito-tickets.config.routes.ts PATCH /catalogos/areas/:id',
      'flito-tickets/flito-tickets.config.routes.ts PATCH /catalogos/prioridades/:codigo',
      'flito-tickets/flito-tickets.config.routes.ts GET /catalogos/modulos',
      'flito-tickets/flito-tickets.config.routes.ts PATCH /catalogos/modulos/:id',
      'flito-tickets/flito-tickets.config.routes.ts POST /catalogos/modulos/:id/fusionar',
      'flito-tickets/flito-tickets.config.routes.ts GET /reglas/areas',
      'flito-tickets/flito-tickets.config.routes.ts PUT /reglas/areas',
      'flito-tickets/flito-tickets.config.routes.ts DELETE /reglas/areas/:id',
      'flito-tickets/flito-tickets.config.routes.ts POST /directorio/buscar',
      'flito-tickets/flito-tickets.config.routes.ts POST /directorio/cuentas/buscar',
      'flito-tickets/flito-tickets.config.routes.ts POST /directorio',
      'flito-tickets/flito-tickets.config.routes.ts PATCH /directorio/:id',
      'flito-tickets/flito-tickets.config.routes.ts POST /directorio/:id/vincular',
      'flito-tickets/flito-tickets.config.routes.ts GET /correo',
      'flito-tickets/flito-tickets.config.routes.ts PUT /correo',
      'flito-tickets/flito-tickets.credenciales.routes.ts GET /sistemas',
      'flito-tickets/flito-tickets.credenciales.routes.ts POST /sistemas',
      'flito-tickets/flito-tickets.credenciales.routes.ts PATCH /sistemas/:id',
      'flito-tickets/flito-tickets.credenciales.routes.ts POST /sistemas/:id/credenciales',
      'flito-tickets/flito-tickets.credenciales.routes.ts POST /credenciales/:id/rotar',
      'flito-tickets/flito-tickets.credenciales.routes.ts POST /credenciales/:id/revocar',
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts GET /config', // 0381
      'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts PUT /config', // 0381
    ]);
  });
});

describe('HU #13428 (P-22) — las guardas de Perfil: antes las pasaba cualquiera; después, cada rol por su acción', () => {
  it('las dos filas de Perfil están en la lista y en la foto con los 12 roles que había el día de la foto', () => {
    const filas = RUTAS_RECONDUCIDAS.filter((f) => DE_TODOS.has(f.codigo));
    // Épica #14706: `GET /api/auth/mfa` reutiliza `perfil.datos.ver` (tres filas, dos códigos; mismos 12 roles en la foto).
    expect([...new Set(filas.map((f) => f.codigo))].sort()).toEqual(['perfil.contrasena.cambiar', 'perfil.datos.ver']);
    // Épica #14590: los dos roles de gerencia nacen en la 0303, después de la foto; Perfil se lo da la 0303
    // como a todo rol nuevo (lo comprueba el test siguiente, que pliega las migraciones).
    const deLaFoto = ROLES.filter((r) => !(ROLES_NUEVOS_TORRE as readonly string[]).includes(r));
    for (const f of filas) expect([...antesDe(f)].sort()).toEqual([...deLaFoto].sort());
  });

  it('plegadas las migraciones (la 0303 incluida, por los dos roles de gerencia), el motor se las concede a los 14 roles', async () => {
    fijarFuenteDePermisos(fuenteDesde(leerRepartoSembrado()));
    try {
      for (const rol of ROLES) invalidarPermisosDe(subDe(rol));
      for (const rol of ROLES) {
        const p = await resolverPermisos(subDe(rol));
        for (const op of DE_TODOS) expect(p.ok && p.funciones.has(op), `${rol} ${op}`).toBe(true);
      }
    } finally {
      fijarFuenteDePermisos(null);
      for (const rol of ROLES) invalidarPermisosDe(subDe(rol));
    }
  });
});

matriz('AC7 — el motor alimentado con el SQL de la 0179 + 0181 decide, ruta a ruta y rol a rol, lo mismo que el requireRole de antes', () => leerRepartoSembrado(MIGRACIONES_ANTES_DEL_ARBOL), enPlano, DE_EXCLUSIVAS);

// ── Variante contra la base real ─────────────────────────────────────────────────────────────────
const URL_BASE = process.env.TEST_DATABASE_URL;
const repartoDeLaBase = new Map<string, Set<string>>();

describe.skipIf(!URL_BASE)('AC7 — la misma matriz, leyendo permisos_rol_funcion de la base real', () => {
  beforeAll(async () => {
    const sql = postgres(URL_BASE!, { max: 1, onnotice: () => {} });
    try {
      const filas = await sql`SELECT rol_codigo, funcion_codigo FROM permisos_rol_funcion`;
      for (const f of filas) {
        if (!repartoDeLaBase.has(f.rol_codigo)) repartoDeLaBase.set(f.rol_codigo, new Set());
        repartoDeLaBase.get(f.rol_codigo)!.add(f.funcion_codigo);
      }
    } finally { await sql.end(); }
  });
  // Épica #14590: la Torre no tiene «antes» (la foto la registra sin rol: nació en el árbol con la 0303), así que la
  // paridad con el `requireRole` no se puede medir; su reparto rol a rol (`REPARTO_TORRE`) lo fija
  // `flito-torre/flito-torre-permisos.test.ts` contra el SQL de la 0303.
  // Épica #14548 (ADR-0051): el visor de consumo de IA nace en el árbol (0321) y tampoco tiene «antes» con `requireRole`.
  matriz('base real', () => repartoDeLaBase, undefined, new Set([...OPERACIONES_TORRE, ...OPERACIONES_IA_CONSUMO]));
});
