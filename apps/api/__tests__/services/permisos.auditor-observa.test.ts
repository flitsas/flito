// HU #12083 — «Auditoría observa, no ejecuta» (AC6), rol por rol.
//
// «Lectura» y «ejecución» se derivan del MÉTODO HTTP de la foto (`inventario.generado.ts`), no del
// sufijo del código: es lo que había (`LECTURA = requireRole('admin','auditor')` protegía solo `GET`
// en los 11 módulos donde el auditor existía) y lo único medible sin interpretar nombres. Medido el
// 10/09/2026: 41 rutas `GET` con `auditor`, 0 no-GET. La HU #12373 retiró la única lectura de tarifas
// (`parametrizacion.tarifas.listar`, DELETE en la 0182): quedan 40. La HU #12171 le da las dos
// lecturas del historial de usuarios (`usuarios.auditoria.*`): 42. La HU #12545 le da la lectura de
// los servicios adicionales de un trámite (`finanzas.servicios_adicionales.ver`): el GET va por el
// motor con `ver` para admin, financiera y auditor, con el mismo alcance que la `LECTURA` del reporte
// de costos (ADR-0017); `asignar` y `quitar` se quedan en admin y financiera. 43. La HU #12997 le da
// el detalle de las incompletas SOAT (GET): 44, y la búsqueda (`POST …/buscar`, PII en el cuerpo), que
// es la única lectura por POST y va en `LECTURAS_POR_POST`. La HU #13422 trae al motor las dos
// `LECTURA` legacy por rol (admin, auditor, financiera): `clients.clientes.ver` (GET) y
// `finanzas.reporte_costos.ver`, que cubre los GET del reporte Y sus dos `POST …/export` —el auditor ya
// exportaba con aquella `LECTURA`—: 46, y la exportación va en `EXPORTACIONES_POR_POST`.
//
// Tres asertos sobre el auditor, contra el SEED parseado (0179 + 0181, `helpers/permisos-seed-sql.ts`),
// no contra la foto ni el catálogo: lo que decide en producción es lo sembrado.
//   1. tiene EXACTAMENTE los 43 códigos de las rutas GET que la foto le concede (lista explícita,
//      agrupada por módulo);
//   2. ninguno de sus códigos corresponde a una ruta no-GET de la foto ni a una guarda en línea;
//   3. secundario: ninguno termina en verbo de ejecución. Redundante con 2 a propósito: si mañana un
//      GET ejecuta algo, este es el que lo cuenta.
// Y para los otros 11 roles, el mismo esquema en una tabla: `rol → códigos del seed` comparado con la
// foto. Es la vista por rol de la paridad (AC7) sin el motor en medio: si aquella está verde, esto lo
// está; si esto se pone rojo, dice QUÉ rol ganó o perdió.

import { describe, it, expect } from 'vitest';
import { USER_ROLES } from '@operaciones/shared-types';
// HU #12873: el seed de la reconducción es el del mundo PLANO (≤ 0231); el árbol (0232/0233) y sus
// pérdidas por la regla «todos» los vigilan `migracion-0233.test.ts` y el reporte en seco de la HU.
import { leerRepartoSembrado, MIGRACIONES_ANTES_DEL_ARBOL } from '../helpers/permisos-seed-sql.js';
import { GUARDAS_MEDIDAS } from '../../src/modules/permisos/inventario.generado.js';
import { FUNCIONES_EXCLUSIVAS_ADMIN, OPERACIONES_DECLARADAS } from '../../src/modules/permisos/catalogo-operaciones.js';
import { llaveDe } from '../../src/modules/permisos/inventario-guardas.js';
// HU #13428: la unión de las operaciones nuevas de todas las áreas (Finanzas y Administración/Clientes/Perfil).
import {
  ACCIONES_ARBOL, PARTIDAS_DE_OPERACIONES_NUEVAS as PARTIDA_DE_OPERACION_NUEVA,
} from '../../src/modules/permisos/arbol/expansion.js';
import { OPERACIONES_NACIDAS_EN_EL_ARBOL } from '../../src/modules/permisos/arbol/acciones-finanzas.js';

