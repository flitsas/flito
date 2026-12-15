// Épica #15021, bloque 5 (B5U) — la consola de Logística por etapas (spec UX `logistica-consola-etapas-avisos-15021.md`
// §4–§8 y §13; delta §9.2). La tira de etapas por rol, la URL de cada etapa y la regla 2 (lo que este rol no ve, o
// pierde con la página abierta), el menú «Configuración», «Entregas» en curso y cerradas, «Historial» por placa con
// sus cuatro estados y la línea de tiempo, y la sub-vista de licencias pendientes. El backend está simulado: se
// prueba qué pinta la web y qué pide (la placa siempre en el cuerpo, nunca en la URL).
import type { Page, Request } from '@playwright/test';
import type { ActaFilaLogistica, HistorialPlacaDto, HistorialPlacaRespuesta, LineaTiempoLogistica } from '@operaciones/shared-types';
import { test, expect } from '../helpers/fixtures';
import { funcionesDe, loginAs, OPERACIONES_USER, type UsuarioFixture } from '../helpers/auth';
import { abrirConfiguracion, abrirEtapa, enlaceEtapa, tiraEtapas } from '../helpers/consolaLogistica';
import { consolaSinDatos, json, servidorRecogida, type EstadoRecogidaHoy } from '../helpers/recogidaHoy';

const HOY = '2026-12-14';
const RECOGIDA = ['logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.asignar'];
const LT = 'logistica.documento.resolver_tramite';
/** Operaciones con todo: las seis etapas y las tres entradas de «Configuración». */
const OPERACIONES = [...funcionesDe(OPERACIONES_USER), ...RECOGIDA, LT, 'logistica.traslado.anular'];
/** Lo que ve un usuario de compañía (sin recogida ni configuración). */
const LECTURA = [
  'logistica.consola.ver', 'logistica.consola.filtrar', 'logistica.actas.listar', 'logistica.actas.ver',
  'logistica.actas.descargar', 'logistica.documento.ver',
];
const BASE_SIN_LOGISTICA = funcionesDe(OPERACIONES_USER).filter((f) => !f.startsWith('logistica.'));
const COMPANIA: UsuarioFixture = { ...OPERACIONES_USER, id: 41, username: 'e2e_cia', name: 'Compañía Demo', tipoEnlace: 'compania' };
const COORDINADOR: UsuarioFixture = {
  id: 40, username: 'e2e_coord', name: 'Coordinador Demo', role: 'proveedor', tipoEnlace: 'proveedor',
  allowedPages: ['flito_logistica', 'flito_logistica_ruta'],
};

function estadoHoy(): EstadoRecogidaHoy {
  return {
    hoy: HOY, operador: 'ANA DEMO PRUEBA', proximoEnvio: `${HOY}T15:20:00.000Z`,
    documentos: [], recogidas: [], ots: [], mensajeros: {}, festivos: [], organismos: [],
    parametros: {
      diasAlertaSinRecoger: 3, diasAlertaEnFlit: 5,
      actualizadoEn: '2026-12-01T15:00:00.000Z', actualizadoPorNombre: 'ANA DEMO PRUEBA',
    },
  };
}

const LT_PENDIENTE = (n: number) => ({
  documentoId: `d${n}`, placa: `ZZL${100 + n}`, organismoCodigo: '17001', estado: 'recogido', firmada: true,
  recogidoEn: '2026-12-10T15:40:00Z', recogidoPorNombre: 'Mensajero Demo', antiguedadDias: n, candidatos: [],
});

/** Entra a la consola con `funciones`, sin datos salvo «Hoy» vacío y las licencias pendientes que se pidan. */
async function entrar(page: Page, funciones: readonly string[], o: { user?: UsuarioFixture; ruta?: string; ltPendientes?: number } = {}) {
  await consolaSinDatos(page);
  // B3U-b: «En camino» y «En FLIT» cargan lo suyo; aquí, vacías (la etapa pinta su cabecera y su vacío).
  await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => json(r, { generadoEn: '2026-12-14T15:00:00.000Z', grupos: [], porCorreo: [] }));
  await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, (r) => json(r, { generadoEn: '2026-12-14T15:00:00.000Z', umbralAlerta: 5, grupos: [] }));
  await servidorRecogida(page, estadoHoy());
  const pendientes = Array.from({ length: o.ltPendientes ?? 0 }, (_, i) => LT_PENDIENTE(i + 1));
  await page.route(/\/api\/flito\/logistica\/pendientes-tramite$/, (r) => json(r, { pendientes }));
  await loginAs(page, o.user ?? OPERACIONES_USER, { funciones });
  await page.goto(o.ruta ?? '/flito/logistica');
}

const avisoAcceso = (page: Page) => page.getByRole('alert').filter({ hasText: 'Ya no tiene acceso' });

