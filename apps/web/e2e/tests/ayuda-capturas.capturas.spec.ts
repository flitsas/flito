// Ayuda FLITO — capturas reproducibles de las fichas sobre datos demo (HU #13769).
//
// NO es un test de regresión: genera las imágenes de `apps/web/public/ayuda/<clave>/NN-<paso>.png`
// que citan las fichas. Va etiquetado `@capturas` y vive en el proyecto Playwright `capturas`
// (`playwright.config.ts`), que el proyecto `chromium` ignora: no entra en el smoke ni en ninguna
// corrida por defecto. Se ejecuta a mano, por ficha:
//
//   npm run capturas:ayuda -w apps/web -- --grep flito_logistica_ruta
//
// Reglas (AC1–AC3):
//   - Todo `/api/**` se responde con fixtures de `e2e/helpers/datos-demo.ts` vía `page.route`; al final
//     de cada ficha se comprueba que ninguna petición a `/api` quedó sin fixture ni salió a la red.
//   - Nombres estables `NN-<paso>.png`: se borran los `NN-*.png` previos de la carpeta y se reescriben
//     los mismos. Otros archivos de la carpeta (diagramas SVG hechos a mano) no se tocan.
//   - 1280 px de ancho, tema claro, sin animaciones ni cursor; ≤ 200 KB por imagen (se comprueba).
//
// Para añadir una ficha: un `test('<clave> @capturas', …)` con sus fixtures en el helper y sus
// pasos con `capturar(page, '<clave>', 'NN-<paso>')`.

import { mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { ADMIN_USER, CLIENTE_CON_CANAL, FUNCIONES_POR_ROL, loginAs, MENSAJERO_USER } from '../helpers/auth';
import { abrirConfiguracion, abrirEtapa, abrirTodosLosViajes, abrirTramites, tiraEtapas } from '../helpers/consolaLogistica';
import { elegirTipoInicial } from '../helpers/soat-tipo';
import { FUNCIONES_BOLSAS, detalleDe, resumenDe } from '../helpers/bolsas';
import {
  BOLSAS_DEMO,
  BOLSAS_RIESGO_DEMO,
  CLIENTES_DEMO,
  COMPROBANTE_DETALLE_DEMO,
  COMPROBANTE_IMAGEN_DEMO,
  COMPROBANTES_DEMO,
  CONCILIACION_BOLETAS_DEMO,
  CONCILIACION_DETALLE_DEMO,
  interceptarApiDemo,
  type ManejadorDemo,
  LOGISTICA_ACTAS_DEMO,
  LOGISTICA_DETALLE_DEMO,
  LOGISTICA_EN_CAMINO_DEMO, LOGISTICA_EN_FLIT_DEMO,
  LOGISTICA_DIRECCIONES_COMPANIAS_DEMO, LOGISTICA_DIRECCIONES_DEMO, LOGISTICA_MENSAJEROS_ENTREGA_DEMO,
  LOGISTICA_FACETAS_DEMO, LOGISTICA_MENSAJEROS_DEMO,
  LOGISTICA_TRAMITES_DEMO,
  LOGISTICA_MOTIVOS_DEMO,
  LOGISTICA_VIAJES_DEMO,
  LOGISTICA_VIAJES_OPCIONES_DEMO,
  MURO_CUENTA_DEMO,
  RECOGIDA_HOY_DEMO,
  RECOGIDA_MENSAJEROS_DEMO,
  MI_RUTA_DEMO,
  NOMBRE_ADMIN_DEMO,
  NOMBRE_USUARIO_DEMO,
  NOMBRES_DEMO,
  RECEPTOR_DEMO,
  SIIGO_BANDEJA_DEMO,
  SIIGO_COMPUERTA_DEMO,
  SIIGO_FRENO_DEMO,
  SIIGO_LINEA_TIEMPO_DEMO,
  SIIGO_MAPEO_DEMO,
  SIIGO_PRODUCTOS_DEMO,
  SIIGO_RESUMEN_DEMO,
  SIIGO_TERCEROS_DEMO,
  SIIGO_VALIDACION_DEMO,
  REPORTE_CONSOLIDADO_DEMO,
  REPORTE_COSTOS_DEMO,
  REPORTE_FACETAS_DEMO,
  REPORTE_FACTURACION_DEMO,
  SERVICIOS_ADICIONALES_DEMO,
  SIIGO_VALIDACION_DETALLE_DEMO,
  TARIFAS_DEMO,
  elegibilidadDemo,
  GASTOS_DIARIOS_DEMO,
  EMPRESAS_DEMO,
  ASEGURADORAS_DEMO,
  TRANSPORTADORAS_DEMO,
  BITACORA_DEMO,
  CLIENTES_FICHA_DEMO,
  COMPANIAS_DEMO,
  COMPARENDO_DETALLE_DEMO,
  COMPARENDOS_CAUSALES_DEMO,
  COMPARENDOS_MUNICIPIOS_DEMO,
  COMPARENDOS_NITS_DEMO,
  COMPARENDOS_REGISTROS_DEMO,
  COMPARENDOS_RUNS_DEMO,
  COMPARENDOS_TOKEN_DEMO,
  DATOS_DEMO,
  DERECHOS_DEMO,
  DERECHOS_DRIVE_DEMO,
  DERECHOS_DRIVE_REGISTRO_DEMO,
  DERECHOS_FACETAS_DEMO,
  DERECHOS_RESULTADO_DEMO,
  IMPUESTO_DETALLE_DEMO,
  IMPUESTOS_COLA_DEMO,
  IMPUESTOS_FACETAS_DEMO,
  PDF_DEMO,
  PROVEEDORES_SOAT_DEMO,
  REVISION_CAMPOS_SOAT,
  REVISION_CANDIDATOS_SOAT,
  REVISIONES_DEMO,
  SOAT_COLA_DEMO,
  SOAT_FACETAS_DEMO,
  SOAT_COMPANIAS_CANAL_DEMO,
  SOAT_DOCUMENTOS_ADICIONALES_DEMO,
  SOAT_POR_VALIDAR_DEMO,
  SYNC_DEMO,
  TABLERO_DEMO,
  TRAMITES_DEMO,
  TRAMITES_FACETAS_DEMO,
  VISTAS_COLUMNAS_TRAMITES_DEMO,
  DETALLE_TRAMITE_DEMO,
  SOPORTES_TRAMITE_DEMO,
  HISTORIAL_TRAMITE_DEMO,
  DRIVE_CARPETA_DEMO,
  DRIVE_PROCESO_DEMO,
  DRIVE_RAIZ_DEMO,
  LOG_PII_DEMO,
  LOG_PII_STATS_DEMO,
  PRIVACY_PREVIEW_DEMO,
  ROLES_DEMO,
  SIIGO_CREDENCIALES_DEMO,
  SIIGO_PRUEBA_DEMO,
  USUARIOS_DEMO,
  USUARIOS_HISTORIAL_DEMO,
  USUARIOS_RESUMEN_DEMO,
  USUARIOS_TITULARES_DEMO,
  ORGANISMO_PLANTILLA_DEMO,
  ORGANISMO_VIGENCIAS_DEMO,
  ORGANISMOS_CONFIG_DEMO,
  ORGANISMOS_MODALIDAD_DEMO,
  PANEL_RNDC_DEMO,
  PANEL_SOAT_STATS_DEMO,
  PANEL_VENCIMIENTOS_DEMO,
  EXPEDIENTE_BOLSA_DEMO,
  ESTADO_LOTE_BOLSAS_DEMO,
  TORRE_DETALLE_DEMO,
  TORRE_METRICA_DEMO,
  TORRE_OPCIONES_DEMO,
  TORRE_OPERATIVA_DEMO,
  TORRE_INVENTARIO_DEMO,
  TORRE_PRODUCTOS_DEMO,
  TORRE_BOLSAS_DEMO,
  TORRE_EJECUTIVO_DEMO,
} from '../helpers/datos-demo';
import { accion, arbolRol, codigosDe, elemento, item, opcional, type NodoDef } from '../helpers/arbolPermisos';

const DIR_PUBLICO = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../public/ayuda');
const MAX_BYTES = 200 * 1024;
const NOMBRE_CAPTURA = /^\d{2}-[a-z0-9-]+\.png$/;

// Rutas que fija `loginAs` (sesión sintética). Se registran después del interceptor y le ganan.
const RUTAS_DE_SESION = /^GET \/api\/(auth\/me|auth\/perfil|permisos\/mios)$/;

/**
 * `interceptarApiDemo` compara contra el pathname, sin query: un `?servicio=` en la regex nunca casa y la pantalla
 * recibiría `[]`. El servicio se lee en el manejador; Logística no tiene proveedores en estas capturas.
 */
const SELECTOR_PROVEEDORES_DEMO: [RegExp, ManejadorDemo] = [
  /\/api\/flito\/parametrizacion\/proveedores\/selector$/,
  (route) => ({ body: new URL(route.request().url()).searchParams.get('servicio') === 'soat' ? PROVEEDORES_SOAT_DEMO
    : [{ id: '11111111-aaaa-4aaa-8aaa-111111111111', nombre: 'Logística Demo' }] }),
];

function prepararCarpeta(clave: string): string {
  const dir = resolve(DIR_PUBLICO, clave);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (NOMBRE_CAPTURA.test(f)) unlinkSync(resolve(dir, f));
  return dir;
}

async function capturar(page: Page, dir: string, nombre: string, recorte?: Locator) {
  expect(`${nombre}.png`).toMatch(NOMBRE_CAPTURA);
  await page.evaluate(() => document.fonts.ready);
  const path = resolve(dir, `${nombre}.png`);
  // `recorte` (HU #13771): solo la ventana y un margen. El fondo desenfocado de un modal sobre una tabla
  // ancha no comprime y pasa de 200 KB; lo que el paso ilustra es la ventana.
  const caja = recorte ? await recorte.boundingBox() : null;
  const clip = caja ? { x: Math.max(0, caja.x - 24), y: Math.max(0, caja.y - 24), width: caja.width + 48, height: caja.height + 48 } : undefined;
  await page.screenshot({ path, animations: 'disabled', caret: 'hide', scale: 'css', clip });
  expect(statSync(path).size, `${nombre}.png supera 200 KB`).toBeLessThanOrEqual(MAX_BYTES);
}

/** Quita el foco que deja un modal al cerrarse: el anillo de foco no es parte del paso que se ilustra. */
async function sinFoco(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(2, 400); // ni hover: margen izquierdo, fuera de todo control
}

/**
 * Oculta (solo en esta captura, no en la app) la barra de navegación flotante inferior cuando tapa
 * la última fila o columna de lo que se ilustra. Devuelve la función que la vuelve a mostrar.
 */
async function sinBarraFlotante(page: Page): Promise<() => Promise<void>> {
  const barra = page.locator('nav[aria-label="Navegación principal"]'); // por CSS: oculta, sale del árbol accesible
  await barra.evaluate((el) => { el.style.visibility = 'hidden'; });
  return () => barra.evaluate((el) => { el.style.visibility = ''; });
}

/** PNG 1×1 transparente: archivo sintético para ilustrar una carga sin subir nada real. */
const PNG_DEMO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

async function entrarComoDemo(page: Page, user: Parameters<typeof loginAs>[1]) {
  await page.addInitScript(() => localStorage.setItem('aura-theme', 'light'));
  await loginAs(page, user);
}

/** Sesión del área Facturación (HU #13770): Administrador con nombre demo, que ve todas las acciones. */
const ADMIN_DEMO = { ...ADMIN_USER, username: 'admin_demo', name: NOMBRE_ADMIN_DEMO };

/**
 * Entra como el Administrador demo con el reloj fijo (21-oct-2026, 10:00 hora de Colombia): periodos,
 * «últimos 30 días» y fechas por defecto salen iguales en cada corrida.
 */
async function entrarComoAdminDemo(page: Page, user: Parameters<typeof loginAs>[1] = ADMIN_DEMO) {
  // Desplaza `Date` (no lo congela: los temporizadores siguen corriendo con normalidad).
  await page.addInitScript({ content: `(() => {
    const Real = Date;
    const delta = ${Date.parse('2026-10-21T15:00:00.000Z')} - Real.now();
    class Demo extends Real {
      constructor(...a) { if (a.length === 0) super(Real.now() + delta); else super(...a); }
      static now() { return Real.now() + delta; }
    }
    window.Date = Demo;
  })();` });
  await entrarComoDemo(page, user);
}

type RegistroApi = Awaited<ReturnType<typeof interceptarApiDemo>>;

/** AC1/AC2 de la HU #13769: todo /api lo respondió un fixture y la carpeta tiene exactamente estas capturas. */
function comprobarCierre(api: RegistroApi, dir: string, archivos: string[]) {
  expect(api.noMockeados, 'endpoints /api sin fixture demo').toEqual([]);
  const fueraDeFixture = api.vistas.filter((v) => !api.atendidas.includes(v) && !RUTAS_DE_SESION.test(v));
  expect(fueraDeFixture, 'peticiones /api que no respondió ningún fixture').toEqual([]);
  expect(readdirSync(dir).filter((f) => NOMBRE_CAPTURA.test(f)).sort()).toEqual(archivos);
}

/** Árbol de permisos demo de Roles y permisos y del formulario de Usuarios (HU #13774). Sin datos personales. */
const ARBOL_DEMO: NodoDef[] = [
  elemento('general', 'General', [item('dashboard', 'Tablero', [accion('accion.tablero.ver', 'Ver el tablero')])]),
  elemento('gestion', 'Gestión', [
    item('flito_tramites', 'Gestión Trámites', [accion('accion.tramites.ver', 'Ver la bandeja'), accion('accion.tramites.generar_lote_entrega', 'Generar lotes para FLIT 2')]),
    item('flito_soat', 'SOAT', [
      accion('accion.soat.ver_listado', 'Ver el listado', [], 'Consultar la cola de SOAT.'),
      accion('accion.soat.exportar', 'Exportar a Excel', [opcional('soat.descarga.reintentar', 'Reintentar la descarga')]),
    ]),
  ]),
  elemento('finanzas', 'Finanzas', [item('flito_bolsas', 'Bolsas', [accion('accion.bolsas.ver', 'Ver bolsas')])]),
  elemento('administracion', 'Administración', [
    item('users', 'Usuarios', [accion('accion.usuarios.ver', 'Ver usuarios'), accion('accion.usuarios.editar', 'Editar usuario')]),
    item('roles_permisos', 'Roles y permisos', [accion('accion.roles_permisos.ver', 'Ver roles'), accion('accion.roles_permisos.asignar', 'Asignar permisos')]),
  ]),
  elemento('ayuda', 'Ayuda', [], { derivado: true }),
];
const MARCAS_GESTOR = [
  'menu.general', 'pagina.dashboard', 'accion.tablero.ver',
  'menu.gestion', 'pagina.flito_tramites', 'accion.tramites.ver', 'pagina.flito_soat', 'accion.soat.ver_listado',
];

test.describe('Ayuda FLITO — capturas con datos demo @capturas', () => {
  test('flito_logistica_ruta @capturas', async ({ page, context }) => {
    const dir = prepararCarpeta('flito_logistica_ruta');
    // La ruta en memoria (Épica #15021, bloque 2): lo que se marca cambia lo que devuelve la siguiente lectura.
    const ruta = structuredClone(MI_RUTA_DEMO);
    // Es su propia ruta: la tarjeta de la parada no repite el nombre del mensajero (S9).
    for (const p of ruta.paradas) p.mensajero = { id: MENSAJERO_USER.id, nombre: NOMBRE_USUARIO_DEMO };
    const [manizales, bogota] = ruta.paradas.map((p) => p.organismo.nombre);
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/logistica\/mi-ruta$/, () => ({ body: ruta })],
      [/\/api\/flito\/logistica\/recogida\/items\/[^/]+\/marcar$/, (route) => {
        const itemId = decodeURIComponent(new URL(route.request().url()).pathname.split('/').slice(-2)[0]);
        const { resultado } = route.request().postDataJSON() as { resultado: 'recogido' | 'no_estaba' };
        const item = ruta.paradas.flatMap((p) => p.documentos).find((d) => d.itemId === itemId)!;
        Object.assign(item, { estado: resultado, marcadoEn: '2026-10-21T15:35:00.000Z' });
        return { body: item };
      }],
      // Épica #15021 (bloque 5): la campana de la barra y la clave de los avisos del celular. Sin clave, la tarjeta
      // «Activar avisos» no se pinta y las capturas siguen mostrando solo el paso que ilustran.
      [/\/api\/flito\/avisos\/conteo$/, () => ({ body: { noVistos: 0 } })],
      [/\/api\/flito\/avisos\/push\/clave-publica$/, () => ({ body: { clave: null } })],
    ]);
    await entrarComoDemo(page, {
      ...MENSAJERO_USER, username: 'mensajero_demo', name: NOMBRE_USUARIO_DEMO,
      funciones: [...FUNCIONES_POR_ROL.mensajero, 'logistica.documento.escanear', 'logistica.recogida.confirmar'],
    });
    const parada = (organismo: string) => page.getByRole('button', { name: new RegExp(`^${organismo}`) });
    // La placa se lee con su espacio («ZZB 202»).
    const documento = (placa: string, tipo = 'licencia de tránsito') =>
      page.getByRole('group', { name: `${placa.slice(0, 3)} ${placa.slice(3)}, ${tipo}` });

    // Paso 1 — «Para recoger»: una tarjeta por parada, la que va en curso primero.
    await page.goto('/flito/ruta');
    await expect(page.getByRole('heading', { name: 'Para recoger · 2' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Entregas · 1' })).toBeVisible();
    const mostrarBarra = await sinBarraFlotante(page); // tapa los botones de la entrega
    await capturar(page, dir, '01-para-recoger');
    await mostrarBarra();

    // Paso 2 — La parada: una licencia ya recogida y dos documentos por marcar.
    await parada(manizales).click();
    await expect(page.getByRole('heading', { level: 2, name: manizales })).toBeFocused();
    await expect(page.getByText('Faltan 2 por marcar.')).toBeVisible();
    await page.getByRole('heading', { level: 2, name: manizales }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80));
    await sinFoco(page);
    await capturar(page, dir, '02-parada');

    // Paso 3 — Cerrar la parada: a dónde va cada compañía y la firma de quien entrega (sin cerrarla: pide ubicación).
    await documento(DATOS_DEMO.placas[1]).getByRole('button', { name: 'La recogí' }).click();
    await documento(DATOS_DEMO.placas[1], 'placa').getByRole('button', { name: 'No estaba' }).click();
    await expect(page.getByText('Todos marcados.')).toBeVisible();
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await expect(page.getByRole('heading', { name: 'Cerrar la parada' })).toBeVisible();
    await page.getByLabel('Nombre completo').fill(NOMBRES_DEMO[1]);
    await page.getByRole('img', { name: 'Firma de quien entrega, vacía' }).evaluate((el: HTMLCanvasElement) => {
      const r = el.getBoundingClientRect();
      const pe = (type: string, x: number, y: number) =>
        el.dispatchEvent(new PointerEvent(type, { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerId: 1 }));
      pe('pointerdown', 30, 60); pe('pointermove', 110, 25); pe('pointermove', 180, 80); pe('pointermove', 250, 35); pe('pointerup', 250, 35);
    });
    await expect(page.getByRole('img', { name: 'Firma de quien entrega, capturada' })).toBeVisible();
    await page.getByRole('heading', { name: 'Cerrar la parada' }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80));
    await sinFoco(page);
    await capturar(page, dir, '03-cerrar-parada');
    await page.getByRole('button', { name: 'Volver a la parada' }).first().click();
    await expect(page.getByRole('heading', { level: 2, name: manizales })).toBeVisible();
    await page.getByRole('button', { name: 'Mi ruta', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Para recoger · 2' })).toBeVisible();

    // Paso 4 — Entregar (HU #14116): el paso sustituye el listado; sin confirmar (pide ubicación).
    await page.getByRole('button', { name: 'Entregar', exact: true }).click();
    await expect(page.getByText('Licencias de este viaje')).toBeVisible();
    // Épica #15021 (B4-UI): arriba del paso, «Dónde entregar» con «Abrir en mapas» y «Llamar al …».
    await expect(page.getByRole('link', { name: /^Abrir en mapas/ })).toBeVisible();
    await expect(page.getByRole('link', { name: `Llamar al ${DATOS_DEMO.telefonos[2]}` })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await sinFoco(page);
    await capturar(page, dir, '06-donde-entregar');
    await page.getByLabel('Nombre de quien recibe').fill(RECEPTOR_DEMO.nombre);
    await page.getByLabel('Cédula de quien recibe').fill(RECEPTOR_DEMO.documento);
    await page.getByRole('img', { name: 'Firma de quien recibe, vacía' }).evaluate((el: HTMLCanvasElement) => {
      const r = el.getBoundingClientRect();
      const pe = (type: string, x: number, y: number) =>
        el.dispatchEvent(new PointerEvent(type, { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerId: 1 }));
      pe('pointerdown', 20, 40); pe('pointermove', 70, 15); pe('pointermove', 120, 55); pe('pointermove', 170, 20); pe('pointerup', 170, 20);
    });
    await expect(page.getByRole('button', { name: 'Confirmar entrega' })).toBeEnabled();
    await page.getByLabel('Nombre de quien recibe').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await sinFoco(page);
    await capturar(page, dir, '04-entregar');
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('heading', { name: 'Para recoger · 2' })).toBeVisible();

    // Paso 6 — Sin señal: lo que marca queda en el celular, con el aviso de cambios por enviar.
    await context.setOffline(true);
    await parada(bogota).click();
    await documento(DATOS_DEMO.placas[2]).getByRole('button', { name: 'La recogí' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Sin señal · 1 cambio por enviar.' })).toBeVisible();
    await expect(page.getByText('Sin enviar: se envía al recuperar la señal.')).toBeVisible();
    // El aviso arriba y, sobre el pie fijo, la licencia marcada con su «Sin enviar».
    await page.getByRole('status').filter({ hasText: 'Sin señal' })
      .evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 76));
    await sinFoco(page);
    await capturar(page, dir, '05-sin-senal');
    await context.setOffline(false);
    await expect(page.getByRole('status').filter({ hasText: /Sin señal|por enviar/ })).toBeHidden();

    comprobarCierre(api, dir, [
      '01-para-recoger.png',
      '02-parada.png',
      '03-cerrar-parada.png',
      '04-entregar.png',
      '05-sin-senal.png',
      '06-donde-entregar.png',
    ]);
  });

  // ── Área Mensajero y Logística (HU #13773) ────────────────────────────────
  test('flito_logistica @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_logistica');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/logistica\/buscar$/, () => ({ body: LOGISTICA_TRAMITES_DEMO })],
      [/\/api\/flito\/logistica\/actas\/[^/]+\/mensajeros$/, () => ({ body: LOGISTICA_MENSAJEROS_DEMO })],
      [/\/api\/flito\/logistica\/facetas$/, () => ({ body: LOGISTICA_FACETAS_DEMO })],
      [/\/api\/flito\/logistica\/actas$/, () => ({ body: LOGISTICA_ACTAS_DEMO })],
      [/\/api\/flito\/logistica\/tramites\/tram-log-demo-2\/viajes$/, () => ({ body: LOGISTICA_VIAJES_DEMO })],
      [/\/api\/flito\/logistica\/tramites\/[^/]+\/linea-tiempo$/, () => ({ body: {
        documentoId: 'doc-log-demo-2',
        tramiteId: 'tram-log-demo-2',
        hitos: [
          { id: 'h-log-demo-2', tipo: null, fecha: '2026-10-21T15:10:00.000Z', actorNombre: null, destino: null, motivo: null, estadoNuevo: 'clasificado' },
          { id: 'h-log-demo-1', tipo: 'recogida', fecha: '2026-10-21T14:00:00.000Z', actorNombre: null, destino: null, motivo: null, estadoNuevo: 'recogido' },
        ],
      } })],
      [/\/api\/flito\/logistica\/tram-log-demo-2$/, () => ({ body: LOGISTICA_DETALLE_DEMO })],
      [/\/api\/flito\/logistica\/traslados\/buscar$/, () => ({ body: {
        viajes: [
          { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', companiaId: 1, companiaNombre: 'Concesionario Demo Norte', destino: 'cliente', estado: 'en_ruta', cantidadLt: 2, registradoEn: '2026-10-28T14:40:00.000Z' },
          { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', companiaId: 2, companiaNombre: 'Concesionario Demo Sur', destino: 'flit', estado: 'registrado', cantidadLt: 1, registradoEn: '2026-10-27T13:15:00.000Z' },
        ],
        companias: [
          { companiaId: 1, nombre: 'Concesionario Demo Norte' },
          { companiaId: 2, nombre: 'Concesionario Demo Sur' },
        ],
        truncado: false,
      } })],
      [/\/api\/flito\/logistica\/motivos-llegada$/, () => ({ body: LOGISTICA_MOTIVOS_DEMO })],
      // Épica #15055 (B3): los motivos y los proveedores de «Registrar viaje adicional».
      [/\/api\/flito\/logistica\/viajes\/opciones$/, () => ({ body: LOGISTICA_VIAJES_OPCIONES_DEMO })],
      // Épica #15021: la pestaña «Hoy» (la recogida del día) y los mensajeros por proveedor de su modal.
      [/\/api\/flito\/logistica\/recogida\/hoy$/, () => ({ body: RECOGIDA_HOY_DEMO })],
      // Épica #15055 (B2): la etapa «Cuenta».
      [/\/api\/flito\/logistica\/recogida\/muro\/buscar$/, () => ({ body: MURO_CUENTA_DEMO })],
      // Bloque 2: sin novedades de la ruta, la sección no se pinta.
      [/\/api\/flito\/logistica\/recogida\/novedades$/, () => ({ body: [] })],
      [/\/api\/flito\/logistica\/recogida\/proveedores\/[^/]+\/mensajeros$/, (route) => {
        const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').slice(-2)[0]);
        return { body: RECOGIDA_MENSAJEROS_DEMO[id] };
      }],
      // Épica #15021 (bloque 5): la campana de la barra (con la recogida, el administrador la ve).
      [/\/api\/flito\/avisos\/conteo$/, () => ({ body: { noVistos: 0 } })],
      // Épica #15021 (B3U-b): «En camino» y «En FLIT».
      [/\/api\/flito\/logistica\/flit\/en-camino$/, () => ({ body: LOGISTICA_EN_CAMINO_DEMO })],
      [/\/api\/flito\/logistica\/flit\/en-flit$/, () => ({ body: LOGISTICA_EN_FLIT_DEMO })],
      // Épica #15021 (B4-UI): el mensajero y la dirección de entrega de los modales, y «Configuración › Direcciones de entrega».
      [/\/api\/flito\/logistica\/flit\/companias\/\d+\/mensajeros$/, () => ({ body: LOGISTICA_MENSAJEROS_ENTREGA_DEMO })],
      [/\/api\/flito\/logistica\/direcciones\/companias$/, () => ({ body: LOGISTICA_DIRECCIONES_COMPANIAS_DEMO })],
      [/\/api\/flito\/logistica\/direcciones\/companias\/\d+$/, () => ({ body: LOGISTICA_DIRECCIONES_DEMO })],
    ]);
    await entrarComoAdminDemo(page, { ...ADMIN_DEMO, funciones: [
      ...FUNCIONES_POR_ROL.admin, 'logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.asignar',
      // Épica #15021 (B3U-b): recibir en FLIT y anular la programación (0368 y la de anular: admin).
      'logistica.flit.recibir', 'logistica.traslado.anular',
      // Épica #15021 (B4-UI): la libreta de direcciones de entrega (decisión 19: admin y proveedor de logística).
      'logistica.direcciones.ver', 'logistica.direcciones.gestionar',
    ] });

    await page.goto('/flito/logistica');

    // Paso 1 — Hoy (primera etapa): la recogida de ayer sin cerrar y la enviada hoy.
    await expect(page.getByRole('heading', { name: 'Recogidas del miércoles 21 de octubre' })).toBeVisible();
    await expect(page.getByText('Sin cerrar · alerta')).toBeVisible();
    // La barra flotante tapaba la segunda recogida; la tira de etapas arriba deja ver las dos.
    const mostrarBarraHoy = await sinBarraFlotante(page);
    await tiraEtapas(page).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await sinFoco(page);
    await capturar(page, dir, '09-hoy-recogidas');

    // Paso 2 — Pendientes: el aviso de lo bloqueado, cifras, filtros, grupos por compañía y la barra con dos documentos marcados.
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZB 202' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZC 303' }).check();
    await expect(page.getByTestId('barra-lote')).toContainText('2 seleccionados');
    await page.locator('#titulo-pendientes').evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -16); });
    await sinFoco(page);
    await capturar(page, dir, '10-hoy-pendientes');
    await mostrarBarraHoy();

    // Paso 3 — Mandar a recoger: el mensajero de toda la recogida y la OT de otro proveedor por resolver (sin mandar).
    await page.getByTestId('barra-lote').getByRole('button', { name: 'Mandar a recoger (2)' }).click();
    const envio = page.getByRole('dialog', { name: 'Mandar a recoger' });
    await expect(envio.getByTestId('conflicto-prov-log-demo-2')).toBeVisible();
    await expect(envio.getByTestId('pie-envio')).toContainText('Falta 1 OT por resolver');
    await sinFoco(page);
    await capturar(page, dir, '11-hoy-mandar-a-recoger', envio);
    // Paso 3 (Épica #15055, B1b) — «Documentos de cada trámite», debajo del mensajero: desplegada, con la tarjeta de
    // operación sumada a ZZB 202 desde el catálogo.
    await envio.getByTestId('documentos-tramite').click();
    const docsEnvio = envio.getByTestId('documentos-del-envio');
    await docsEnvio.getByTestId('tramite-FLIT-DEMO-402').getByRole('checkbox', { name: 'Sumar Tarjeta de operación' }).check();
    await expect(envio.getByRole('button', { name: 'Mandar a recoger (3)' })).toBeVisible();
    await docsEnvio.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await sinFoco(page);
    await capturar(page, dir, '17-hoy-documentos-de-cada-tramite', envio);
    await envio.getByRole('button', { name: 'Cancelar' }).click();
    await expect(envio).toBeHidden();
    await page.getByTestId('barra-lote').getByRole('button', { name: 'Limpiar selección' }).click();

    // Paso 7 — En camino (Épica #15021): el grupo del mensajero con «Recibí todo» y, debajo, lo que llega por correo.
    await abrirEtapa(page, 'en-camino');
    await expect(page.getByRole('button', { name: 'Recibí todo lo de Andrés Demo (2)' })).toBeVisible();
    await expect(page.getByText('Llegan por correo')).toBeVisible();
    // B5U: arriba de la etapa va «Recogido, sin viaje» (su captura es la 04); esta empieza en «Con mensajero».
    await page.getByRole('heading', { name: /^Con mensajero/ }).evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -100); });
    const mostrarBarraCamino = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '12-en-camino');
    await mostrarBarraCamino();

    // Paso 9 — En FLIT: dos compañías con sus días y la alerta, y dos documentos marcados en la barra.
    await abrirEtapa(page, 'en-flit');
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 101' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZB 202' }).check();
    await expect(page.getByRole('button', { name: 'Programar entrega (2)' })).toBeVisible();
    await page.getByRole('heading', { name: 'En FLIT', exact: true }).evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -100); });
    const mostrarBarraFlit = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '13-en-flit');
    await mostrarBarraFlit();

    // Ventanas más altas solo para estas capturas: la ventana entera, con su botón, sin recortar.
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: viewport?.width ?? 1280, height: 1180 });

    // Paso 10 — Programar entrega (B4-UI): el mensajero y la dirección guardada predeterminada con su resumen (sin programar).
    await page.getByRole('button', { name: 'Programar entrega (2)' }).click();
    const programar = page.getByRole('dialog', { name: 'Programar entrega' });
    await programar.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: NOMBRES_DEMO[3] });
    await expect(programar.getByRole('radio', { name: 'Una guardada', exact: true })).toBeChecked();
    await expect(programar.getByText('Recepción del piso 5, preguntar por Contabilidad')).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '15-programar-entrega', programar);
    await programar.getByRole('button', { name: 'Cancelar' }).click();
    await expect(programar).toBeHidden();

    // Paso 11 — Salida externa por paquetería: transportadora, guía, costo y la dirección guardada (sin registrar).
    await page.getByRole('button', { name: 'Salida externa (2)' }).click();
    const salida = page.getByRole('dialog', { name: 'Salida externa' });
    await salida.getByRole('textbox', { name: /^Transportadora/ }).fill(TRANSPORTADORAS_DEMO[1]);
    await salida.getByRole('textbox', { name: /^Número de guía/ }).fill('DEMO-0001');
    await salida.getByRole('textbox', { name: /^Costo del envío/ }).fill('18000');
    await expect(salida.getByRole('radio', { name: 'Una guardada', exact: true })).toBeChecked();
    await sinFoco(page);
    await capturar(page, dir, '14-salida-externa', salida);
    await salida.getByRole('button', { name: 'Cancelar' }).click();
    await expect(salida).toBeHidden();
    if (viewport) await page.setViewportSize(viewport);

    // Épica #15021 (bloque 5): la tabla de trámites vive en «Historial › Todos los trámites aprobados».
    await abrirTramites(page);
    await expect(page.getByText('FLIT-DEMO-302')).toBeVisible();

    // Paso 7 — Todos los trámites aprobados: buscador, empresa, los estados y la tabla.
    const mostrarBarra = await sinBarraFlotante(page);
    await page.getByTestId('todos-los-tramites').evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -16); });
    await sinFoco(page);
    await capturar(page, dir, '01-tramites');
    await mostrarBarra();

    // Paso 7 — Detalle de la licencia Registrada: datos, Viajes adicionales y Línea de tiempo.
    await page.getByRole('row', { name: /FLIT-DEMO-302/ }).getByRole('button', { name: 'Detalle' }).click();
    const detalle = page.getByRole('dialog', { name: /^Licencia · / });
    await expect(detalle.getByText('Viaje 2 · Segunda entrega')).toBeVisible();
    await expect(detalle.getByRole('heading', { name: 'Línea de tiempo' })).toBeVisible();
    await expect(detalle.getByText('Clasificado', { exact: true })).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '02-detalle', detalle);

    // Paso 8 — Registrar viaje adicional: el motivo, el proveedor de la compañía y su tarifa (sin confirmar).
    await detalle.getByRole('button', { name: 'Registrar viaje adicional' }).click();
    const registrar = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Registrar viaje adicional' }) });
    await registrar.getByLabel(/^Motivo/).selectOption({ label: 'Segunda entrega' });
    await expect(registrar.getByText('Es el de la compañía. Puede elegir otro.')).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '03-registrar-viaje', registrar);
    await registrar.getByRole('button', { name: 'Cancelar' }).click();
    await page.keyboard.press('Escape');
    await expect(detalle).toBeHidden();

    // Paso 13 — En camino › Recogido, sin viaje: precio de Cliente y de FLIT (HU #14123).
    await abrirEtapa(page, 'en-camino');
    await expect(page.getByText(/Cliente \$12\.000 por LT/)).toBeVisible();
    await expect(page.getByText(/FLIT \$8\.000 por LT/)).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-viajes-a-cliente');

    // Paso 15 — Entregas en curso: la entrega programada desde FLIT por despachar y las que van en ruta, con sus acciones.
    await abrirEtapa(page, 'entregas');
    await expect(page.getByRole('button', { name: /^Despachar acta de/ })).toBeVisible();
    await expect(page.getByText('Desde FLIT · entrega programada').first()).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '05-actas');

    // Paso 16 — Despachar el viaje (Épica #15021): con la sesión, sin firma, y el mensajero programado elegido (sin confirmar).
    await page.getByRole('button', { name: /^Despachar acta de/ }).click();
    const despachar = page.getByRole('dialog', { name: 'Despachar el viaje' });
    await expect(despachar.getByRole('button', { name: 'Despachar a Mensajero Demo' })).toBeEnabled();
    await sinFoco(page);
    await capturar(page, dir, '06-despachar', despachar);
    await page.keyboard.press('Escape');
    await expect(despachar).toBeHidden();

    // Paso 14 — Entregas › Todos los viajes (HU #14125): tabla de seguimiento, sin acciones de destino.
    await abrirTodosLosViajes(page);
    const viajes = page.getByRole('region', { name: 'Viajes', exact: true });
    await expect(viajes.getByRole('columnheader', { name: 'Compañía' })).toBeVisible();
    await expect(viajes.getByRole('cell', { name: 'Concesionario Demo Norte' })).toBeVisible();
    const mostrarBarraViajes = await sinBarraFlotante(page);
    await page.getByTestId('todos-los-viajes').evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -16); });
    await sinFoco(page);
    await capturar(page, dir, '08-entregas');
    await mostrarBarraViajes();

    // Paso 20 — Configuración › Motivos de viaje (HU #14120; Épica #15055, B3): catálogo en orden y dónde se usa cada uno.
    await abrirConfiguracion(page, 'motivos');
    await expect(page.getByText('Sin dirección de entrega al recoger')).toBeVisible();
    const mostrarBarraMotivos = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '07-motivos-de-llegada');
    await mostrarBarraMotivos();

    // Paso 26 — Configuración › Direcciones de entrega (Épica #15021, B4-UI; B5U la llevó al menú): la compañía elegida y
    // su tabla, la predeterminada arriba.
    await abrirConfiguracion(page, 'direcciones');
    await page.getByRole('combobox', { name: 'Compañía' }).selectOption({ label: EMPRESAS_DEMO[0] });
    await expect(page.getByRole('region', { name: `Direcciones de entrega de ${EMPRESAS_DEMO[0]}` }).getByRole('table')).toBeVisible();
    await page.getByRole('heading', { name: 'Direcciones de entrega', exact: true }).evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -100); });
    const mostrarBarraDirecciones = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '16-direcciones-de-entrega');
    await mostrarBarraDirecciones();

    // Paso 28 — Cuenta (Épica #15055, B2): el campo de placa, los filtros con su cantidad y la tabla (sin agregar nada).
    await abrirEtapa(page, 'cuenta');
    await expect(page.getByText('Ya entra · agregada')).toBeVisible();
    const altoCuenta = page.viewportSize();
    await page.setViewportSize({ width: altoCuenta?.width ?? 1280, height: 1000 });
    const mostrarBarraCuenta = await sinBarraFlotante(page);
    await page.getByRole('heading', { name: 'Muro de la cuenta' }).evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -100); });
    await sinFoco(page);
    await capturar(page, dir, '18-cuenta');
    await mostrarBarraCuenta();
    if (altoCuenta) await page.setViewportSize(altoCuenta);

    comprobarCierre(api, dir, [
      '01-tramites.png', '02-detalle.png', '03-registrar-viaje.png', '04-viajes-a-cliente.png',
      '05-actas.png', '06-despachar.png', '07-motivos-de-llegada.png', '08-entregas.png',
      '09-hoy-recogidas.png', '10-hoy-pendientes.png', '11-hoy-mandar-a-recoger.png',
      '12-en-camino.png', '13-en-flit.png', '14-salida-externa.png', '15-programar-entrega.png',
      '16-direcciones-de-entrega.png', '17-hoy-documentos-de-cada-tramite.png', '18-cuenta.png',
    ]);
  });

  // ── Área Super Admin (HU #13774) ──────────────────────────────────────────
  test('privacy_log_pii @capturas', async ({ page }) => {
    const dir = prepararCarpeta('privacy_log_pii');
    const api = await interceptarApiDemo(page, [
      [/\/api\/privacy\/pii-access-log\/stats$/, () => ({ body: LOG_PII_STATS_DEMO })],
      [/\/api\/privacy\/pii-access-log$/, (route) => {
        const accionFiltro = new URL(route.request().url()).searchParams.get('accion');
        const rows = accionFiltro ? LOG_PII_DEMO.rows.filter((r) => r.accion === accionFiltro) : LOG_PII_DEMO.rows;
        return { body: { rows, total: rows.length } };
      }],
    ]);
    await entrarComoAdminDemo(page);
    await page.goto('/privacy/log-pii');
    await expect(page.getByText('Top usuarios (últimos 30 días)')).toBeVisible();
    await expect(page.getByText(LOG_PII_DEMO.rows[0].ipOrigen).first()).toBeVisible();

    // Paso 1 — Resumen de los últimos 30 días: quién y qué recurso concentran los accesos.
    await sinFoco(page);
    await capturar(page, dir, '01-resumen');

    // Paso 2 — Filtro por acción (lectura) y la tabla con fecha, usuario, recurso, campos e IP de documentación.
    await page.locator('select').selectOption('read');
    await expect(page.getByText(/^Total: 2 · página 1 de 1$/)).toBeVisible();
    await page.locator('select').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '02-filtros');
    await mostrarBarra();

    comprobarCierre(api, dir, ['01-resumen.png', '02-filtros.png']);
  });

  test('privacy @capturas', async ({ page }) => {
    const dir = prepararCarpeta('privacy');
    // AC4 (HU #13774): solo la previsualización tiene fixture. La anonimización no se pulsa ni se mockea: si la
    // captura la disparara, `comprobarCierre` la vería como petición sin fixture.
    const api = await interceptarApiDemo(page, [
      [/\/api\/privacy\/preview$/, () => ({ body: PRIVACY_PREVIEW_DEMO })],
    ]);
    await entrarComoAdminDemo(page);
    await page.goto('/privacy');
    await expect(page.getByText('Política de anonimización')).toBeVisible();

    // Paso 1 — Política y documento demo escrito (sin previsualizar todavía).
    await page.locator('form input').first().fill(PRIVACY_PREVIEW_DEMO.docNumber);
    await sinFoco(page);
    await capturar(page, dir, '01-documento');

    // Paso 2 — Previsualizar: registros que tocaría, por tipo. Estado previo: nadie pulsa «Anonimizar este documento».
    await page.getByRole('button', { name: 'Previsualizar' }).click();
    await expect(page.getByText(/7 registros afectados/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Anonimizar este documento' })).toBeVisible();
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '02-registros-afectados');
    await mostrarBarra();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    comprobarCierre(api, dir, ['01-documento.png', '02-registros-afectados.png']);
  });

  test('drive @capturas', async ({ page }) => {
    const dir = prepararCarpeta('drive');
    const api = await interceptarApiDemo(page, [
      [/\/api\/drive\/procesar-cuentas$/, () => ({ body: DRIVE_PROCESO_DEMO })],
      [/\/api\/drive$/, (route) => ({
        body: new URL(route.request().url()).searchParams.get('folder') ? DRIVE_CARPETA_DEMO : DRIVE_RAIZ_DEMO,
      })],
    ]);
    await entrarComoAdminDemo(page);
    await page.goto('/drive');
    await expect(page.getByText(DRIVE_RAIZ_DEMO.folders[0].name)).toBeVisible();

    // Paso 1 — Carpeta raíz: carpetas y archivos.
    await sinFoco(page);
    await capturar(page, dir, '01-carpeta-raiz');

    // Paso 2 — Dentro de una carpeta: Atrás, la ruta y los PDF con Descargar y Procesar.
    await page.getByRole('button', { name: DRIVE_RAIZ_DEMO.folders[0].name }).click();
    await expect(page.getByText(DRIVE_CARPETA_DEMO.files[0].name)).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '02-carpeta');

    // Paso 5 — Resultado del procesamiento de un PDF de cuentas de cobro demo.
    await page.getByRole('button', { name: 'Procesar', exact: true }).first().click();
    const resultado = page.getByRole('heading', { name: 'Resultado del procesamiento' });
    await expect(resultado).toBeVisible();
    await resultado.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '03-resultado');
    await mostrarBarra();

    comprobarCierre(api, dir, ['01-carpeta-raiz.png', '02-carpeta.png', '03-resultado.png']);
  });

  test('users @capturas', async ({ page }) => {
    const dir = prepararCarpeta('users');
    const api = await interceptarApiDemo(page, [
      [/\/api\/users\/resumen$/, () => ({ body: USUARIOS_RESUMEN_DEMO })],
      [/\/api\/users\/auditoria\/titulares$/, () => ({ body: USUARIOS_TITULARES_DEMO })],
      [/\/api\/users\/auditoria$/, () => ({ body: USUARIOS_HISTORIAL_DEMO })],
      [/\/api\/users$/, () => ({ body: USUARIOS_DEMO })],
      [/\/api\/permisos\/roles$/, () => ({ body: { roles: ROLES_DEMO } })],
      [/\/api\/permisos\/funciones$/, () => ({ body: { grupos: [] } })],
      [/\/api\/permisos\/roles\/[^/]+\/arbol$/, (route) => {
        const codigo = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-2) ?? '');
        const rol = ROLES_DEMO.find((r) => r.codigo === codigo);
        return { body: { rol: { codigo, nombre: rol?.nombre ?? codigo, tipoEnlace: 'ninguno' }, arbol: arbolRol(ARBOL_DEMO, new Set(MARCAS_GESTOR)) } };
      }],
      [/\/api\/flito\/parametrizacion\/companias$/, () => ({ body: COMPANIAS_DEMO })],
      [/\/api\/flito\/parametrizacion\/proveedores\/asignables-usuario$/, () => ({ body: [] })],
      [/\/api\/flito\/parametrizacion\/organismos$/, () => ({ body: [] })],
    ]);
    await entrarComoAdminDemo(page);
    await page.goto('/users');
    await expect(page.getByRole('cell', { name: USUARIOS_DEMO[1].name, exact: true })).toBeVisible();

    // Paso 1 — Lista: filtros, conteo por rol, Descargar Excel y las acciones de cada fila.
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '01-usuarios');
    await mostrarBarra();

    // Paso 2 — Nuevo usuario: el formulario vacío (no se crea nadie).
    await page.getByRole('button', { name: 'Nuevo usuario' }).click();
    const nuevo = page.getByRole('dialog');
    await expect(nuevo).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '02-nuevo-usuario', nuevo);
    await page.keyboard.press('Escape');
    await expect(nuevo).toBeHidden();

    // Paso 4 — MFA (Épica #14706): el cuadro de una persona con el MFA activo (no se cambia nada).
    // Alternativa A (UX `usuarios-acciones-fila.md`): el MFA se abre desde el ⋮ de la fila, ítem «Gestionar MFA».
    await page.getByRole('button', { name: `Acciones de ${USUARIOS_DEMO[1].name}` }).click();
    await page.getByRole('menuitem', { name: 'Gestionar MFA' }).click();
    const cuadroMfa = page.getByRole('dialog');
    await expect(cuadroMfa.getByRole('button', { name: 'Resetear…' })).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '03-dos-pasos', cuadroMfa);
    await page.keyboard.press('Escape');
    await expect(cuadroMfa).toBeHidden();

    // Paso 7 — Historial: quién cambió qué y cuándo.
    await page.getByRole('tab', { name: 'Historial' }).click();
    await expect(page.getByText(USUARIOS_TITULARES_DEMO[0].username).locator('visible=true').first()).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-historial');

    comprobarCierre(api, dir, ['01-usuarios.png', '02-nuevo-usuario.png', '03-dos-pasos.png', '04-historial.png']);
  });

  test('roles_permisos @capturas', async ({ page }) => {
    const dir = prepararCarpeta('roles_permisos');
    const api = await interceptarApiDemo(page, [
      [/\/api\/permisos\/roles$/, () => ({ body: { roles: ROLES_DEMO } })],
      [/\/api\/permisos\/funciones$/, () => ({ body: { grupos: [] } })],
      [/\/api\/permisos\/roles\/[^/]+\/arbol$/, (route) => {
        const codigo = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-2) ?? '');
        const rol = ROLES_DEMO.find((r) => r.codigo === codigo);
        const marcas = codigo === 'admin' ? codigosDe(ARBOL_DEMO) : MARCAS_GESTOR;
        return { body: { rol: { codigo, nombre: rol?.nombre ?? codigo, tipoEnlace: 'ninguno' }, arbol: arbolRol(ARBOL_DEMO, new Set(marcas)) } };
      }],
      [/\/api\/permisos\/roles\/[^/]+\/funciones$/, (route) => {
        const codigo = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-2) ?? '');
        return { body: { codigo, tipoEnlace: 'ninguno', funciones: codigo === 'admin' ? codigosDe(ARBOL_DEMO) : MARCAS_GESTOR } };
      }],
    ]);
    await entrarComoAdminDemo(page);
    await page.goto('/roles-permisos');
    await expect(page.getByRole('heading', { name: 'Roles y permisos', level: 1 })).toBeVisible();

    // Paso 1 — Elegir el rol en la lista: a la derecha, sus permisos.
    await page.getByRole('button', { name: /^Gestor demo/ }).click();
    await expect(page.getByRole('heading', { name: 'Gestor demo', level: 2 })).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '01-roles');

    // Paso 2 — Desplegar el elemento y el ítem: casillas de acción, una parcial.
    await page.getByRole('button', { name: 'Contenido de Gestión', exact: true }).click();
    await page.getByRole('button', { name: 'Contenido de SOAT', exact: true }).click();
    await expect(page.locator('input[type="checkbox"][data-codigo="accion.soat.ver_listado"]')).toBeChecked();
    await sinFoco(page);
    await capturar(page, dir, '02-arbol');

    // Paso 4 — Una marca cambiada: la barra «Sin guardar» con Descartar y Guardar cambios (no se guarda).
    await page.locator('input[type="checkbox"][data-codigo="accion.soat.exportar"]').click();
    await expect(page.getByText(/^Sin guardar/)).toBeVisible();
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '03-sin-guardar');
    await mostrarBarra();
    await page.getByRole('button', { name: 'Descartar' }).click();
    const confirmar = page.getByRole('dialog');
    if (await confirmar.isVisible().catch(() => false)) await confirmar.getByRole('button', { name: /Descartar/ }).last().click();

    // Paso 6 — Nuevo rol: el formulario con las cuatro opciones de Enlace (no se crea).
    await page.getByRole('button', { name: 'Nuevo rol' }).click();
    const nuevo = page.getByRole('dialog', { name: 'Nuevo rol' });
    await expect(nuevo).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-nuevo-rol', nuevo);
    await page.keyboard.press('Escape');

    comprobarCierre(api, dir, ['01-roles.png', '02-arbol.png', '03-sin-guardar.png', '04-nuevo-rol.png']);
  });

  test('siigo_credenciales @capturas', async ({ page }) => {
    const dir = prepararCarpeta('siigo_credenciales');
    const api = await interceptarApiDemo(page, [
      [/\/api\/siigo\/credenciales\/probar-conexion$/, () => ({ body: SIIGO_PRUEBA_DEMO })],
      [/\/api\/siigo\/credenciales$/, () => ({ body: SIIGO_CREDENCIALES_DEMO })],
    ]);
    await entrarComoAdminDemo(page);
    await page.goto('/siigo/credenciales');
    await expect(page.getByText(SIIGO_CREDENCIALES_DEMO.data[0].username).first()).toBeVisible();

    // Paso 1 — Una tarjeta por ambiente: pruebas Activa y producción Sin configurar.
    await sinFoco(page);
    await capturar(page, dir, '01-ambientes');

    // Paso 2 — Registrar credencial de producción: el formulario vacío (no se guarda nada).
    await page.getByRole('button', { name: /Registrar nueva credencial/ }).last().click();
    const registrar = page.getByRole('dialog');
    await expect(registrar).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '02-registrar', registrar);
    await page.keyboard.press('Escape');
    await expect(registrar).toBeHidden();

    // Paso 3 — Probar conexión en pruebas: el resultado en la tarjeta.
    await page.getByRole('button', { name: /Probar conexión/ }).first().click();
    await expect(page.getByText(SIIGO_PRUEBA_DEMO.mensaje)).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '03-probar-conexion');

    // Paso 5 — Historial del ambiente de pruebas, abierto.
    const historial = page.getByRole('button', { name: /^Pruebas: Historial de este ambiente/ });
    await historial.scrollIntoViewIfNeeded();
    await historial.click();
    await expect(historial).toHaveAttribute('aria-expanded', 'true');
    await historial.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '04-historial');
    await mostrarBarra();

    comprobarCierre(api, dir, ['01-ambientes.png', '02-registrar.png', '03-probar-conexion.png', '04-historial.png']);
  });

  // ── Área Facturación (HU #13770) ──────────────────────────────────────────

  test('siigo_parametrizacion @capturas', async ({ page }) => {
    const dir = prepararCarpeta('siigo_parametrizacion');
    const api = await interceptarApiDemo(page, [
      [/\/api\/siigo\/mapeo-conceptos$/, () => ({ body: SIIGO_MAPEO_DEMO })],
      [/\/api\/siigo\/compuerta$/, () => ({ body: SIIGO_COMPUERTA_DEMO })],
      [/\/api\/siigo\/productos$/, () => ({ body: SIIGO_PRODUCTOS_DEMO })],
      [/\/api\/siigo\/clientes\/validacion$/, () => ({ body: SIIGO_VALIDACION_DEMO })],
      [/\/api\/siigo\/clientes\/validacion\/detalle$/, (route) => {
        const soloPendientes = !route.request().url().includes('incluirFacturables=true');
        const data = SIIGO_VALIDACION_DETALLE_DEMO.data.filter((c) => !soloPendientes || !c.facturable);
        return { body: { total: data.length, data } };
      }],
      [/\/api\/siigo\/terceros\/resumen$/, () => ({ body: SIIGO_TERCEROS_DEMO.resumen })],
      [/\/api\/siigo\/clientes-ciudades\/estado$/, () => ({ body: SIIGO_TERCEROS_DEMO.ciudadesEstado })],
      [/\/api\/siigo\/clientes-ciudades\/(propuestas|obsoletas)$/, () => ({ body: { total: 0, data: [] } })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/siigo/parametrizacion');
    await expect(page.getByRole('heading', { name: 'Conceptos facturables' })).toBeVisible();
    await expect(page.getByText('Sin mapear')).toBeVisible();

    // Paso 1 — Ambiente y compuerta.
    await expect(page.getByText('La emisión en producción está bloqueada')).toBeVisible();
    await capturar(page, dir, '01-compuerta');

    // Paso 2 — Mapeo de conceptos: estados de fila y botones del Administrador.
    await page.getByRole('heading', { name: 'Conceptos facturables' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -80)); // bajo la cabecera fija
    await capturar(page, dir, '02-mapeo-de-conceptos');

    await page.getByRole('button', { name: 'Editar Logística' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await capturar(page, dir, '03-editar-concepto');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.scrollTo(0, 0));

    // Paso 3 — Terceros: resumen y acceso a los pendientes.
    await page.getByRole('tab', { name: 'Terceros' }).click();
    await expect(page.getByText(/Ver los 1 que no pueden todavía/)).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-terceros');

    // Paso 4 — Sincronizar terceros con Siigo: se marcan clientes listos y aparece el botón.
    await page.getByRole('checkbox', { name: new RegExp(CLIENTES_DEMO[0].name) }).check();
    await expect(page.getByRole('button', { name: 'Sincronizar 1 en pruebas' })).toBeVisible();
    await page.getByRole('heading', { name: 'Sincronizar terceros con Siigo' })
      .evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await capturar(page, dir, '05-sincronizar-terceros');

    comprobarCierre(api, dir, ['01-compuerta.png', '02-mapeo-de-conceptos.png', '03-editar-concepto.png', '04-terceros.png', '05-sincronizar-terceros.png']);
  });

  test('siigo_operacion @capturas', async ({ page }) => {
    const dir = prepararCarpeta('siigo_operacion');
    const api = await interceptarApiDemo(page, [
      [/\/api\/siigo\/bandeja\/buscar$/, () => ({ body: SIIGO_BANDEJA_DEMO })],
      [/\/api\/siigo\/bandeja\/resumen$/, () => ({ body: SIIGO_RESUMEN_DEMO })],
      [/\/api\/siigo\/freno$/, () => ({ body: SIIGO_FRENO_DEMO })],
      [/\/api\/siigo\/linea-tiempo\/[^/]+$/, () => ({ body: SIIGO_LINEA_TIEMPO_DEMO })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/siigo/operacion');
    await expect(page.getByRole('button', { name: /Ver el caso FLIT-DEMO-1/ })).toBeVisible();

    // Paso 2 — Filtros y tabla Casos detenidos.
    await capturar(page, dir, '01-bandeja');

    // Paso 3 — Ver un caso: qué pasó y qué hacer.
    await page.getByRole('button', { name: /Ver el caso FLIT-DEMO-1/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await capturar(page, dir, '02-ver-caso');
    await page.keyboard.press('Escape');

    // Paso 4 — Varios casos: marcar y reintentar en lote.
    await page.getByRole('checkbox').nth(1).check();
    await page.getByRole('checkbox').nth(2).check();
    await capturar(page, dir, '03-reintentar-varios');

    comprobarCierre(api, dir, ['01-bandeja.png', '02-ver-caso.png', '03-reintentar-varios.png']);
  });

  test('flito_comprobantes @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_comprobantes');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/comprobantes$/, () => ({ body: COMPROBANTES_DEMO })],
      [/\/api\/flito\/comprobantes\/[^/]+\/archivo$/, () => ({ body: COMPROBANTE_IMAGEN_DEMO, contentType: 'image/svg+xml' })],
      [/\/api\/flito\/comprobantes\/comp-demo-1$/, () => ({ body: COMPROBANTE_DETALLE_DEMO })],
      // Épica #15147: la cola consulta la conexión propia de Outlook para el aviso de pausa (aquí, activa: sin aviso).
      [/\/api\/flito\/outlook\/conexion$/, () => ({ body: { conexion: { id: 'cx-demo-1', estado: 'activa', mailbox: 'ana.demo@ejemplo.test', intervaloMinutos: 15, historicoDesde: null, ultimaLecturaEn: null, ultimoErrorCodigo: null, conectadoEn: '2026-10-21T13:00:00.000Z', actualizadoEn: '2026-10-21T13:00:00.000Z' } } })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/comprobantes');
    await expect(page.getByRole('button', { name: 'Ver comprobante-demo-1.pdf' })).toBeVisible();

    // Paso 1 — Cargar comprobantes.
    await page.getByRole('button', { name: 'Cargar comprobantes' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles([
      { name: 'recibo-derecho-demo.png', mimeType: 'image/png', buffer: PNG_DEMO },
      { name: 'factura-soat-demo.png', mimeType: 'image/png', buffer: PNG_DEMO },
    ]);
    await capturar(page, dir, '01-cargar');
    await page.keyboard.press('Escape');
    await sinFoco(page);

    // Paso 4 — La cola agrupada por carga, con sus filtros. Bug #15217: se baja hasta ver las cuatro filas (lista para
    // aplicar, placa parecida, sin lectura y en espera), con la barra flotante fuera del encuadre.
    const mostrarBarraCola = await sinBarraFlotante(page);
    await page.evaluate(() => window.scrollBy(0, 480));
    await capturar(page, dir, '02-cola');
    await page.evaluate(() => window.scrollTo(0, 0));
    await mostrarBarraCola();

    // Paso 5 y «Asociar y aplicar» — el documento a la izquierda, lo leído a la derecha.
    await page.getByRole('button', { name: 'Ver comprobante-demo-1.pdf' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('img', { name: 'comprobante-demo-1.pdf' })).toBeVisible();
    await capturar(page, dir, '03-asociar');

    comprobarCierre(api, dir, ['01-cargar.png', '02-cola.png', '03-asociar.png']);
  });

  test('flito_conciliacion @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_conciliacion');
    const api = await interceptarApiDemo(page, [
      [/\/api\/clients$/, () => ({ body: CLIENTES_DEMO })],
      [/\/api\/flito\/conciliacion\/boletas$/, () => ({ body: CONCILIACION_BOLETAS_DEMO })],
      [/\/api\/flito\/conciliacion\/boletas\/[^/]+$/, (route) => {
        const id = new URL(route.request().url()).pathname.split('/').pop() as string;
        return { body: CONCILIACION_DETALLE_DEMO[id] };
      }],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/conciliacion');
    await expect(page.getByRole('button', { name: /Abrir la boleta BOL-DEMO-1/ }).or(page.getByRole('link', { name: /Abrir la boleta BOL-DEMO-1/ }))).toBeVisible();

    // Paso 1 — Cargar boleta del portal.
    await page.getByRole('button', { name: '+ Cargar boleta' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await capturar(page, dir, '01-cargar-boleta');
    await page.keyboard.press('Escape');
    await sinFoco(page);

    // Paso 2 — Bandeja con KPI y filtros.
    const mostrarBarra = await sinBarraFlotante(page); // tapaba la última boleta
    await capturar(page, dir, '02-bandeja');
    await mostrarBarra();

    // Paso 3 — Detalle de una boleta con una línea sin cuadrar.
    await page.goto('/flito/conciliacion/bol-demo-1');
    await expect(page.getByRole('button', { name: 'Volver a cruzar' })).toBeVisible();
    await capturar(page, dir, '03-detalle-sin-cuadrar');

    // Paso 4 — Todas las líneas cuadran: Conciliar boleta y su confirmación.
    await page.goto('/flito/conciliacion/bol-demo-2');
    await page.getByRole('button', { name: 'Conciliar boleta' }).click();
    await expect(page.getByRole('button', { name: 'Sí, conciliar' })).toBeVisible();
    await capturar(page, dir, '04-conciliar');

    // Paso 5 — Boleta conciliada: adjuntar el comprobante del pago PSE.
    await page.goto('/flito/conciliacion/bol-demo-3');
    await expect(page.getByText('Comprobante del pago PSE').first()).toBeVisible();
    await page.getByText('Comprobante del pago PSE').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await capturar(page, dir, '05-comprobante-pse');

    comprobarCierre(api, dir, ['01-cargar-boleta.png', '02-bandeja.png', '03-detalle-sin-cuadrar.png', '04-conciliar.png', '05-comprobante-pse.png']);
  });

  test('flito_bolsas @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_bolsas');
    // HU #13901: listado por `POST /buscar`, detalle por `GET /bolsa/:id` y autogestión por `/estado`.
    const resumenes = BOLSAS_RIESGO_DEMO.map((b) => resumenDe(b));
    // HU #13908: las bolsas de tránsito llegan por el mismo `/buscar` (alcance 'transito'), en tabla.
    const transitos = BOLSAS_DEMO.transito.map((t) => ({
      id: t.id, alcance: 'transito', nombre: t.nombre, companiaId: null, companiaNombre: null, activa: true,
      conceptos: [...new Set(t.cobertura.map((c) => c.concepto))],
      cobertura: t.cobertura.map(({ organismoCodigo, concepto }) => ({ organismoCodigo, concepto })),
      saldo: t.saldo, ultimaEntradaValor: t.ultimaCargaValor, ultimaEntradaEn: t.ultimaCargaEn, nivel: 'normal',
      porcentaje: t.porcentaje,
      transito: { nivel: t.nivel, deuda: t.deuda, totalCargado: t.totalCargado, totalConsumido: t.totalConsumido },
    }));
    const api = await interceptarApiDemo(page, [
      [/\/api\/clients$/, () => ({ body: CLIENTES_DEMO })],
      [/\/api\/flito\/bolsas\/consolidado$/, () => ({ body: BOLSAS_DEMO.consolidado })],
      [/\/api\/flito\/bolsas\/buscar$/, () => ({ body: [...resumenes, ...transitos] })],
      [/\/api\/flito\/bolsas\/alertas$/, () => ({ body: BOLSAS_DEMO.alertas })],
      [/\/api\/flito\/bolsas\/bolsa\/bolsa-demo-1$/, () => ({ body: detalleDe(BOLSAS_RIESGO_DEMO[0], { conceptosAutogestionados: ['soat'] }) })],
      [/\/api\/flito\/bolsas\/compania\/\d+\/estado$/, () => ({ body: { existe: false, activa: false, conceptosAutogestionados: ['soat'] } })],
      [/\/api\/flito\/bolsas\/901\/extracto$/, () => ({ body: BOLSAS_DEMO.extracto })],
      [/\/api\/flito\/bolsas\/901\/movimientos$/, () => ({ body: BOLSAS_DEMO.movimientos })],
      [/\/api\/flito\/bolsas\/901\/cierres$/, () => ({ body: [] })],
      // HU #13892: la sección «Documentos» del detalle lee el expediente al montarse (E1).
      [/\/api\/flito\/bolsas-documentos\/companias\/901$/, () => ({ body: EXPEDIENTE_BOLSA_DEMO })],
      // HU #13893: el chip «Expediente» del listado pide el estado de todas las compañías en un lote (E6).
      [/\/api\/flito\/bolsas-documentos\/estado-lote$/, () => ({ body: ESTADO_LOTE_BOLSAS_DEMO })],
    ]);
    // Ningún rol trae por seed las funciones del expediente: se suman para que la ficha muestre la sección.
    await entrarComoAdminDemo(page, { ...ADMIN_DEMO, funciones: [
      ...(FUNCIONES_POR_ROL.admin ?? []), ...FUNCIONES_BOLSAS, 'bolsas.documentos.ver', 'bolsas.documentos.cargar',
      // HU #13908: el admin real lista y ve las de tránsito (seed 0179); sin ellas no sale el filtro Alcance.
      'bolsas.transito.listar', 'bolsas.transito.ver',
    ] });

    await page.goto('/flito/bolsas');
    await expect(page.getByText(EMPRESAS_DEMO[0]).first()).toBeVisible();

    // Paso 1 — Crear bolsa, KPI y barra de búsqueda.
    await capturar(page, dir, '01-cabecera-y-kpi');

    // Paso 2 — Compañías: alertas de saldo y tabla con estado, saldo, nivel, Expediente y Ver detalle.
    await expect(page.getByText('Docs completos')).toBeVisible();
    await page.getByText('Alertas de saldo').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -140));
    await capturar(page, dir, '02-companias');

    // Paso 3 — Formulario único: alcance, compañía, conceptos y aviso de autogestión.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: 'Crear bolsa', exact: true }).first().click();
    const form = page.getByRole('dialog', { name: 'Crear bolsa', exact: true });
    // Una compañía SIN bolsa (las demo con bolsa son 901 y 902): el alta limpia, con su autogestión.
    const sinBolsa = CLIENTES_DEMO.find((c: { id: number }) => !BOLSAS_RIESGO_DEMO.some((b) => b.companiaId === c.id));
    await form.getByLabel('Compañía *').selectOption(String(sinBolsa?.id ?? ''));
    await expect(form.getByText('Autogestionado')).toBeVisible();
    await capturar(page, dir, '03-crear-bolsa');
    await form.getByRole('button', { name: 'Cancelar' }).click();

    // Paso 4 — Detalle: estado, conceptos, recargar, mover, corregir o cerrar el periodo.
    await page.getByRole('button', { name: `Ver el detalle de la bolsa de ${EMPRESAS_DEMO[0]} (compañía)` }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Ver el libro completo (todos los periodos)')).toBeVisible();
    await capturar(page, dir, '04-detalle-compania');

    // Paso 7 — Documentos: los 5 documentos de la compañía con su estado y sus acciones (HU #13892).
    const documentos = page.getByTestId('expediente-documental');
    await expect(documentos.getByText('Vigencia vencida')).toBeVisible();
    await documentos.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await sinFoco(page);
    await capturar(page, dir, '05-documentos', documentos);

    comprobarCierre(api, dir, [
      '01-cabecera-y-kpi.png', '02-companias.png', '03-crear-bolsa.png', '04-detalle-compania.png', '05-documentos.png',
    ]);
  });

  test('flito_tarifas @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_tarifas');
    const api = await interceptarApiDemo(page, [
      [/\/api\/clients$/, () => ({ body: CLIENTES_DEMO })],
      [/\/api\/flito\/parametrizacion\/tarifas$/, () => ({ body: TARIFAS_DEMO.abiertas })],
      [/\/api\/flito\/parametrizacion\/tarifas\/companias\/901$/, () => ({ body: TARIFAS_DEMO.vista901 })],
      [/\/api\/flito\/parametrizacion\/tarifas\/companias\/901\/historial$/, () => ({ body: TARIFAS_DEMO.historial })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/tarifas/901');
    await expect(page.getByRole('button', { name: /Fijar valor · Entrega a FLIT de / })).toBeVisible();

    // Paso 1 — Elegir la compañía: la lista marca las que tienen valores sin configurar.
    await capturar(page, dir, '01-elegir-compania');

    // Paso 2 — Fijar valor en el panel «Entrega a FLIT», Sin configurar.
    await page.getByRole('button', { name: /Fijar valor · Entrega a FLIT de / }).click();
    await page.getByRole('textbox').last().fill('45000');
    await capturar(page, dir, '02-fijar-valor');
    await page.getByRole('button', { name: /Cancelar · / }).click();
    await sinFoco(page);

    // Paso 5 — Historial del cliente: cada vigencia con valor, desde, hasta y quién la fijó.
    await page.getByRole('button', { name: 'Historial del cliente' }).click();
    await expect(page.getByText('Vigente', { exact: true }).first()).toBeVisible();
    await page.getByText('Historial de vigencias').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -80)); // bajo la cabecera fija
    await sinFoco(page);
    await capturar(page, dir, '03-historial');

    comprobarCierre(api, dir, ['01-elegir-compania.png', '02-fijar-valor.png', '03-historial.png']);
  });

  test('flito_servicios_adicionales @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_servicios_adicionales');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/parametrizacion\/servicios-adicionales$/, (route) => {
        const { activos, bajas } = SERVICIOS_ADICIONALES_DEMO;
        const lista = route.request().url().includes('incluirBajas=1') ? [...activos, ...bajas] : activos;
        return { body: [...lista].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) }; // el servidor ordena por nombre
      }],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/servicios-adicionales');
    await expect(page.getByText('Paz y salvo de impuestos')).toBeVisible();

    // Paso 5 — El catálogo, con un tipo inicial todavía Por tarifar.
    await capturar(page, dir, '01-catalogo');

    // Paso 1 — Editar un tipo.
    await page.getByRole('button', { name: /^Editar .*Derecho de petición/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await capturar(page, dir, '02-editar');
    await page.keyboard.press('Escape');

    // Paso 2 — Nuevo tipo.
    await page.getByRole('button', { name: 'Nuevo tipo' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await capturar(page, dir, '03-nuevo-tipo');
    await page.keyboard.press('Escape');
    await sinFoco(page);

    // Paso 4 — Mostrar dados de baja.
    await page.getByText('Mostrar dados de baja').click();
    await expect(page.getByText('Copia de licencia')).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-dados-de-baja');

    comprobarCierre(api, dir, ['01-catalogo.png', '02-editar.png', '03-nuevo-tipo.png', '04-dados-de-baja.png']);
  });

  test('finanzas_reporte_costos @capturas', async ({ page }) => {
    const dir = prepararCarpeta('finanzas_reporte_costos');
    const api = await interceptarApiDemo(page, [
      [/\/api\/finanzas\/reporte-costos$/, () => ({ body: REPORTE_COSTOS_DEMO })],
      [/\/api\/finanzas\/reporte-costos\/facturacion-electronica$/, () => ({ body: REPORTE_FACTURACION_DEMO })],
      [/\/api\/finanzas\/reporte-costos\/facetas$/, () => ({ body: REPORTE_FACETAS_DEMO })],
      [/\/api\/finanzas\/reporte-costos\/consolidado$/, () => ({ body: REPORTE_CONSOLIDADO_DEMO })],
      [/\/api\/siigo\/facturacion\/tramites$/, () => ({ body: { items: [] } })],
      [/\/api\/siigo\/elegibilidad\/tramites$/, (route) => ({
        body: elegibilidadDemo((new URL(route.request().url()).searchParams.get('ids') ?? '').split(',').filter(Boolean)),
      })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/finanzas/reporte-costos');
    await expect(page.getByText('FLIT-DEMO-1').first()).toBeVisible();

    // Paso 1 — Etapas, Periodo, búsqueda, «Más filtros» y los chips de lo puesto.
    await sinFoco(page);
    await capturar(page, dir, '01-filtros-y-periodo');

    // Paso 2 — «Más filtros» abierto, con «Costo de proveedor sin configurar».
    const masFiltros = page.locator('summary').filter({ hasText: 'Más filtros' });
    await masFiltros.click();
    await expect(page.getByRole('checkbox', { name: 'Costo de proveedor sin configurar' })).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '02-mas-filtros');
    await page.keyboard.press('Escape');
    if (await masFiltros.evaluate((el) => (el.parentElement as HTMLDetailsElement).open)) await masFiltros.click();

    // Paso 3 — La tabla por defecto: Esencial y Cobro al cliente.
    const region = page.getByRole('region', { name: 'Reporte de costos, detalle' });
    // Recorte a la tarjeta de la tabla (con su barra y la paginación): a 1280 px, encima van los
    // filtros, los contadores y el envío, y la página no da para dejarla bajo la barra superior.
    const tarjetaTabla = page.locator('div.card').filter({ has: page.locator('summary').filter({ hasText: 'Columnas' }) }).last();
    await tarjetaTabla.scrollIntoViewIfNeeded();
    const mostrarBarra = await sinBarraFlotante(page); // tapaba la última fila y el pie
    await sinFoco(page);
    await capturar(page, dir, '03-tabla', tarjetaTabla);

    // Paso 4 — El panel «Columnas», con sus grupos y «Restablecer columnas».
    const columnas = page.locator('summary').filter({ hasText: 'Columnas' });
    await columnas.click();
    await expect(page.getByRole('button', { name: 'Restablecer columnas' })).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-columnas', columnas.locator('xpath=following-sibling::div[1]'));
    await columnas.click();

    // Paso 5 — El grupo «Costo de proveedor», con su pie de totales del filtro.
    // Justo hasta «Costo SOAT»: las columnas fijas (casilla, Trámite, Placa) tapan lo que queda a su izquierda.
    await region.evaluate((el) => {
      const ths = [...el.querySelectorAll('thead tr:nth-child(2) th')] as HTMLElement[];
      const placa = ths.find((t) => t.textContent?.trim() === 'Placa');
      const costo = ths.find((t) => t.textContent?.trim() === 'Costo SOAT');
      if (placa && costo) el.scrollLeft = costo.offsetLeft - (placa.offsetLeft + placa.offsetWidth);
    });
    await sinFoco(page);
    await capturar(page, dir, '05-costo-de-proveedor', region);

    // Paso 6 — Acciones de la fila: la acción principal y el menú ⋮.
    await page.getByRole('button', { name: 'Más acciones de FLIT-DEMO-3', exact: true }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.mouse.move(2, 400);
    await capturar(page, dir, '06-acciones-de-fila', tarjetaTabla);
    await page.keyboard.press('Escape');
    await mostrarBarra();

    // Paso 7 — Consolidado por cliente y periodo, con el grupo de costo de proveedor aparte.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: 'Consolidado' }).click();
    await expect(page.locator('table').getByText(EMPRESAS_DEMO[2])).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '07-consolidado');

    comprobarCierre(api, dir, [
      '01-filtros-y-periodo.png', '02-mas-filtros.png', '03-tabla.png', '04-columnas.png',
      '05-costo-de-proveedor.png', '06-acciones-de-fila.png', '07-consolidado.png',
    ]);
  });

  test('finanzas_gastos_diarios @capturas', async ({ page }) => {
    const dir = prepararCarpeta('finanzas_gastos_diarios');
    const api = await interceptarApiDemo(page, [
      [/\/api\/finanzas\/gastos-diarios$/, () => ({ body: GASTOS_DIARIOS_DEMO })],
      [/\/api\/finanzas\/reporte-costos\/facetas$/, () => ({ body: REPORTE_FACETAS_DEMO })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/finanzas/gastos-diarios');
    await expect(page.getByText('Total del periodo').first()).toBeVisible();

    // Pasos 1 a 3 — Filtros, las cinco tarjetas y el total del periodo.
    await capturar(page, dir, '01-tarjetas-y-total');

    // Paso 6 — Evolución diaria.
    await page.getByText('Evolución diaria').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -80));
    await capturar(page, dir, '02-evolucion-diaria');

    comprobarCierre(api, dir, ['01-tarjetas-y-total.png', '02-evolucion-diaria.png']);
  });

  // ── Área Corredor SOAT (HU #13771) ──────────────────────────────────────────────────────────────

  test('flito_tablero @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_tablero');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/tablero$/, () => ({ body: TABLERO_DEMO })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/tablero');
    await expect(page.getByText('Revisiones pendientes')).toBeVisible();

    // Pasos 1 y 2 — Los cuatro indicadores y las alertas operativas.
    await capturar(page, dir, '01-indicadores-y-alertas');

    // Paso 3 — SOAT e Impuestos por estado.
    await page.getByText('SOAT por estado').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await capturar(page, dir, '02-por-estado');

    comprobarCierre(api, dir, ['01-indicadores-y-alertas.png', '02-por-estado.png']);
  });

  // HU #13775 — Tablero de control: el Panel operativo de `/`. Lo ve quien NO tiene el Tablero FLITO
  // (`tablero.tablero.ver`), así que el Administrador demo entra sin esa función.
  test('dashboard @capturas', async ({ page }) => {
    const dir = prepararCarpeta('dashboard');
    const api = await interceptarApiDemo(page, [
      [/\/api\/soat\/stats$/, () => ({ body: PANEL_SOAT_STATS_DEMO })],
      [/\/api\/fleet\/documents\/expiring$/, () => ({ body: PANEL_VENCIMIENTOS_DEMO })],
      [/\/api\/rndc\/manifiestos$/, () => ({ body: PANEL_RNDC_DEMO })],
    ]);
    const sinTableroFlito = { ...ADMIN_DEMO, funciones: FUNCIONES_POR_ROL.admin.filter((f) => f !== 'tablero.tablero.ver') };
    await entrarComoAdminDemo(page, sinTableroFlito);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Estado operativo' })).toBeVisible();
    await expect(page.getByText('36 de 45')).toBeVisible();

    // Paso 1 — Estado operativo con sus cuatro indicadores y las tarjetas Flota y Salud SOAT.
    await page.waitForTimeout(1500); // los contadores animados terminan de subir
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    // Rediseño 2026: el banner con degradado no comprime; se recorta al contenido (sin la barra superior).
    await capturar(page, dir, '01-estado-operativo', page.locator('main'));

    // Paso 3 — Atención operativa y la fila de atajos.
    await page.getByRole('region', { name: 'Atención operativa' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await sinFoco(page);
    await capturar(page, dir, '02-atencion-y-atajos');
    await mostrarBarra();

    comprobarCierre(api, dir, ['01-estado-operativo.png', '02-atencion-y-atajos.png']);
  });

  // Épica #14590 — Torre de Control: la cifra que se explica, su lista de registros y «Ver registros» del Explorador.
  // El Administrador demo con las funciones de la Torre (ver tableros, abrir y exportar las listas).
  test('torre_explorador @capturas', async ({ page }) => {
    const dir = prepararCarpeta('torre_explorador');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/torre\/opciones$/, () => ({ body: TORRE_OPCIONES_DEMO })],
      [/\/api\/flito\/torre\/tableros\/operativa$/, () => ({ body: TORRE_OPERATIVA_DEMO })],
      [/\/api\/flito\/torre\/tableros\/operativa\/inventario$/, () => ({ body: TORRE_INVENTARIO_DEMO })],
      [/\/api\/flito\/torre\/tableros\/productos$/, () => ({ body: TORRE_PRODUCTOS_DEMO })],
      [/\/api\/flito\/torre\/tableros\/financiera\/bolsas$/, () => ({ body: TORRE_BOLSAS_DEMO })],
      [/\/api\/flito\/torre\/tableros\/ejecutivo$/, () => ({ body: TORRE_EJECUTIVO_DEMO })],
      [/\/api\/flito\/torre\/detalle\/consultar$/, (route) => {
        const c = route.request().postDataJSON() as { origen: unknown; segmentos?: unknown[] };
        return { body: { ...TORRE_DETALLE_DEMO, origen: c.origen, segmentos: c.segmentos ?? [] } };
      }],
      [/\/api\/flito\/torre\/metricas\/consultar$/, () => ({ body: TORRE_METRICA_DEMO })],
    ]);
    const conTorre = {
      ...ADMIN_DEMO,
      funciones: [
        ...FUNCIONES_POR_ROL.admin, 'torre.tablero_operativo.ver', 'torre.tablero_productos.ver', 'torre.tablero_financiero.ver', 'torre.tablero_ejecutivo.ver', 'torre.metricas.consultar', 'torre.metricas.exportar',
        'torre.placa.buscar', 'torre.detalle.ver', 'torre.detalle.exportar',
      ],
    };
    await entrarComoAdminDemo(page, conTorre);

    // Paso 2 — La cifra con su frase, «Foto de hoy» y «¿Cómo se calcula?» desplegado.
    await page.goto('/flito/torre/operativa');
    const kpi = page.getByRole('article', { name: 'Borradores abandonados' });
    await expect(kpi).toContainText(TORRE_OPERATIVA_DEMO.explicaciones.borradoresAbandonados.frase);
    await kpi.getByRole('button', { name: /¿Cómo se calcula\?/ }).click();
    await expect(kpi.locator('[data-torre="definicion"]')).toBeVisible();
    const rejilla = page.locator('[data-torre="tablero"] > div').first();
    await rejilla.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '01-cifra-explicada', rejilla);
    await mostrarBarra();

    // Paso 4 — La lista de registros de esa cifra.
    await kpi.getByRole('link', { name: /Ver los 4 borradores/ }).click();
    await expect(page.locator('[data-torre="detalle"]')).toHaveAttribute('data-estado', 'lleno');
    await expect(page.getByText(DATOS_DEMO.placas[0])).toBeVisible();
    const ocultar = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '02-lista-de-registros', page.locator('main'));
    await ocultar();

    // Paso 7 — El Explorador agrupado por compañía con «Ver los N registros».
    await page.goto('/flito/torre/explorador');
    const resultado = page.locator('[data-torre="resultado"][data-estado="lleno"]');
    await expect(resultado.getByRole('link', { name: /Ver los 64 registros/ })).toBeVisible();
    const tabla = resultado.locator('[data-kit="tabla"]').last();
    await tabla.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const sinBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '03-explorador-ver-registros', tabla);
    await sinBarra();

    // Paso 7 (Operativa) — Inventario por estado: la matriz con ▲ donde se pasa el umbral.
    await page.goto('/flito/torre/operativa?vista=inventario');
    const inventario = page.locator('[data-torre="inventario"][data-estado="lleno"]');
    await expect(inventario.locator('[data-umbral]').first()).toBeVisible();
    await inventario.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const sinBarraInv = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '04-inventario-por-estado', inventario);
    await sinBarraInv();

    // Paso 8 — Productos, pestaña SOAT: las cifras y la tabla por estado con «Ver los N» en cada fila.
    await page.goto('/flito/torre/productos');
    const productos = page.locator('[data-torre="tablero"][data-estado="lleno"]');
    await expect(productos.locator('[data-torre="tabla-principal"]')).toBeVisible();
    await productos.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const sinBarraProd = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '05-productos-soat', productos);
    await sinBarraProd();

    // Paso 10 — Financiera › Bolsas: la cobertura por bolsa con su semáforo y «Ver los N movimientos».
    await page.goto('/flito/torre/financiera?vista=bolsas');
    const bolsas = page.locator('[data-torre="tabla-principal"]');
    await expect(bolsas.getByRole('link', { name: /Ver los 38 movimientos/ })).toBeVisible();
    await bolsas.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const sinBarraBol = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '06-financiera-bolsas', bolsas);
    await sinBarraBol();

    // Pasos 1–2 (Resumen 360°) — «Para hoy»: los frentes por atender con su gravedad, su cifra y su «Ver los N».
    await page.goto('/flito/torre/resumen');
    const paraHoy = page.locator('[data-torre="bloque-para-hoy"]');
    await expect(paraHoy.locator('[data-torre="frente"]')).toHaveCount(TORRE_EJECUTIVO_DEMO.paraHoy.length);
    await paraHoy.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const sinBarraHoy = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '07-para-hoy', paraHoy);
    await sinBarraHoy();

    comprobarCierre(api, dir, ['01-cifra-explicada.png', '02-lista-de-registros.png', '03-explorador-ver-registros.png', '04-inventario-por-estado.png', '05-productos-soat.png', '06-financiera-bolsas.png', '07-para-hoy.png']);
  });

  // HU #13775 — Organismos de tránsito: tabla y las tres pestañas de Editar. No se guarda nada.
  test('transito_organismos @capturas', async ({ page }) => {
    const dir = prepararCarpeta('transito_organismos');
    const api = await interceptarApiDemo(page, [
      [/\/api\/transito\/organismos-config\/[^/]+\/checklist\/[^/]+$/, () => ({ body: ORGANISMO_PLANTILLA_DEMO })],
      [/\/api\/transito\/organismos-config$/, () => ({ body: ORGANISMOS_CONFIG_DEMO })],
      [/\/api\/flito\/parametrizacion\/organismos\/[^/]+\/vigencias$/, () => ({ body: ORGANISMO_VIGENCIAS_DEMO })],
      [/\/api\/flito\/parametrizacion\/organismos$/, () => ({ body: ORGANISMOS_MODALIDAD_DEMO })],
      // Épica #14713: la pestaña Autogestión consulta el arranque por lotes; sin trabajo no pinta aviso.
      [/\/api\/flito\/parametrizacion\/organismos\/[^/]+\/reconciliaciones$/, () => ({ body: [] })],
    ]);
    await entrarComoAdminDemo(page);
    await page.goto('/transito/organismos');
    await expect(page.getByText(ORGANISMOS_CONFIG_DEMO[0].codigo)).toBeVisible();

    // Paso 1 — La tabla con el buscador.
    await sinFoco(page);
    await capturar(page, dir, '01-organismos');

    // Paso 2 — Editar, pestaña General.
    await page.getByRole('button', { name: 'Editar' }).first().click();
    const editar = page.getByRole('dialog');
    await expect(editar).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '02-general', editar);

    // Paso 3 — Pestaña Autogestión con el historial de vigencias.
    await editar.getByRole('button', { name: 'Autogestión' }).click();
    const vigencia = editar.getByText(ORGANISMO_VIGENCIAS_DEMO[0].motivo, { exact: false });
    await expect(vigencia).toBeVisible();
    // La ventana se desplaza hasta el historial: es lo que el paso explica junto al cambio de modalidad.
    await vigencia.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await sinFoco(page);
    await capturar(page, dir, '03-autogestion', editar);

    // Paso 5 — Pestaña Plantilla documentos con un anexo propio del organismo.
    await editar.getByRole('button', { name: 'Plantilla documentos' }).click();
    await expect(editar.getByText(ORGANISMO_PLANTILLA_DEMO.override.add[0].label)).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-plantilla', editar);

    comprobarCierre(api, dir, ['01-organismos.png', '02-general.png', '03-autogestion.png', '04-plantilla.png']);
  });

  test('flito_bitacora @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_bitacora');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/bitacora$/, () => ({ body: BITACORA_DEMO })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/bitacora');
    await expect(page.getByText('Pago confirmado por factura')).toBeVisible();

    // Pasos 1 a 3 — Recurso, límite y la tabla de movimientos.
    await capturar(page, dir, '01-movimientos');

    comprobarCierre(api, dir, ['01-movimientos.png']);
  });

  test('flito_revisiones @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_revisiones');
    // BUG #14569: la primera póliza tiene DOS trámites con su placa (no se elige solo) y la segunda uno
    // solo (se elige automáticamente): así 01 y 02 muestran pasos distintos.
    const [rev1, rev2] = REVISIONES_DEMO;
    const candidatos = [
      ...REVISION_CANDIDATOS_SOAT,
      { ...REVISION_CANDIDATOS_SOAT[0], id: 'soat-demo-3', idFlit: 'FLIT-DEMO-3', vin: rev2.extraccion.vin.valor.replace(/.$/, '0'),
        etiqueta: `FLIT-DEMO-3 · ${rev1.placaSugerida}`, detalle: 'Chevrolet Onix' },
      { ...REVISION_CANDIDATOS_SOAT[1], id: 'soat-demo-4', idFlit: 'FLIT-DEMO-4', placa: rev2.placaSugerida, vin: rev2.extraccion.vin.valor,
        etiqueta: `FLIT-DEMO-4 · ${rev2.placaSugerida}`, detalle: 'Mazda 2' },
    ];
    // Punto 9: «Reintentar lectura» devuelve la segunda póliza con la confianza nueva.
    const releida = { ...rev2, extraccion: Object.fromEntries(Object.entries(rev2.extraccion as Record<string, { valor: string }>)
      .map(([k, c]) => [k, { valor: c.valor, confianza: 0.96, confiable: true }])) };
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/revisiones$/, (route) => ({
        body: new URL(route.request().url()).searchParams.get('modulo') === 'soat' ? REVISIONES_DEMO : [],
      })],
      [/\/api\/flito\/revisiones\/campos\/soat$/, () => ({ body: REVISION_CAMPOS_SOAT })],
      // BUG #14569: el buscador recibe placa/VIN en el body y devuelve las coincidencias exactas.
      [/\/api\/flito\/revisiones\/[^/]+\/candidatos\/buscar$/, (route) => {
        const b = (route.request().postDataJSON() ?? {}) as { placa?: string; vin?: string };
        const items = candidatos
          .map((c) => ({ ...c, coincide: { placa: !!b.placa && c.placa === b.placa, vin: !!b.vin && c.vin === b.vin } }))
          .filter((c) => c.coincide.placa || c.coincide.vin);
        return { body: { items, total: items.length, truncado: false, registroActual: null } };
      }],
      [/\/api\/flito\/revisiones\/[^/]+\/reintentar-lectura$/, () => ({
        body: { revision: releida, sinLectura: false, camposLeidos: Object.keys(releida.extraccion).length },
      })],
      [/\/api\/flito\/revisiones\/soporte\/[^/]+\/archivo$/, () => ({ body: PDF_DEMO, contentType: 'application/pdf' })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/revisiones');
    await expect(page.getByText(`poliza-${DATOS_DEMO.placas[0]}.pdf`).first()).toBeVisible();
    await expect(page.getByText('Número de póliza')).toBeVisible();
    // Dos trámites con la placa leída: el campo queda por elegir.
    await expect(page.getByLabel('Trámite contra el que se concilia *')).toHaveText('Selecciona el trámite…');
    await page.waitForTimeout(500);
    await expect(page.getByLabel('Trámite contra el que se concilia *')).toHaveText('Selecciona el trámite…');

    // Pasos 1 y 2 — Grupo, cola y documento.
    await sinFoco(page);
    await capturar(page, dir, '01-cola-y-documento');

    // Paso 3 — Elegir el trámite y revisar los campos (segunda póliza: un único trámite, elegido solo).
    await page.getByRole('button', { name: new RegExp(`poliza-${DATOS_DEMO.placas[1]}\\.pdf`) }).click();
    await expect(page.getByText(/Elegido automáticamente/)).toBeVisible();
    await expect(page.getByText('Leído del PDF')).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '02-revisar-campos');

    // Paso 4 — Reintentar lectura: vuelve a leer el documento sin resolver la revisión.
    await page.getByRole('button', { name: 'Reintentar lectura' }).click();
    await expect(page.getByText(/Lectura actualizada/)).toBeVisible();
    await page.getByText(/Lectura actualizada/).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await sinFoco(page);
    await capturar(page, dir, '04-reintentar-lectura');

    // Paso 5 — Confirmar y resolver deja constancia.
    await page.getByRole('button', { name: 'Confirmar y resolver' }).click();
    await page.getByText('Deja constancia de qué validaste').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await sinFoco(page);
    await capturar(page, dir, '03-constancia');

    comprobarCierre(api, dir, ['01-cola-y-documento.png', '02-revisar-campos.png', '03-constancia.png', '04-reintentar-lectura.png']);
  });

  test('clients @capturas', async ({ page }) => {
    const dir = prepararCarpeta('clients');
    const api = await interceptarApiDemo(page, [
      // HU #14162: `GET /clients` ya trae el proveedor de logística (id y nombre).
      [/\/api\/clients$/, () => ({
        body: (CLIENTES_FICHA_DEMO as any[]).map((c) => (c.logisticaAutogestionable
          ? { ...c, proveedorLogisticaId: null, proveedorLogisticaNombre: null }
          : { ...c, proveedorLogisticaId: '11111111-aaaa-4aaa-8aaa-111111111111', proveedorLogisticaNombre: 'Logística Demo' })),
      })],
      SELECTOR_PROVEEDORES_DEMO,
      // HU #14337: la pestaña Proveedores lee el listado de gestión (`ProveedorListaItemDto`).
      [/\/api\/flito\/parametrizacion\/proveedores$/, () => ({
        body: (PROVEEDORES_SOAT_DEMO as any[]).map((p, i) => ({
          id: p.id, nombre: p.nombre, nit: i === 0 ? null : `99900000${i}-1`,
          servicios: i === 1 ? ['soat', 'logistica'] : ['soat'], activo: p.activo,
          companiasPorServicio: i === 1 ? { soat: 2, logistica: 3 } : { soat: 1 },
          datosCompletos: i !== 0, umbralOcr: p.umbralOcr ?? null, slaHoras: p.slaHoras ?? null, version: 1,
        })),
      })],
      [/\/api\/siigo\/clientes\/validacion\/detalle$/, () => ({ body: SIIGO_VALIDACION_DETALLE_DEMO })],
      // Épica #14821: el cuadro «Editar» pide la concesión del cliente; una compañía independiente no pinta el bloque.
      [/\/api\/flito\/jerarquia\/companias\/\d+$/, () => ({
        body: { posicion: 'independiente', compania: { clienteId: 0, nombre: '', nit: null, tipoFlit2: null, etiqueta: '' }, etiqueta: '', padre: null, padrePendiente: null, hijos: [] },
      })],
      // Épica #14713: el cuadro «Editar» consulta el arranque por lotes de la compañía; sin trabajo no pinta aviso.
      [/\/api\/flito\/parametrizacion\/companias\/\d+\/reconciliaciones$/, () => ({ body: [] })],
    ]);
    // HU #14337: «Nuevo proveedor», «Editar» y ⋮ dependen de las funciones de proveedores.
    await entrarComoAdminDemo(page, { ...ADMIN_DEMO, funciones: [...FUNCIONES_POR_ROL.admin,
      ...['crear', 'editar', 'estado', 'eliminar'].map((f) => `parametrizacion.proveedores.${f}`)] });

    await page.goto('/clients');
    await expect(page.getByText(EMPRESAS_DEMO[0]).first()).toBeVisible();

    // Pasos 1 a 3 — Clientes con su autogestión.
    await capturar(page, dir, '01-clientes');

    // Paso 4 — SOAT sin trámite: el proveedor de la compañía, con el aviso del permiso sin efecto.
    // Desde HU #14105 el proveedor se edita en el modal «Editar» de la compañía (el chip ya no es un botón).
    await page.getByRole('button', { name: `Editar ${EMPRESAS_DEMO[2]}`, exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // Épica #15055: hasta el pie, para que quepa también el proveedor de logística con la logística apagada.
    await expect(page.getByRole('dialog').getByLabel('Proveedor de logística')).toBeEnabled();
    await page.getByRole('dialog').getByRole('button', { name: 'Guardar cambios' }).scrollIntoViewIfNeeded();
    await capturar(page, dir, '02-soat-sin-tramite', page.getByRole('dialog'));
    await page.keyboard.press('Escape');
    await sinFoco(page);

    // Paso 6 — Proveedores.
    await page.getByRole('tab', { name: 'Proveedores', exact: true }).click();
    await expect(page.getByText(ASEGURADORAS_DEMO[1])).toBeVisible();
    const mostrarBarraProv = await sinBarraFlotante(page); // tapaba la nota del ANS al pie
    await sinFoco(page);
    await capturar(page, dir, '03-proveedores');
    await mostrarBarraProv();

    comprobarCierre(api, dir, ['01-clientes.png', '02-soat-sin-tramite.png', '03-proveedores.png']);
  });

  test('flito_comparendos @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_comparendos');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/comparendos\/registros(\/buscar)?$/, () => ({ body: COMPARENDOS_REGISTROS_DEMO })],
      [/\/api\/flito\/comparendos\/registros\/cmp-demo-1$/, () => ({ body: COMPARENDO_DETALLE_DEMO })],
      [/\/api\/flito\/comparendos\/nits$/, () => ({ body: COMPARENDOS_NITS_DEMO })],
      [/\/api\/flito\/comparendos\/municipios$/, () => ({ body: COMPARENDOS_MUNICIPIOS_DEMO })],
      [/\/api\/flito\/comparendos\/causales$/, () => ({ body: COMPARENDOS_CAUSALES_DEMO })],
      [/\/api\/flito\/comparendos\/config\/token-simit$/, () => ({ body: COMPARENDOS_TOKEN_DEMO })],
      [/\/api\/flito\/comparendos\/sync\/runs$/, () => ({ body: COMPARENDOS_RUNS_DEMO })],
      [/\/api\/flito\/comparendos\/sync\/runs\/run-demo-\d$/, () => ({ body: { ...COMPARENDOS_RUNS_DEMO[0], steps: [] } })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/comparendos');
    await expect(page.getByText('99999000000001').first()).toBeVisible();

    // Paso 1 — Registros: buscar por N.º, NIT o placa y la tabla consolidada.
    await page.getByText('N.º de comparendo', { exact: true }).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -90)); // bajo la cabecera fija
    const mostrarBarraC = await sinBarraFlotante(page);
    await capturar(page, dir, '01-registros');
    await mostrarBarraC();

    // Paso 2 — Detalle del comparendo con causal y observación.
    await page.getByText('99999000000001').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await capturar(page, dir, '02-detalle');
    await page.keyboard.press('Escape');

    // Paso 4 — Sincronización.
    await page.goto('/flito/comparendos?vista=sincronizacion');
    await expect(page.getByRole('heading', { name: 'Sincronizar ahora' })).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '03-sincronizacion');

    // Paso 5 — Configuración.
    await page.goto('/flito/comparendos?vista=configuracion');
    await expect(page.getByText(EMPRESAS_DEMO[0]).first()).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-configuracion');

    comprobarCierre(api, dir, ['01-registros.png', '02-detalle.png', '03-sincronizacion.png', '04-configuracion.png']);
  });

  // Épica #14596, bloque 6 (D7): Administración › Procesos automáticos. Detector encendido con la corrida de hoy
  // completa y la vigencia SOAT apagada (el estado de arranque de un ambiente). Reloj en el 21 oct. (`SYNC_DEMO`).
  test('procesos_automaticos @capturas', async ({ page }) => {
    const dir = prepararCarpeta('procesos_automaticos');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/sync\/detector-adquirido$/, () => ({ body: {
        encendido: true, hora: '02:00', actualizadoEn: '2026-10-20T13:00:00Z', actualizadoPor: NOMBRES_DEMO[2],
        ultimaCorrida: {
          dia: '2026-10-21', estado: 'completa', verificados: 1325, sinVerificar: 0, proximoIntentoEn: null,
          ejecutando: false, intentoEnEjecucion: null, universo: null, falloInterno: false, reintentoManualDisponible: false,
          conteos: { procesados: 1325, adquiridos: 37, sinRegistro: 1288, sinRespuesta: 0 },
          desglose: { soat: 94, derechos: 1231 },
        },
      } })],
      [/\/api\/flito\/sync\/vigencia-soat$/, () => ({ body: {
        encendido: false, hora: '00:10', actualizadoEn: null, actualizadoPor: null, ultimaCorrida: null,
      } })],
    ]);
    await entrarComoAdminDemo(page);
    await page.goto('/admin/procesos-automaticos');
    await expect(page.getByTestId('grupo-detector-runt').getByTestId('detector-corrida')).toBeVisible();
    await expect(page.getByTestId('grupo-vigencia-soat').getByTestId('vigencia-motivo')).toBeVisible();

    // Paso 1 — La página con las dos tarjetas: ventana alta para que quepan enteras (el recorte no pasa del viewport)
    // y la burbuja de Dr. Flit, fija abajo a la derecha, quede fuera de las tarjetas.
    await page.setViewportSize({ width: 1280, height: 1200 });
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '01-procesos-automaticos', page.getByTestId('pagina-procesos-automaticos'));
    await mostrarBarra();

    // Paso 2 — Encender la vigencia pide confirmar (no se envía: se cancela).
    await page.getByRole('switch', { name: 'Verificación de vigencia SOAT' }).click();
    const dialogo = page.getByRole('dialog', { name: '¿Encender la verificación de vigencia SOAT?' });
    await expect(dialogo).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '02-encender-vigencia', dialogo);
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeHidden();

    comprobarCierre(api, dir, ['01-procesos-automaticos.png', '02-encender-vigencia.png']);
  });

  test('flito_tramites @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_tramites');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/tramites$/, () => ({ body: TRAMITES_DEMO })],
      [/\/api\/flito\/tramites\/facetas$/, () => ({ body: TRAMITES_FACETAS_DEMO })],
      [/\/api\/flito\/parametrizacion\/companias$/, () => ({ body: COMPANIAS_DEMO })],
      SELECTOR_PROVEEDORES_DEMO,
      [/\/api\/flito\/sync\/interruptores$/, () => ({ body: SYNC_DEMO.interruptores })],
      [/\/api\/flito\/sync\/estado$/, () => ({ body: SYNC_DEMO.estado1 })],
      [/\/api\/flito\/sync\/flit2\/estado$/, () => ({ body: SYNC_DEMO.estado2 })],
      [/\/api\/flito\/sync\/flit1\/estado-lectura$/, () => ({ body: SYNC_DEMO.lectura1 })],
      [/\/api\/flito\/vistas-columnas\/flito-tramites$/, () => ({ body: VISTAS_COLUMNAS_TRAMITES_DEMO })],
      // Épica #14782: la bandeja pide los lotes recientes para el filtro «Lote» (vacío: Sin lote / En lote abierto).
      [/\/api\/flito\/lotes$/, () => ({ body: { items: [], total: 0, page: 1, pageSize: 50 } })],
      [/\/api\/flito\/tramites\/tra-demo-1\/detalle$/, () => ({ body: DETALLE_TRAMITE_DEMO })],
      [/\/api\/flito\/tramites\/tra-demo-1\/soportes$/, () => ({ body: SOPORTES_TRAMITE_DEMO })],
      [/\/api\/flito\/tramites\/tra-demo-1\/historial$/, () => ({ body: HISTORIAL_TRAMITE_DEMO })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-DEMO-101')).toBeVisible();

    // Pasos 1 y 2 — La tarjeta Sincronización desplegada, solo con FLIT 1 y FLIT 2 (Épica #14596, bloque 6 D7: el
    // detector se mudó a Administración › Procesos automáticos): recortada a la tarjeta y sin la barra flotante.
    const cabecera = page.getByTestId('cabecera-sincronizacion');
    await cabecera.click();
    await expect(cabecera).toHaveAttribute('aria-expanded', 'true');
    const tarjetaSync = page.getByTestId('seccion-sincronizacion');
    await expect(tarjetaSync.getByTestId('grupo-flit2')).toBeVisible();
    await tarjetaSync.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await sinFoco(page);
    const mostrarBarraSync = await sinBarraFlotante(page);
    await capturar(page, dir, '01-sincronizacion', tarjetaSync);
    await mostrarBarraSync();
    await page.evaluate(() => window.scrollTo(0, 0));
    await cabecera.click();
    await sinFoco(page);

    // Paso 3 — Buscar, filtrar y la tabla (Épica #14707, bloque 4): el panel de Filtros desplegado, con un
    // filtro puesto para que se vean el borde azul y el pie de aplicados, con Columnas y Orden en la misma fila.
    const botonFiltros = page.getByRole('region', { name: 'Búsqueda y filtros' }).getByRole('button', { name: /^Filtros/ });
    await expect(async () => {
      if ((await botonFiltros.getAttribute('aria-expanded')) !== 'true') await botonFiltros.click();
      await expect(botonFiltros).toHaveAttribute('aria-expanded', 'true', { timeout: 1_000 });
    }).toPass();
    await page.getByRole('button', { name: /^Filtrar por fuente/ }).click();
    await page.getByRole('radio', { name: 'FLIT 1', exact: true }).click();
    await page.getByRole('region', { name: 'Búsqueda y filtros' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const mostrarBarra = await sinBarraFlotante(page);
    await capturar(page, dir, '02-filtros-y-tabla');
    await page.getByRole('button', { name: 'Limpiar filtros' }).click();
    await botonFiltros.click();

    // Pasos 4 y 5 — Marcar trámites: los botones dicen sobre cuántos actúan.
    for (const placa of DATOS_DEMO.placas) await page.getByLabel(`Seleccionar ${placa}`).check();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByText('FLIT-DEMO-101').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await sinFoco(page);
    await capturar(page, dir, '05-seleccion');
    await mostrarBarra();

    // Paso 6 — Descargar soportes: elegir los documentos del ZIP.
    await page.getByRole('button', { name: /^Descargar soportes \(/ }).click();
    const zip = page.getByRole('dialog', { name: 'Documentos del ZIP' });
    await expect(zip).toBeVisible();
    await capturar(page, dir, '06-documentos-del-zip', zip);
    await page.keyboard.press('Escape');
    await expect(zip).toBeHidden();

    // Paso 4 — El panel Columnas (03-columnas): columnas visibles y vistas guardadas.
    for (const placa of DATOS_DEMO.placas) await page.getByLabel(`Seleccionar ${placa}`).uncheck();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: /^Columnas/ }).click();
    const panel = page.getByRole('dialog', { name: 'Columnas de la tabla' });
    await expect(panel.getByText('Columnas visibles')).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '03-columnas', panel);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();

    // Paso 5 — Detalle del trámite (04-detalle) en ventana, con el índice de secciones.
    await page.getByRole('button', { name: 'Ver el detalle del trámite FLIT-DEMO-101' }).click();
    const detalle = page.getByRole('dialog', { name: /FLIT-DEMO-101/ });
    await expect(detalle.getByText('Soportes (3)').first()).toBeVisible();
    await expect(detalle.getByText('Propietario principal')).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-detalle', detalle);
    await page.keyboard.press('Escape');

    comprobarCierre(api, dir, ['01-sincronizacion.png', '02-filtros-y-tabla.png', '03-columnas.png', '04-detalle.png', '05-seleccion.png', '06-documentos-del-zip.png']);
  });

  test('soat @capturas', async ({ page }) => {
    const dir = prepararCarpeta('soat');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/soat$/, () => ({ body: { items: SOAT_COLA_DEMO, total: SOAT_COLA_DEMO.length, page: 1, pageSize: 50 } })],
      [/\/api\/flito\/soat\/facetas$/, () => ({ body: SOAT_FACETAS_DEMO })],
      [/\/api\/flito\/soat\/cliente\/incompletas\/buscar$/, (route) => {
        const { estados } = route.request().postDataJSON() as { estados: string[] };
        const items = estados.includes('incompleta') ? [SOAT_POR_VALIDAR_DEMO] : [];
        return { body: { items, total: items.length, conteos: { incompleta: 1, descartada: 0 } } };
      }],
      SELECTOR_PROVEEDORES_DEMO,
      [/\/api\/flito\/soat\/soat-demo-2\/documentos-adicionales$/, () => ({ body: SOAT_DOCUMENTOS_ADICIONALES_DEMO })],
      // Épica #14707: la cola pide los avisos de retiro del usuario; sin retiros, el aviso no se pinta.
      [/\/api\/flito\/avisos$/, () => ({ body: { avisos: [], noVistos: 0 } })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/soat');
    await expect(page.getByText(DATOS_DEMO.placas[0]).first()).toBeVisible();

    // Pasos 1 y 2 — Pastillas, buscador, Filtros y vistas rápidas; arriba, la solicitud por validar.
    await capturar(page, dir, '01-cola');

    // Paso 4 — Marcar filas y enviar al gestor: el botón dice sobre cuántas actúa.
    for (const placa of DATOS_DEMO.placas.slice(0, 3)) await page.getByLabel(new RegExp(`Seleccionar.*${placa}`)).first().check();
    await sinFoco(page);
    await capturar(page, dir, '02-enviar-al-gestor');
    await page.getByRole('button', { name: 'Quitar selección' }).click();

    // Pasos 6 y 7 — El detalle de un SOAT pagado: estado, comprobante y correcciones.
    await page.getByRole('row', { name: new RegExp(`Seleccionar ${DATOS_DEMO.placas[1]}`) }).getByRole('button', { name: 'Ver', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForTimeout(500);
    await capturar(page, dir, '03-detalle', page.getByRole('dialog'));
    await page.keyboard.press('Escape');

    // Paso 8 — Solicitar SOAT (Cliente con el canal abierto): compañía fija, VIN y lo que falta para enviar.
    // Se ilustra antes de consultar el RUNT: el VIN demo lleva «O» (imposible en un VIN real) y el
    // formulario lo rechaza, así que la ficha del RUNT no se puede capturar con datos del registro.
    const cliente = await page.context().newPage();
    const apiCliente = await interceptarApiDemo(cliente, [
      [/\/api\/flito\/soat\/cliente\/companias$/, () => ({ body: SOAT_COMPANIAS_CANAL_DEMO })],
    ]);
    await entrarComoDemo(cliente, { ...CLIENTE_CON_CANAL, username: 'cliente_demo', name: NOMBRES_DEMO[0], companiaId: 901 });
    await cliente.goto('/flito/soat/solicitud');
    await elegirTipoInicial(cliente);
    await expect(cliente.getByText(EMPRESAS_DEMO[0]).first()).toBeVisible();
    await expect(cliente.getByRole('button', { name: 'Consultar el RUNT' })).toBeVisible();
    await sinFoco(cliente);
    await capturar(cliente, dir, '04-solicitar-soat');
    expect(apiCliente.noMockeados, 'endpoints /api sin fixture demo (Cliente)').toEqual([]);
    await cliente.close();

    comprobarCierre(api, dir, ['01-cola.png', '02-enviar-al-gestor.png', '03-detalle.png', '04-solicitar-soat.png']);
  });

  test('flito_impuestos @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_impuestos');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/impuestos$/, () => ({ body: { items: IMPUESTOS_COLA_DEMO, total: IMPUESTOS_COLA_DEMO.length, page: 1, pageSize: 50 } })],
      [/\/api\/flito\/impuestos\/facetas$/, () => ({ body: IMPUESTOS_FACETAS_DEMO })],
      [/\/api\/flito\/impuestos\/imp-demo-2$/, () => ({ body: IMPUESTO_DETALLE_DEMO })],
      // Épica #14707: la cola pide los avisos de retiro del usuario; sin retiros, el aviso no se pinta.
      [/\/api\/flito\/avisos$/, () => ({ body: { avisos: [], noVistos: 0 } })],
    ]);
    await entrarComoAdminDemo(page);

    await page.goto('/flito/impuestos');
    await expect(page.getByText('FLIT-DEMO-101')).toBeVisible();

    // Pasos 1 y 2 — Pastillas de estado, buscador, filtros y la tabla con el semáforo de cada trámite.
    await page.getByRole('button', { name: 'Todos', exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -90)); // deja ver el borde superior de la tarjeta de filtros
    const mostrarBarraCola = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '01-cola');
    await mostrarBarraCola();

    // Paso 4 — Marcar filas: cada acción dice sobre cuántas de las marcadas actúa.
    for (const placa of DATOS_DEMO.placas) await page.getByLabel(`Seleccionar ${placa}`).check();
    await expect(page.getByRole('button', { name: /^Enviar al gestor \(1 de 4\)$/ })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await sinFoco(page);
    await capturar(page, dir, '02-seleccion');
    for (const placa of DATOS_DEMO.placas) await page.getByLabel(`Seleccionar ${placa}`).uncheck();

    // Paso 7 — Carga masiva de recibos: la fase del recibo se elige antes de enviar.
    await page.getByRole('button', { name: 'Cargar recibos (masivo)' }).click();
    const carga = page.getByRole('dialog');
    await expect(carga).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '03-carga-masiva', carga);
    await page.keyboard.press('Escape');
    await expect(carga).toBeHidden();

    // Paso 15 — El semáforo naranja abre la validación factura ↔ RUNT sin salir de la cola.
    await page.getByRole('row', { name: new RegExp(`Seleccionar ${DATOS_DEMO.placas[1]}`) })
      .getByRole('button', { name: /Con diferencias/ }).click();
    const validacion = page.getByRole('dialog');
    await expect(validacion.getByText('2 datos no coinciden: Color, Cilindraje.')).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '04-validacion-runt', validacion);
    await page.keyboard.press('Escape');
    await expect(validacion).toBeHidden();

    // Pasos 11 y 16 — El detalle (Ver): factura de venta, liquidación y la validación contra el RUNT.
    await page.getByRole('row', { name: new RegExp(`Seleccionar ${DATOS_DEMO.placas[1]}`) }).getByRole('button', { name: 'Ver', exact: true }).click();
    const detalle = page.getByRole('dialog');
    await expect(detalle.getByText('2 datos no coinciden: Color, Cilindraje.')).toBeVisible();
    await sinFoco(page);
    await capturar(page, dir, '05-detalle', detalle);
    await page.keyboard.press('Escape');

    comprobarCierre(api, dir, ['01-cola.png', '02-seleccion.png', '03-carga-masiva.png', '04-validacion-runt.png', '05-detalle.png']);
  });

  test('flito_derechos @capturas', async ({ page }) => {
    const dir = prepararCarpeta('flito_derechos');
    const api = await interceptarApiDemo(page, [
      [/\/api\/flito\/derechos$/, () => ({ body: DERECHOS_DEMO })],
      [/\/api\/flito\/derechos\/facetas$/, () => ({ body: DERECHOS_FACETAS_DEMO })],
      [/\/api\/flito\/derechos\/cargar$/, () => ({ body: DERECHOS_RESULTADO_DEMO })],
      [/\/api\/flito\/derechos\/drive\/archivos$/, () => ({ body: DERECHOS_DRIVE_DEMO })],
      [/\/api\/flito\/derechos\/drive\/registro$/, () => ({ body: DERECHOS_DRIVE_REGISTRO_DEMO })],
      [/\/api\/flito\/derechos\/drive\/automatico$/, () => ({ body: {
        activo: false, hora: 9, activadoDesde: null, actualizadoEn: null, actualizadoPor: null, disponible: true,
      } })],
      [/\/api\/flito\/derechos\/drive\/lote$/, () => ({ body: {
        estado: 'sin_lote', total: 0, procesados: 0, fallidos: [], actual: null, motivo: null, codigo: null,
        iniciadoEn: null, terminadoEn: null,
      } })],
    ]);
    // Con `derechos.drive.procesar`: la ficha ilustra Procesar, Reprocesar y «Procesar todo».
    await entrarComoAdminDemo(page, { ...ADMIN_DEMO, funciones: [...FUNCIONES_POR_ROL.admin, 'derechos.drive.procesar'] });

    await page.goto('/flito/derechos');
    await expect(page.getByText('FLIT-DEMO-101')).toBeVisible();

    // Pasos 1 y 2 — Cargar un recibo (archivo sintético) y leer el resultado por canastas.
    await page.locator('input[type="file"]').setInputFiles({ name: 'recibo-demo.png', mimeType: 'image/png', buffer: PNG_DEMO });
    await page.getByRole('button', { name: 'Cargar (1)' }).click();
    await expect(page.getByText(/Resultado de la carga/)).toBeVisible();
    await page.waitForTimeout(4500); // deja que se vaya el aviso de la carga: el paso ilustra el panel
    await page.getByText(/Resultado de la carga/).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -200)); // el panel con la tarjeta de carga encima
    const mostrarBarraCarga = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '01-resultado-de-la-carga');
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await mostrarBarraCarga();

    // Paso 4 — Drive · Medellín: consolidados del día, Procesar o Reprocesar y el registro de pasadas.
    await page.getByRole('tab', { name: 'Drive · Medellín' }).click();
    await page.getByRole('button', { name: /^Ver el registro/ }).click();
    await expect(page.getByText('Registro de procesamientos')).toBeVisible();
    await page.getByRole('button', { name: 'Reprocesar' }).evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await page.evaluate(() => window.scrollBy(0, 40));
    const mostrarBarraDrive = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '02-drive');
    await mostrarBarraDrive();

    // Paso 5 — Registrados: buscar, filtrar, abrir el soporte o los documentos; la fila con advertencia.
    await page.getByRole('tab', { name: /^Registrados/ }).click();
    await page.getByText('FLIT-DEMO-103').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const mostrarBarra = await sinBarraFlotante(page);
    await sinFoco(page);
    await capturar(page, dir, '03-registrados');
    await mostrarBarra();

    comprobarCierre(api, dir, ['01-resultado-de-la-carga.png', '02-drive.png', '03-registrados.png']);
  });
});