/** Los 43 códigos de lectura del auditor, fijados a mano desde la foto y agrupados por módulo. */
export const LECTURAS_DEL_AUDITOR = {
  // HU #12997: + el detalle de una solicitud por validar o descartada (GET), reparto de `soat.solicitud.ver`.
  soat: ['soat.cola.ver', 'soat.cola.filtrar', 'soat.solicitud.ver', 'soat.solicitud.ver_historial', 'soat.solicitud.ver_soportes', 'soat.incompleta.ver'],
  impuestos: ['impuestos.cola.ver', 'impuestos.cola.filtrar', 'impuestos.tramite.ver', 'impuestos.tramite.ver_historial', 'impuestos.tramite.ver_soportes'],
  derechos: ['derechos.cola.ver', 'derechos.cola.filtrar', 'derechos.drive.listar', 'derechos.drive.ver_registro', 'derechos.candidatos.ver', 'derechos.soporte.descargar'],
  revisiones: ['revisiones.cola.ver', 'revisiones.campos.ver', 'revisiones.soporte.descargar'],
  // Épica #14782 (0341): la compuerta se retiró con sus rutas (`compuerta.cola.ver`, `compuerta.tramite.ver`).
  tramites: ['tramites.cola.ver', 'tramites.cola.filtrar', 'tramites.tramite.ver_historial', 'tramites.tramite.ver_soportes'],
  tablero: ['tablero.tablero.ver'],
  bitacora: ['bitacora.bitacora.ver', 'bitacora.bitacora.ver_recurso'],
  logistica: ['logistica.consola.ver', 'logistica.consola.filtrar', 'logistica.actas.listar', 'logistica.actas.ver', 'logistica.actas.descargar', 'logistica.documento.ver'],
  liquidacion: ['liquidacion.liquidacion.ver', 'liquidacion.liquidacion.ver_eventos'],
  // HU #12373 retiró `parametrizacion.tarifas.listar`: el auditor ya no ve el cuadro de tarifas.
  parametrizacion: ['parametrizacion.companias.listar', 'parametrizacion.proveedores.listar', 'parametrizacion.proveedores.historial', 'parametrizacion.organismos.listar', 'parametrizacion.organismos.ver_vigencias'],
  // HU #12171 — el historial de cambios de usuarios y permisos: solo lectura, y las dos son GET.
  usuarios: ['usuarios.auditoria.ver', 'usuarios.auditoria.filtrar'],
  // HU #12545 / ADR-0017 — los servicios adicionales asignados a un trámite: el GET los concede a
  // admin, financiera y auditor; `asignar` y `quitar` (POST / DELETE) no son del auditor.
  // HU #13422: + el reporte de costos (sus GET; sus exportaciones POST, en EXPORTACIONES_POR_POST).
  finanzas: ['finanzas.servicios_adicionales.ver', 'finanzas.reporte_costos.ver'],
  // HU #13422: el listado de clientes y proveedores (la `LECTURA` legacy por rol).
  clients: ['clients.clientes.ver'],
  // HU #13423: el tablero LAFT (la guarda de rol lo incluía), la parametrización de Siigo y la acción
  // `consultar` (la vieja tabla de roles por acción le daba ambas) y la consulta de vehículos (antes la
  // alcanzaba cualquier sesión; la 0230 la copia de `pagina.soat`, que el auditor tiene).
  laft: ['laft.tablero.ver'],
  siigo: ['siigo.parametrizacion.ver', 'siigo.factura.consultar'],
  vehicles: ['vehicles.vehiculos.consultar'],
} as const;

/**
 * HU #13423 — lecturas cuya guarda NO es una ruta GET simple, cada una con su porqué:
 *   · `siigo.factura.consultar` se decide EN LÍNEA (`siigo.permisos.ts`, una guarda por acción) y su
 *     verbo es el nombre de la acción de Siigo, no una ejecución;
 *   · `vehicles.vehiculos.consultar` cubre también `POST /:vin/historial/sync` (refrescar el pasaporte),
 *     que antes alcanzaba cualquier sesión: quitárselo al auditor sería una pérdida (AC6).
 */
const LECTURAS_13423_NO_GET = ['siigo.factura.consultar', 'vehicles.vehiculos.consultar'] as const;