test.describe('Épica #15021 · consola por etapas: tira, URL y regla 2', () => {
  test('Operaciones ve las seis etapas en orden, entra por «Hoy» y cada etapa tiene su URL', async ({ page }) => {
    await entrar(page, OPERACIONES);
    await expect(page).toHaveURL(/\/flito\/logistica\/hoy$/);
    await expect(tiraEtapas(page).getByRole('link')).toHaveText(['Hoy', 'En camino', 'En FLIT', 'Entregas', 'Historial', 'Cuenta']);
    await expect(enlaceEtapa(page, 'hoy')).toHaveAttribute('aria-current', 'page');
    // Ya no hay pestañas sueltas.
    await expect(page.getByRole('tablist', { name: 'Secciones de Logística' })).toHaveCount(0);

    await abrirEtapa(page, 'en-flit');
    await expect(page.getByRole('heading', { name: 'En FLIT', level: 2 })).toBeVisible();
    await expect(enlaceEtapa(page, 'en-flit')).toHaveAttribute('aria-current', 'page');
    await expect(enlaceEtapa(page, 'hoy')).not.toHaveAttribute('aria-current', 'page');
    await abrirEtapa(page, 'en-camino');
    await expect(page.getByRole('heading', { name: 'En camino', level: 2 })).toBeVisible();

    // Atrás del navegador vuelve a la etapa anterior: cada etapa es una página.
    await page.goBack();
    await expect(page).toHaveURL(/\/en-flit$/);
    await expect(enlaceEtapa(page, 'en-flit')).toHaveAttribute('aria-current', 'page');
    // Un enlace directo abre su etapa.
    await page.goto('/flito/logistica/historial');
    await expect(page.getByRole('search', { name: 'Historial por placa' })).toBeVisible();
    await expect(enlaceEtapa(page, 'historial')).toHaveAttribute('aria-current', 'page');
  });

  test('la compañía ve «Entregas» e «Historial», sin «Configuración»; su «Historial» es la tabla, sin buscador', async ({ page }) => {
    await entrar(page, [...BASE_SIN_LOGISTICA, ...LECTURA], { user: COMPANIA });
    await expect(page).toHaveURL(/\/entregas$/);
    await expect(tiraEtapas(page).getByRole('link')).toHaveText(['Entregas', 'Historial']);
    await expect(page.getByRole('heading', { name: 'Entregas', level: 2 })).toBeVisible();
    await expect(page.getByText('Lo que FLIT le envía: entregas programadas, en ruta y las ya firmadas.')).toBeVisible();
    await expect(page.getByTestId('configuracion-logistica')).toHaveCount(0);

    await abrirEtapa(page, 'historial');
    await expect(page.getByText('Todos los trámites aprobados de su compañía, con su estado en la logística.')).toBeVisible();
    await expect(page.getByRole('search')).toHaveCount(0);
    await expect(page.getByTestId('todos-los-tramites')).toHaveCount(0);
  });

  test('un enlace a una etapa que el rol no ve lleva a la primera visible con el aviso de la regla 2', async ({ page }) => {
    await entrar(page, [...BASE_SIN_LOGISTICA, ...LECTURA], { user: COMPANIA, ruta: '/flito/logistica/hoy' });
    await expect(page).toHaveURL(/\/entregas$/);
    await expect(avisoAcceso(page)).toContainText('Ya no tiene acceso a «Hoy».');
    await expect(avisoAcceso(page)).toContainText('Vuelva a iniciar sesión si cree que es un error.');
    // No estuvo en la barra: el aviso no dice que se la quitamos.
    await expect(avisoAcceso(page)).not.toContainText('Se la quitamos de la barra');

    // Una ruta que no existe tampoco deja la página en blanco.
    await page.goto('/flito/logistica/no-existe');
    await expect(page).toHaveURL(/\/entregas$/);
    await expect(avisoAcceso(page)).toContainText('Ya no tiene acceso a esta sección.');
  });

  test('una etapa que responde 403 con la página abierta sale de la tira y queda el aviso (regla 2)', async ({ page }) => {
    await entrar(page, OPERACIONES);
    await page.route(/\/api\/flito\/logistica\/historial\/buscar$/, (r) => json(r, { error: 'Sin permiso' }, 403));
    await abrirEtapa(page, 'historial');
    await page.getByLabel('Placa', { exact: true }).fill('ZZA101');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();

    await expect(avisoAcceso(page)).toContainText('Ya no tiene acceso a «Historial».');
    await expect(avisoAcceso(page)).toContainText('Se la quitamos de la barra. Vuelva a iniciar sesión si cree que es un error.');
    await expect(page).toHaveURL(/\/hoy$/);
    await expect(tiraEtapas(page).getByRole('link')).toHaveText(['Hoy', 'En camino', 'En FLIT', 'Entregas', 'Cuenta']);
  });

  test('el proveedor ve sus etapas y «Configuración» solo con los parámetros, en lectura', async ({ page }) => {
    await entrar(page, [...BASE_SIN_LOGISTICA, ...LECTURA, 'logistica.recogida.ver', 'logistica.traslado.registrar'], { user: COORDINADOR });
    await expect(page).toHaveURL(/\/hoy$/);
    // Sin «Cuenta»: el muro cruza compañías y es solo de Operaciones (ADR-0064).
    await expect(tiraEtapas(page).getByRole('link')).toHaveText(['Hoy', 'En camino', 'En FLIT', 'Entregas', 'Historial']);
    await abrirEtapa(page, 'en-camino');
    await expect(page.getByText('Lo que sus mensajeros ya recogieron: lo que aún no tiene viaje, lo que llevan a FLIT y lo que se espera por correo.', { exact: false })).toBeVisible();

    await page.getByTestId('configuracion-logistica').click();
    const menu = page.getByRole('menu', { name: 'Configuración de Logística' });
    await expect(menu.getByRole('menuitem')).toHaveCount(1);
    await menu.getByRole('menuitem', { name: 'Parámetros y festivos' }).click();
    await expect(page).toHaveURL(/\/configuracion\/parametros$/);
    await expect(page.getByText('Puede consultar estos parámetros; cambiarlos requiere el permiso de Operaciones.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver a En camino' })).toBeVisible();
    // Ninguna etapa queda marcada mientras se está en «Configuración».
    await expect(tiraEtapas(page).locator('[aria-current="page"]')).toHaveCount(0);
  });

  test('Financiera solo ve «Cuenta» (mes): sin tira ni Configuración; /cuenta va al mes', async ({ page }) => {
    const financiera: UsuarioFixture = {
      id: 42, username: 'e2e_fin_cuenta', name: 'Financiera Cuenta', role: 'financiera', tipoEnlace: 'ninguno',
      allowedPages: ['flito_logistica'],
    };
    await page.route(/\/api\/flito\/logistica\/viajes\/mes\/buscar$/, (r) => json(r, {
      generadoEn: '2026-12-15T15:00:00.000Z', mes: '2026-12', gestor: 'tercero', proveedor: null,
      totalCobrado: 0, cantidad: 0, lineas: [], pagina: 1, porPagina: 50, proveedores: [],
    }));
    await entrar(page, ['finanzas.reporte_costos.ver'], { user: financiera, ruta: '/flito/logistica/cuenta' });
    await expect(page).toHaveURL(/\/cuenta\/mes$/);
    await expect(tiraEtapas(page)).toHaveCount(0);
    await expect(page.getByTestId('configuracion-logistica')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Mes del proveedor', level: 2 })).toBeVisible();
    await expect(page.getByText('Lo cobrado a clientes por viajes adicionales de logística.')).toBeVisible();
  });
});