/**
 * Sufijos que en la foto solo aparecen en rutas NO-GET (medidos el 10/09/2026). `exportar` y
 * `descargar` van en los dos lados (un `GET /:id/certificado` descarga) y por eso no están.
 */
const VERBOS_DE_EJECUCION = /\.(accionar|activar|asignar|asumir|borrar|buscar|cambiar|cambiar_ajena|cambiar_estado|cargar|cerrar|certificar|certificar_lote|conciliar|confirmar|consultar|corregir|crear|desbloquear|descartar|despachar|devolver|editar|entregar|enviar|escanear|evaluar|facturar|fijar_modalidad|forzar_continuar|generar|gestionar|guardar_token|iniciar|iniciar_partes|invalidar|invitar|lanzar|leer|liquidar|liquidar_lote|pedir_ambos|pedir_impuestos|pedir_soat|preconsultar|previsualizar|procesar|procesar_async|reactivar|rechazar|rechazar_ot|recruzar|reemplazar|registrar|reportar_novedad|reprocesar|resolver|reversar|revocar|sembrar|sugerir|tomar|validar|verificar_enlace)$/;

/**
 * HU #12997 — lecturas que van por `POST` SOLO porque el filtro lleva PII en el CUERPO (AGENTS.md §14:
 * VIN o documento nunca en la query). No escriben nada. Es la única excepción a «lectura = GET», se
 * lista a mano y el aserto de abajo exige que sean `POST …/buscar` de la foto con `auditor`.
 */
const LECTURAS_POR_POST = ['soat.incompletas.buscar'] as const;

/**
 * HU #13422 — códigos de LECTURA cuyas guardas son GET y, además, `POST …/export` (descargar el mismo
 * reporte que se lee). Es la `LECTURA` legacy del reporte de costos, que ya cubría el export para el
 * auditor. Épica #15055 B3 PR2: también `POST /viajes/mes/buscar` (lectura con filtros en el cuerpo).
 * El aserto exige que sus guardas no-GET sean `POST …/export` o `POST …/buscar` con `auditor`.
 */
const EXPORTACIONES_POR_POST = ['finanzas.reporte_costos.ver'] as const;

/**
 * HU #13684 — códigos de LECTURA COMPARTIDOS entre un GET y un `POST …/buscar`: a diferencia de
 * `LECTURAS_POR_POST` (código exclusivo de su ruta POST), aquí el código es el del listado GET y la
 * ruta POST es la misma lectura con los filtros en el CUERPO (AGENTS.md §14). `tramites.cola.ver`
 * guarda `GET /` de flito-tramites y `POST /novedades/buscar` (¿hay trámites nuevos o actualizados?).
 * HU #13837: `soat.cola.ver` guarda `GET /` de flito-soat y `POST /buscar` (consulta de gestión de Dr. Flit).
 * HU #13838: `impuestos.cola.ver` y `derechos.cola.ver`, igual: `GET /` de su módulo y `POST /buscar`.
 * HU #14125: `logistica.consola.ver` guarda `GET /` de logística y `POST /traslados/buscar` (la placa va en el cuerpo).
 * Épica #15021, bloque 5: y también `POST /historial/buscar` (la búsqueda por placa, con la placa en el cuerpo).
 * El aserto exige al menos una guarda GET y que TODAS sus guardas no-GET sean `POST …/buscar` sin
 * condición y con `auditor`; cualquier otro código no-GET del auditor sigue fallando en (2).
 */
const LECTURAS_GET_CON_BUSCAR_POR_POST = [
  'tramites.cola.ver', 'soat.cola.ver', 'impuestos.cola.ver', 'derechos.cola.ver',
  'logistica.consola.ver', // HU #14125; Épica #15021, bloque 5: + POST /historial/buscar
] as const;