test.describe('Épica #15021 · «Configuración»', () => {
  test('el menú se maneja con teclado, abre la sub-vista con el foco en su título y «Volver» lleva a la etapa de origen', async ({ page }) => {
    await entrar(page, OPERACIONES);
    await abrirEtapa(page, 'en-flit');
    const boton = page.getByTestId('configuracion-logistica');
    await expect(boton).toHaveAttribute('aria-haspopup', 'menu');
    await boton.focus();
    await page.keyboard.press('ArrowDown');
    const menu = page.getByRole('menu', { name: 'Configuración de Logística' });
    await expect(menu.getByRole('menuitem')).toHaveText([/^Parámetros y festivos/, /^Documentos que se recogen/, /^Motivos de viaje/, /^Viajes adicionales/]);
    await expect(menu.getByRole('menuitem', { name: 'Parámetros y festivos' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(menu.getByRole('menuitem', { name: 'Viajes adicionales' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Parámetros y festivos' })).toBeFocused();
    // Esc cierra y devuelve el foco al botón.
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(boton).toBeFocused();
    await expect(boton).toHaveAttribute('aria-expanded', 'false');

    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/configuracion\/motivos$/);
    // El título de la sub-vista recibe el foco.
    await expect(page.getByRole('heading', { name: 'Motivos de viaje', level: 2 })).toBeFocused();
    await expect(page.getByText('Por qué un documento pasa por FLIT y por qué se cobra un viaje adicional.')).toBeVisible();

    await page.getByRole('link', { name: 'Volver a En FLIT' }).click();
    await expect(page).toHaveURL(/\/en-flit$/);
  });

  test('«Parámetros y festivos» edita los parámetros de la recogida (lo que antes era el acordeón de «Hoy»)', async ({ page }) => {
    await entrar(page, OPERACIONES);
    await abrirConfiguracion(page, 'parametros');
    await expect(page.getByRole('heading', { name: 'Parámetros y festivos de la recogida', level: 2 })).toBeFocused();
    await expect(page.getByText(/Cuántos días hábiles esperan los documentos antes de la alerta/)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Festivos' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Organismos en ruta' })).toBeVisible();
    // «Hoy» ya no lleva el acordeón.
    await abrirEtapa(page, 'hoy');
    await expect(page.getByRole('button', { name: /Parámetros, organismos y festivos/ })).toHaveCount(0);
  });

  test('una entrada que el rol no tiene lleva a la primera etapa con el aviso', async ({ page }) => {
    await entrar(page, [...BASE_SIN_LOGISTICA, ...LECTURA], { user: COMPANIA, ruta: '/flito/logistica/configuracion/motivos' });
    await expect(page).toHaveURL(/\/entregas$/);
    await expect(avisoAcceso(page)).toContainText('Ya no tiene acceso a «Motivos de viaje».');
  });
});

// ── Entregas ──────────────────────────────────────────────────────────────────────────────────────────────────
const haceDias = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const acta = (o: Partial<ActaFilaLogistica> & { id: string }): ActaFilaLogistica => ({
  companiaId: 5, companiaNombre: 'Concesionario Demo Norte', estado: 'generada', estadoLabel: 'Generada', mensajeroId: null,
  mensajeroNombre: null, documentos: 2, receptorNombre: null, entregadoEn: null, creadoEn: haceDias(1), punto: 'cliente',
  trasladoId: null, ...o,
} as ActaFilaLogistica);
const ACTAS = [
  acta({ id: 'acta-1' }),
  acta({ id: 'acta-2', companiaNombre: 'Concesionario Demo Sur', estado: 'despachada', estadoLabel: 'Despachada', mensajeroId: 8, mensajeroNombre: 'Andrés Demo' }),
  acta({ id: 'acta-3', companiaNombre: 'Concesionario Demo Centro', estado: 'entregada', estadoLabel: 'Entregada', receptorNombre: 'Recepción Demo', entregadoEn: haceDias(3), creadoEn: haceDias(4) }),
  // Firmada hace 60 días: ya no está en «Cerradas · últimos 30 días» (se busca en «Historial»).
  acta({ id: 'acta-4', companiaNombre: 'Concesionario Demo Oeste', estado: 'entregada', estadoLabel: 'Entregada', receptorNombre: 'Recepción Demo', entregadoEn: haceDias(60), creadoEn: haceDias(61) }),
];

test.describe('Épica #15021 · «Entregas»: en curso y cerradas', () => {
  test('en curso separa «Por despachar» y «En ruta»; «Cerradas» tiene su URL y solo los últimos 30 días', async ({ page }) => {
    await entrar(page, OPERACIONES);
    await page.route(/\/api\/flito\/logistica\/actas$/, (r) => json(r, ACTAS));
    await abrirEtapa(page, 'entregas');
    const filtro = page.getByRole('group', { name: 'Qué entregas ver' });
    await expect(filtro.getByRole('button', { name: 'En curso (2)' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Por despachar · 1' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'En ruta · 1' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Entregas por despachar' })).toContainText('Concesionario Demo Norte');
    await expect(page.getByRole('region', { name: 'Entregas en ruta' })).toContainText('Concesionario Demo Sur');
    await expect(page.getByText('Concesionario Demo Centro')).toHaveCount(0);

    await filtro.getByRole('button', { name: 'Cerradas · últimos 30 días' }).click();
    await expect(page).toHaveURL(/\/entregas\/cerradas$/);
    // «Entregas» sigue marcada en su sub-vista.
    await expect(enlaceEtapa(page, 'entregas')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Cerradas en los últimos 30 días · 1' })).toBeVisible();
    const cerradas = page.getByRole('region', { name: 'Entregas cerradas' });
    await expect(cerradas).toContainText('Concesionario Demo Centro');
    await expect(cerradas).not.toContainText('Concesionario Demo Oeste');
    await expect(cerradas.getByRole('button', { name: 'Descargar el PDF del acta de Concesionario Demo Centro' })).toBeVisible();
    await expect(filtro.getByRole('button', { name: 'Cerradas · últimos 30 días' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Para algo más antiguo, busque la placa en «Historial».')).toBeVisible();
  });

  test('vacíos y error: sin entregas en curso ofrece las cerradas; si falla, «Reintentar» vuelve a pedirlas', async ({ page }) => {
    await entrar(page, OPERACIONES);
    let falla = true;
    await page.route(/\/api\/flito\/logistica\/actas$/, (r) => (falla ? json(r, { error: 'boom' }, 500) : json(r, [ACTAS[3]])));
    await abrirEtapa(page, 'entregas');
    await expect(page.getByText('No pudimos cargar las entregas. Revise la conexión e intente de nuevo.')).toBeVisible();
    falla = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('No hay entregas en curso.')).toBeVisible();
    await page.getByRole('button', { name: 'Ver cerradas' }).click();
    await expect(page).toHaveURL(/\/entregas\/cerradas$/);
    await expect(page.getByText('No hay entregas cerradas en los últimos 30 días.')).toBeVisible();
  });

  test('«Todos los viajes» va plegado bajo las entregas y solo pide los viajes al abrirlo', async ({ page }) => {
    await entrar(page, OPERACIONES);
    let pedidos = 0;
    await page.route(/\/api\/flito\/logistica\/traslados\/buscar(?:\?|$)/, (r) => { pedidos += 1; return json(r, { viajes: [], companias: [] }); });
    await abrirEtapa(page, 'entregas');
    const viajes = page.getByTestId('todos-los-viajes');
    await expect(viajes).toHaveAttribute('aria-expanded', 'false');
    await expect(viajes).toContainText('Aquí se anula un viaje registrado por error.');
    expect(pedidos).toBe(0);
    await viajes.click();
    await expect.poll(() => pedidos).toBeGreaterThan(0);
  });
});

// ── Historial ─────────────────────────────────────────────────────────────────────────────────────────────────
const TRAMITE: HistorialPlacaDto = {
  tramiteId: 'tr-h1', idFlit: 'FLIT-DEMO-9', tipoTramite: 'Traspaso', vigencia: 'vigente',
  compania: { id: 901, nombre: 'Concesionario Demo Norte' }, proveedor: { id: 'prov-demo-norte', nombre: 'Transportes Demo Norte' },
  aprobadoEn: '2026-12-01T15:00:00.000Z', estadoSimple: 'registrada', ultimoMovimientoEn: '2026-12-10T16:30:00.000Z',
  documentos: [
    { tipoDocumento: 'licencia_transito', nombreDocumento: 'Licencia de tránsito', documentoId: 'doc-h1', destino: 'pasa_por_flit', ubicacion: 'en_flit', desde: '2026-12-10T16:30:00.000Z', dias: 2, alerta: false },
    { tipoDocumento: 'placa', nombreDocumento: 'Placa', documentoId: null, destino: 'pasa_por_flit', ubicacion: 'organismo', desde: '2026-12-01T15:00:00.000Z', dias: 6, alerta: true },
  ],
  actas: [{ id: 'acta-h1', punto: 'organismo', estado: 'entregada', estadoLabel: 'Entregada', creadoEn: '2026-12-10T14:00:00.000Z', entregadoEn: '2026-12-10T14:05:00.000Z', trasladoId: null }],
  viajes: [{
    trasladoId: 'tv-h1', origen: 'organismo', destino: 'flit', organismoNombre: 'Secretaría de Movilidad de Manizales', companiaNombre: null,
    medio: 'mensajero', transportadora: null, guia: null, fecha: '2026-12-10T14:00:00.000Z', estado: 'entregado',
  }],
} as HistorialPlacaDto;
const ANTERIOR: HistorialPlacaDto = {
  ...TRAMITE, tramiteId: 'tr-h0', idFlit: 'FLIT-DEMO-3', tipoTramite: 'Matrícula inicial', estadoSimple: 'entregada',
  ultimoMovimientoEn: '2026-06-02T15:00:00.000Z', actas: [], viajes: [],
  documentos: [{ tipoDocumento: 'licencia_transito', nombreDocumento: 'Licencia de tránsito', documentoId: 'doc-h0', destino: 'directo_al_cliente', ubicacion: 'entregado', desde: '2026-06-02T15:00:00.000Z', dias: null, alerta: false }],
};
const LINEA: LineaTiempoLogistica = {
  documentoId: 'doc-h1', tramiteId: 'tr-h1',
  hitos: [
    {
      id: 'h3', tipo: null, fecha: '2026-12-10T16:30:00.000Z', actorNombre: 'ANA DEMO PRUEBA', destino: 'flit', motivo: null, estadoNuevo: 'en_flit',
      clase: 'recepcion', documentos: [{ clave: 'licencia_transito', nombre: 'Licencia de tránsito' }], contexto: { mensajeroNombre: 'Andrés Demo', medio: 'mensajero' },
    },
    {
      // B3U P4 (#965): «No llegó» es la marca de la línea del tramo, no un evento (`tipo` null); los dos documentos fusionados.
      id: 'h-nl:no_llego', tipo: null, fecha: '2026-12-10T16:00:00.000Z', actorNombre: 'ANA DEMO PRUEBA', destino: null,
      motivo: 'No venía en el sobre', estadoNuevo: 'no_llego',
      clase: 'no_llego', documentos: [{ clave: 'licencia_transito', nombre: 'Licencia de tránsito' }, { clave: 'placa', nombre: 'Placa' }], contexto: { mensajeroNombre: 'Andrés Demo' },
    },
    {
      id: 'h2', tipo: null, fecha: '2026-12-10T14:05:00.000Z', actorNombre: 'Andrés Demo', destino: null, motivo: null, estadoNuevo: 'recogido',
      clase: 'recogida', documentos: [{ clave: 'licencia_transito', nombre: 'Licencia de tránsito' }], contexto: { organismoNombre: 'Secretaría de Movilidad de Manizales', recogidaNumero: 2 },
    },
    {
      id: 'h1', tipo: null, fecha: '2026-12-01T15:00:00.000Z', actorNombre: null, destino: null, motivo: null, estadoNuevo: 'pendiente',
      clase: 'entrada', documentos: [{ clave: 'licencia_transito', nombre: 'Licencia de tránsito' }, { clave: 'placa', nombre: 'Placa' }], contexto: {},
    },
  ],
} as LineaTiempoLogistica;

interface EspiaHistorial { cuerpos: unknown[]; urls: string[] }
async function mockHistorial(page: Page, responder: (n: number) => { status: number; body: unknown }): Promise<EspiaHistorial> {
  const espia: EspiaHistorial = { cuerpos: [], urls: [] };
  page.on('request', (r: Request) => { if (r.url().includes('/api/')) espia.urls.push(r.url()); });
  await page.route(/\/api\/flito\/logistica\/historial\/buscar$/, (r) => {
    espia.cuerpos.push(r.request().postDataJSON());
    const { status, body } = responder(espia.cuerpos.length);
    return json(r, body, status);
  });
  return espia;
}
const respuesta = (tramites: HistorialPlacaDto[], truncado = false): HistorialPlacaRespuesta => ({ placa: 'ZZA101', tramites, truncado });

async function buscarPlaca(page: Page, placa: string) {
  await page.getByLabel('Placa', { exact: true }).fill(placa);
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
}

test.describe('Épica #15021 · «Historial» por placa', () => {
  test('valida la placa antes de buscar y manda la placa normalizada en el cuerpo, nunca en la URL', async ({ page }) => {
    await entrar(page, OPERACIONES, { ruta: '/flito/logistica/historial' });
    const espia = await mockHistorial(page, () => ({ status: 200, body: respuesta([TRAMITE]) }));
    await page.route(/\/api\/flito\/logistica\/tramites\/[^/]+\/linea-tiempo$/, (r) => json(r, LINEA));

    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Escriba la placa del vehículo.' })).toBeVisible();
    await expect(page.getByLabel('Placa', { exact: true })).toBeFocused();
    await buscarPlaca(page, 'ZZ-1');
    await expect(page.getByRole('alert').filter({ hasText: 'Revise la placa: use de 5 a 7 letras y números.' })).toBeVisible();
    expect(espia.cuerpos).toHaveLength(0);

    await buscarPlaca(page, 'zza 101');
    await expect(page.getByRole('heading', { name: '1 trámite en la logística' })).toBeFocused();
    expect(espia.cuerpos).toEqual([{ placa: 'ZZA101' }]);
    expect(espia.urls.some((u) => /ZZA ?101/i.test(decodeURIComponent(u)))).toBe(false);
    expect(page.url()).toMatch(/\/flito\/logistica\/historial$/);
    // La placa no queda en el almacenamiento del navegador.
    const guardado = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(guardado).not.toMatch(/ZZA ?101/i);
  });

  test('el resultado: una tarjeta por trámite con sus documentos, la línea de tiempo abierta en la primera y actas y viajes', async ({ page }) => {
    await entrar(page, OPERACIONES, { ruta: '/flito/logistica/historial' });
    await mockHistorial(page, () => ({ status: 200, body: respuesta([TRAMITE, ANTERIOR], true) }));
    const lineas: string[] = [];
    await page.route(/\/api\/flito\/logistica\/tramites\/([^/]+)\/linea-tiempo$/, (r) => {
      lineas.push(r.request().url());
      return json(r, LINEA);
    });
    await buscarPlaca(page, 'ZZA101');

    await expect(page.getByRole('heading', { name: '2 trámites en la logística, del más reciente al más antiguo' })).toBeFocused();
    await expect(page.getByText('Se muestran los 20 trámites más recientes de esta placa.')).toBeVisible();
    const tarjeta = page.getByRole('article', { name: 'Traspaso · Trámite FLIT-DEMO-9' });
    await expect(tarjeta).toContainText('Concesionario Demo Norte · Transportes Demo Norte · aprobado el');
    const documentos = tarjeta.getByRole('region', { name: 'Documentos del trámite FLIT-DEMO-9' });
    await expect(documentos.getByRole('row', { name: /Licencia de tránsito/ })).toContainText('En FLIT desde el');
    await expect(documentos.getByRole('row', { name: /Placa/ })).toContainText('Día 6 · alerta');

    // La línea de tiempo: abierta en la primera tarjeta, del más reciente al más antiguo.
    const linea = tarjeta.getByRole('list', { name: 'Línea de tiempo, del más reciente al más antiguo' });
    await expect(linea.getByRole('listitem')).toHaveCount(4);
    await expect(linea.getByRole('listitem').first()).toContainText('Recibido en FLIT');
    // §8.2: «No llegó a FLIT», con quien lo marcó y el mensajero, y el chip de los dos documentos.
    await expect(linea.getByRole('listitem').nth(1)).toContainText('No llegó a FLIT');
    await expect(linea.getByRole('listitem').nth(1)).toContainText('Lo marcó ANA DEMO PRUEBA al recibir lo de Andrés Demo.');
    await expect(linea.getByRole('listitem').nth(1)).toContainText('Licencia de tránsito y placa');
    await expect(linea.getByRole('listitem').nth(2)).toContainText('Recogida en Secretaría de Movilidad de Manizales');
    await expect(linea.getByRole('listitem').last()).toContainText('Entró a la logística');
    expect(lineas).toHaveLength(1);

    // La segunda tarjeta no pide su línea hasta abrirla; cerrada dice cuándo fue su último movimiento.
    const segunda = page.getByRole('article', { name: 'Matrícula inicial · Trámite FLIT-DEMO-3' });
    const acordeon = segunda.getByRole('button', { name: /Línea de tiempo/ });
    await expect(acordeon).toHaveAttribute('aria-expanded', 'false');
    await expect(acordeon).toContainText('Último movimiento:');
    await acordeon.click();
    await expect.poll(() => lineas.length).toBe(2);

    // Actas (con «Ver acta» y «PDF») y viajes (sin costo).
    await tarjeta.getByRole('button', { name: /^Actas/ }).click();
    await expect(tarjeta.getByRole('region', { name: 'Actas del trámite FLIT-DEMO-9' })).toContainText('Organismo');
    await expect(tarjeta.getByRole('button', { name: 'Ver acta (Organismo)' })).toBeVisible();
    await tarjeta.getByRole('button', { name: /^Viajes/ }).click();
    const viajes = tarjeta.getByRole('region', { name: 'Viajes del trámite FLIT-DEMO-9' });
    await expect(viajes).toContainText('Secretaría de Movilidad de Manizales → FLIT');
    await expect(viajes).not.toContainText('$');

    // «Limpiar búsqueda» vuelve al campo vacío.
    await page.getByRole('button', { name: 'Limpiar búsqueda' }).first().click();
    await expect(page.getByLabel('Placa', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Placa', { exact: true })).toBeFocused();
  });

  test('la línea de tiempo con los hitos de la API real: nombres en null sin huecos, cierre histórico y su reapertura', async ({ page }) => {
    await entrar(page, OPERACIONES, { ruta: '/flito/logistica/historial' });
    // Sin `actas.listar` ni la función de viajes, el API manda `actas` y `viajes` en null: sus secciones no se pintan.
    await mockHistorial(page, () => ({ status: 200, body: respuesta([{ ...TRAMITE, actas: null, viajes: null }]) }));
    const conNulos: LineaTiempoLogistica = { documentoId: 'doc-h1', tramiteId: 'tr-h1', hitos: [
      { id: 'c1:reabierto', tipo: 'cierre_historico_revertido', fecha: '2026-12-11T20:00:00.000Z', actorNombre: 'ANA DEMO PRUEBA',
        destino: null, motivo: 'Revisión de la depuración', estadoNuevo: 'cierre_historico_revertido',
        clase: 'cierre_historico_revertido', documentos: [], contexto: {} },
      { id: 'c1', tipo: 'cierre_historico', fecha: '2026-12-11T10:00:00.000Z', actorNombre: null, destino: null,
        motivo: 'Depuración', estadoNuevo: 'cierre_historico', clase: 'cierre_historico', documentos: [], contexto: {} },
      // Quien marcó es de otro proveedor (null): queda la parte del mensajero.
      { id: 'n1:no_llego', tipo: null, fecha: '2026-12-10T16:00:00.000Z', actorNombre: null, destino: null, motivo: 'No venía',
        estadoNuevo: 'no_llego', clase: 'no_llego', documentos: [{ clave: 'placa', nombre: 'Placa' }], contexto: { mensajeroNombre: 'Andrés Demo' } },
      // Ni quien marcó ni el mensajero: solo el título.
      { id: 'n2:no_llego', tipo: null, fecha: '2026-12-10T15:00:00.000Z', actorNombre: null, destino: null, motivo: 'No venía',
        estadoNuevo: 'no_llego', clase: 'no_llego', documentos: [{ clave: 'licencia_transito', nombre: 'Licencia de tránsito' }], contexto: { mensajeroNombre: null } },
      { id: 'tr-h1:entrada', tipo: null, fecha: '2026-12-01T15:00:00.000Z', actorNombre: null, destino: null, motivo: null,
        estadoNuevo: 'entrada', clase: 'entrada', documentos: [{ clave: 'licencia_transito', nombre: 'Licencia de tránsito' }], contexto: {} },
      // Quien marcó, sí; el mensajero en null: «Lo marcó Laura Demo.», sin la parte del mensajero ni un hueco.
      { id: 'n3:no_llego', tipo: null, fecha: '2026-11-30T15:00:00.000Z', actorNombre: 'Laura Demo', destino: null, motivo: 'No venía',
        estadoNuevo: 'no_llego', clase: 'no_llego', documentos: [{ clave: 'placa', nombre: 'Placa' }], contexto: { mensajeroNombre: null } },
    ] } as LineaTiempoLogistica;
    await page.route(/\/api\/flito\/logistica\/tramites\/([^/]+)\/linea-tiempo$/, (r) => json(r, conNulos));
    await buscarPlaca(page, 'ZZA101');

    const items = page.getByRole('list', { name: 'Línea de tiempo, del más reciente al más antiguo' }).getByRole('listitem');
    await expect(items).toHaveCount(6);
    await expect(items.nth(0)).toContainText('Se reabrió el cierre de la depuración');
    await expect(items.nth(0)).toContainText('Motivo: «Revisión de la depuración». Lo reabrió ANA DEMO PRUEBA.');
    await expect(items.nth(1)).toContainText('Cierre histórico');
    await expect(items.nth(1)).toContainText('Salió de los pendientes en la depuración inicial de la logística');
    await expect(items.nth(2)).toContainText('No llegó a FLIT');
    await expect(items.nth(2)).toContainText('Al recibir lo de Andrés Demo.');
    await expect(items.nth(2)).not.toContainText('Lo marcó');
    await expect(items.nth(2)).toContainText('Placa');
    await expect(items.nth(3)).toContainText('No llegó a FLIT');
    await expect(items.nth(3)).not.toContainText('Lo marcó');
    await expect(items.nth(3)).not.toContainText('al recibir');
    await expect(items.nth(4)).toContainText('Trámite entregado o aprobado.');
    await expect(items.nth(5)).toContainText('No llegó a FLIT');
    await expect(items.nth(5)).toContainText('Lo marcó Laura Demo.');
    await expect(items.nth(5)).not.toContainText('al recibir');
    // Nada de «null» ni dobles espacios en el texto pintado.
    await expect(items.filter({ hasText: /null|undefined| {2}/ })).toHaveCount(0);
    const tarjeta = page.getByRole('article', { name: 'Traspaso · Trámite FLIT-DEMO-9' });
    await expect(tarjeta.getByRole('button', { name: /^Actas/ })).toHaveCount(0);
    await expect(tarjeta.getByRole('button', { name: /^Viajes/ })).toHaveCount(0);
  });

  test('cargando, vacío, error con reintento, límite (429) y placa inválida del servidor (400)', async ({ page }) => {
    await entrar(page, OPERACIONES, { ruta: '/flito/logistica/historial' });
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((r) => { soltar = r; });
    const respuestas: Array<{ status: number; body: unknown }> = [
      { status: 200, body: respuesta([]) },
      { status: 500, body: { error: 'boom' } },
      { status: 200, body: respuesta([]) },
      { status: 429, body: { error: 'Demasiadas' } },
      { status: 400, body: { error: 'Placa inválida' } },
      // La tanda 2 del servidor aún no llegó a este ambiente: el error genérico, nunca el crudo.
      { status: 501, body: { error: 'No implementado' } },
    ];
    let n = 0;
    await page.route(/\/api\/flito\/logistica\/historial\/buscar$/, async (r) => {
      n += 1;
      if (n === 1) await espera;
      const { status, body } = respuestas[n - 1];
      return json(r, body, status);
    });

    await buscarPlaca(page, 'ZZA101');
    await expect(page.getByRole('status', { name: 'Buscando la placa…' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buscando…' })).toBeVisible();
    soltar();
    await expect(page.getByText('No encontramos trámites de ZZA 101 en la logística.')).toBeVisible();
    await expect(page.getByText('Revise la placa. Aquí aparecen los trámites aprobados de compañías con logística y los agregados a la cuenta.')).toBeVisible();

    await buscarPlaca(page, 'ZZB202');
    await expect(page.getByText('No pudimos buscar la placa. Revise la conexión e intente de nuevo.')).toBeVisible();
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('No encontramos trámites de ZZB 202 en la logística.')).toBeVisible();

    await buscarPlaca(page, 'ZZC303');
    await expect(page.getByText('Hizo muchas búsquedas seguidas. Espere un minuto e intente de nuevo.')).toBeVisible();

    await buscarPlaca(page, 'ZZD404');
    await expect(page.getByRole('alert').filter({ hasText: 'Revise la placa: use de 5 a 7 letras y números.' })).toBeVisible();

    await buscarPlaca(page, 'ZZE505');
    await expect(page.getByText('No pudimos buscar la placa. Revise la conexión e intente de nuevo.')).toBeVisible();
    await expect(page.getByText('No implementado')).toHaveCount(0);
  });

  test('la línea de tiempo: cargando, error con reintento y sin movimientos', async ({ page }) => {
    await entrar(page, OPERACIONES, { ruta: '/flito/logistica/historial' });
    await mockHistorial(page, () => ({ status: 200, body: respuesta([TRAMITE]) }));
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((r) => { soltar = r; });
    let n = 0;
    await page.route(/\/api\/flito\/logistica\/tramites\/[^/]+\/linea-tiempo$/, async (r) => {
      n += 1;
      if (n === 1) { await espera; return json(r, { error: 'boom' }, 500); }
      return json(r, { documentoId: 'doc-h1', tramiteId: 'tr-h1', hitos: [] });
    });
    await buscarPlaca(page, 'ZZA101');
    const tarjeta = page.getByRole('article', { name: 'Traspaso · Trámite FLIT-DEMO-9' });
    await expect(tarjeta.getByRole('status', { name: 'Cargando la línea de tiempo…' })).toBeVisible();
    soltar();
    await expect(tarjeta.getByText('No pudimos cargar la línea de tiempo.')).toBeVisible();
    await tarjeta.getByRole('button', { name: 'Reintentar' }).click();
    await expect(tarjeta.getByText('Todavía no tiene movimientos en la logística.')).toBeVisible();
  });

  test('«Historial» desde una fila de «Todos los trámites aprobados» busca esa placa', async ({ page }) => {
    await entrar(page, OPERACIONES, { ruta: '/flito/logistica/historial' });
    const espia = await mockHistorial(page, () => ({ status: 200, body: respuesta([TRAMITE]) }));
    await page.route(/\/api\/flito\/logistica\/tramites\/[^/]+\/linea-tiempo$/, (r) => json(r, LINEA));
    await page.route(/\/api\/flito\/logistica\/buscar$/, (r) => json(r, {
      items: [{
        tramiteId: 'tr-h1', idFlit: 'FLIT-DEMO-9', placa: 'ZZA101', vin: 'VINDEMO0000000009', companiaId: 901, companiaNombre: 'Concesionario Demo Norte',
        companiaNit: '900111', organismoCodigo: '17001', organismoNombre: 'Secretaría de Movilidad de Manizales', docId: 'doc-h1', estado: 'recogido',
        estadoLabel: 'Registrada', estadoSimple: 'registrada', estadoSimpleLabel: 'Registrada', numeroLicencia: '100381', numeroLt: 'LT-9',
        actaId: null, motivo: null, actualizadoEn: null, vigenciaTramite: 'vigente',
      }],
      total: 1, page: 1, pageSize: 50,
    }));
    const tabla = page.getByTestId('todos-los-tramites');
    await expect(tabla).toHaveAttribute('aria-expanded', 'false');
    await tabla.click();
    await page.getByRole('button', { name: 'Historial de ZZA101' }).click();
    await expect(page.getByRole('heading', { name: '1 trámite en la logística' })).toBeFocused();
    expect(espia.cuerpos).toEqual([{ placa: 'ZZA101' }]);
  });
});

test.describe('Épica #15021 · licencias pendientes en «Hoy»', () => {
  test('la tarjeta de «Hoy» abre la sub-vista; «Hoy» sigue marcada y «Volver a Hoy» regresa', async ({ page }) => {
    await entrar(page, OPERACIONES, { ltPendientes: 2 });
    await expect(page).toHaveURL(/\/hoy$/);
    // Sin nada que recoger, la tarjeta sigue a mano.
    await expect(page.getByText('No hay documentos por recoger.')).toBeVisible();
    await page.getByRole('button', { name: 'Ver licencias pendientes' }).click();
    await expect(page).toHaveURL(/\/hoy\/licencias-pendientes$/);
    await expect(page.getByRole('heading', { name: 'Licencias pendientes de trámite · 2', level: 2 })).toBeVisible();
    await expect(enlaceEtapa(page, 'hoy')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('row', { name: /ZZL101/ })).toBeVisible();
    await page.getByRole('link', { name: 'Volver a Hoy' }).click();
    await expect(page).toHaveURL(/\/hoy$/);
  });

  test('quien solo resuelve licencias (sin la recogida) entra directo a la bandeja, sin «Volver»', async ({ page }) => {
    await entrar(page, [...BASE_SIN_LOGISTICA, 'logistica.documento.ver', 'logistica.actas.listar', LT], { ltPendientes: 1 });
    await expect(page).toHaveURL(/\/hoy\/licencias-pendientes$/);
    await expect(page.getByRole('heading', { name: 'Licencias pendientes de trámite · 1', level: 2 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver a Hoy' })).toHaveCount(0);
  });
});