const codigoDeLlave = new Map(OPERACIONES_DECLARADAS.map((o) => [o.llave, o.codigo]));
// HU #13427: este archivo mide el mundo PLANO (seed ≤ 0231): una guarda que hoy pide una operación nueva se lee
// con su código de PARTIDA (la de página, `finanzas.gastos_diarios.ver`, no es operación del mundo plano).
const codigoDe = (g: (typeof GUARDAS_MEDIDAS)[number]) => {
  const c = codigoDeLlave.get(llaveDe(g))!;
  return PARTIDA_DE_OPERACION_NUEVA[c] ?? c;
};
const sembrado = leerRepartoSembrado(MIGRACIONES_ANTES_DEL_ARBOL);
// Solo el grupo `operaciones` de la acción exclusiva (su `apoyo`, `clients.clientes.ver`, sí es del mundo plano).
const DE_EXCLUSIVAS = new Set([
  ...FUNCIONES_EXCLUSIVAS_ADMIN.flatMap((a) => ACCIONES_ARBOL[a]?.operaciones ?? []),
  // Épica #14163: nace en el árbol (0274), sin partida en el mundo plano; la concede `apoyo` de su acción.
  ...OPERACIONES_NACIDAS_EN_EL_ARBOL,
]);
const operacionesDe = (rol: string) => [...(sembrado.get(rol) ?? [])].filter((c) => !c.startsWith('pagina.')).sort();

describe('AC6 — el auditor conserva todas las lecturas y ninguna ejecución', () => {
  const esperadas: string[] = Object.values(LECTURAS_DEL_AUDITOR).flat().slice().sort();
  const porPost = new Set<string>(LECTURAS_POR_POST);
  const exportan = new Set<string>([...EXPORTACIONES_POR_POST, ...LECTURAS_13423_NO_GET]);

  it('la lista fijada son 49 códigos (46 + 4 de la HU #13423 + historial de proveedores, HU #14335 − 2 de la compuerta, Épica #14782), todos de rutas GET de la foto con `auditor`', () => {
    expect(esperadas).toHaveLength(49);
    const enFoto = new Set(GUARDAS_MEDIDAS.filter((g) => g.metodo === 'GET' && g.roles.includes('auditor')).map(codigoDe).filter((c) => !c.startsWith('pagina.')));
    expect([...enFoto].sort()).toEqual(esperadas);
  });

  it('las lecturas por POST son `POST …/buscar` de la foto con `auditor`, y nada más', () => {
    for (const c of LECTURAS_POR_POST) {
      const gs = GUARDAS_MEDIDAS.filter((g) => codigoDe(g) === c);
      expect(gs, c).toHaveLength(1);
      expect(gs[0]!.metodo).toBe('POST');
      expect(gs[0]!.ruta).toMatch(/\/buscar$/);
      expect(gs[0]!.condicion).toBeUndefined();
      expect(gs[0]!.roles).toContain('auditor');
    }
  });

  it('HU #13422 — las exportaciones por POST (y lecturas POST …/buscar del mismo código): no-GET con `auditor`', () => {
    for (const c of EXPORTACIONES_POR_POST) {
      const noGet = GUARDAS_MEDIDAS.filter((g) => codigoDe(g) === c && g.metodo !== 'GET');
      expect(noGet.length, c).toBeGreaterThan(0);
      for (const g of noGet) {
        expect(g.metodo, llaveDe(g)).toBe('POST');
        // HU #13422: …/export; Épica #15055 B3 PR2: …/mes/buscar reutiliza el mismo código.
        expect(g.ruta, llaveDe(g)).toMatch(/\/(export|buscar)$/);
        expect(g.condicion).toBeUndefined();
        expect(g.roles).toContain('auditor');
      }
    }
  });

  it('HU #13684 — las lecturas GET con `POST …/buscar`: guarda GET + guardas no-GET todas `POST …/buscar` con `auditor`', () => {
    for (const c of LECTURAS_GET_CON_BUSCAR_POR_POST) {
      expect(esperadas, c).toContain(c);
      const gs = GUARDAS_MEDIDAS.filter((g) => codigoDe(g) === c);
      // Ninguna guarda en línea (ni GET ni POST): la excepción del aserto (2) exime el código entero.
      expect(gs.filter((g) => g.condicion).map(llaveDe), c).toEqual([]);
      expect(gs.some((g) => g.metodo === 'GET'), c).toBe(true);
      const noGet = gs.filter((g) => g.metodo !== 'GET');
      expect(noGet.length, c).toBeGreaterThan(0);
      for (const g of noGet) {
        expect(g.metodo, llaveDe(g)).toBe('POST');
        expect(g.ruta, llaveDe(g)).toMatch(/\/buscar$/);
        expect(g.condicion, llaveDe(g)).toBeUndefined();
        expect(g.roles, llaveDe(g)).toContain('auditor');
      }
    }
  });

  it('(1) el seed le da EXACTAMENTE esos 50 más las lecturas por POST: ni uno más, ni uno menos', () => {
    const suyas = operacionesDe('auditor').filter((c) => !porPost.has(c));
    for (const c of LECTURAS_POR_POST) expect(operacionesDe('auditor'), c).toContain(c);
    const deMas = suyas.filter((c) => !esperadas.includes(c));
    const deMenos = esperadas.filter((c) => !suyas.includes(c));
    expect(deMas, 'códigos que el auditor tiene sembrados y no debería').toEqual([]);
    expect(deMenos, 'lecturas que el auditor perdió').toEqual([]);
  });

  it('(2) ninguno de sus códigos es de una ruta no-GET de la foto ni de una guarda en línea', () => {
    const noLectura = new Set(GUARDAS_MEDIDAS.filter((g) => g.metodo !== 'GET' || g.condicion).map(codigoDe));
    const conBuscar = new Set<string>(LECTURAS_GET_CON_BUSCAR_POR_POST);
    expect(operacionesDe('auditor').filter((c) => noLectura.has(c) && !porPost.has(c) && !exportan.has(c) && !conBuscar.has(c))).toEqual([]);
  });

  it('(3) ninguno de sus códigos termina en verbo de ejecución', () => {
    expect(operacionesDe('auditor').filter((c) => VERBOS_DE_EJECUCION.test(c) && !porPost.has(c) && !exportan.has(c))).toEqual([]);
  });

  it('los tres GET sin auditor siguen sin él: la factura de venta, el certificado y la ruta del mensajero', () => {
    // No es una omisión de la foto: `impuestos.factura.ver` y `.certificado.descargar` entregan un
    // documento con datos del titular y `logistica.ruta.ver` es la ruta de un mensajero concreto.
    const suyas = new Set(operacionesDe('auditor'));
    for (const c of ['impuestos.factura.ver', 'impuestos.certificado.descargar', 'logistica.ruta.ver']) {
      expect(suyas.has(c), c).toBe(false);
    }
  });
});

describe('AC6 — rol por rol: lo sembrado es lo que la foto concedía', () => {
  for (const rol of USER_ROLES) {
    it(`${rol}: sus operaciones en el seed son exactamente las de las rutas que la foto le daba`, () => {
      // Sin repetidos: desde la HU #13421 varias guardas legacy comparten código («Administrar <ítem>»).
      // HU #13945: las operaciones absorbidas por una acción EXCLUSIVA del Administrador nacen en el árbol (su acción
      // la siembra la 0255, no el seed plano ≤ 0231) y no tienen partida: no son del mundo que mide este archivo.
      const desdeFoto = [...new Set(GUARDAS_MEDIDAS.filter((g) => g.roles.includes(rol)).map(codigoDe)
        .filter((c) => !c.startsWith('pagina.') && !DE_EXCLUSIVAS.has(c)
          // HU #14114 (migración 0283, decisión de David: «solo Operaciones/admin»): el mensajero ya no registra
          // viajes; la foto aún le da POST /traslados. Excepción estrecha: solo ese rol y esa función.
          && !(rol === 'mensajero' && c === 'logistica.traslado.registrar')))].sort();
      expect(operacionesDe(rol)).toEqual(desdeFoto);
    });
  }

  it('los roles con operaciones son los once de la foto, y conductor no tiene ninguna', () => {
    // HU #13421: compliance, lider_pesv y supervisor_flota reciben los transitorios «Administrar <ítem>»
    // de PESV que hoy les daba su `requireRole` (antes de la 0227 no tenían ninguna operación).
    const conOperaciones = USER_ROLES.filter((r) => operacionesDe(r).length > 0).sort();
    expect(conOperaciones).toEqual(['admin', 'auditor', 'cliente', 'compliance', 'financiera', 'gestor_impuestos', 'lider_pesv', 'mensajero', 'proveedor', 'supervisor_flota', 'transito']);
  });
});
