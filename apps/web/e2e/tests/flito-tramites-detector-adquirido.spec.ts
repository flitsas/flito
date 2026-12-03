// Épica #14596, bloque 3 · grupo «Detector RUNT» en la sección «Sincronización» de Gestión Trámites.
// Spec UX: `docs/ux/interruptor-detector-runt-slim.md`. Backend mockeado con `page.route` (sin API real):
// `GET /api/flito/sync/detector-adquirido`, `PUT …/interruptor`, `PUT …/hora`, más los mocks mínimos de
// FLIT 1/2 para que el resto del panel pinte.
//
// Los textos se escriben como literales a propósito: el spec vigila el copy que el usuario ve.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, FUNCIONES_POR_ROL } from '../helpers/auth';
import { cabeceraSincronizacion, expandirSincronizacion } from '../helpers/sincronizacion';

const RUTA_DETECTOR = /\/api\/flito\/sync\/detector-adquirido$/;
const RUTA_INTERRUPTOR = /\/api\/flito\/sync\/detector-adquirido\/interruptor$/;
const RUTA_HORA = /\/api\/flito\/sync\/detector-adquirido\/hora$/;
/** Texto crudo del API: nunca debe llegar a la pantalla. */
const CRUDO = 'ERROR-CRUDO-e2e-detector';

const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const hoyBogota = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

interface Corrida { dia: string; estado: 'en_curso' | 'completa' | 'parcial'; verificados: number; sinVerificar: number; proximoIntentoEn: string | null }
interface Detector { encendido: boolean; hora: string; actualizadoEn: string | null; actualizadoPor: string | null; ultimaCorrida: Corrida | null }

const detector = (extra: Partial<Detector> = {}): Detector => ({
  encendido: false, hora: '00:10', actualizadoEn: null, actualizadoPor: null, ultimaCorrida: null, ...extra,
});

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** Mocks del panel completo; devuelve un control con contadores y respuestas cambiables. */
async function mockear(page: Page, inicial: Detector = detector()) {
  const ctl = {
    det: inicial, getStatus: 200,
    putsInterruptor: [] as { encendido: boolean }[],
    putsHora: [] as { hora: string }[],
  };
  const hoy = new Date().toISOString();
  await page.route(/\/api\/flito\/tramites\/facetas/, (r) => json(r, 200, { estados: [], tramites: [], ciudades: [], transitos: [] }));
  await page.route(/\/api\/flito\/tramites\?/, (r) => json(r, 200, { items: [], total: 0, page: 1, pageSize: 50 }));
  await page.route(/\/api\/flito\/sync\/interruptores$/, (r) => json(r, 200, {
    fuentes: [
      { fuente: 'flit1', encendido: true, actualizadoEn: null, actualizadoPor: null },
      { fuente: 'flit2', encendido: true, actualizadoEn: null, actualizadoPor: null },
    ],
    maestroFlit2: true,
  }));
  await page.route(/\/api\/flito\/sync\/estado$/, (r) => json(r, 200, {
    habilitada: true, motivoDeshabilitada: null, ultimaSincronizacion: hace(10), hayTramites: true,
  }));
  await page.route(/\/api\/flito\/sync\/flit2\/estado$/, (r) => json(r, 200, {
    habilitada: true, motivoDeshabilitada: null, configurado: true, motivoSinConfigurar: null,
    ultimaExitosaEn: hace(3), ultimoIntentoEn: hace(3), atrasada: false, alerta: false, problema: null,
    piiEnmascarada: { tramites: 0, desde: null },
    automatica: { activa: true, intervaloMs: 300_000, proximaEn: hoy, enCurso: false, generadoEn: hoy },
  }));
  await page.route(/\/api\/flito\/sync\/flit1\/estado-lectura$/, (r) => json(r, 200, {
    ultimaLecturaBuenaEn: hace(1), proximaLecturaPrevistaEn: null, ultimoFallo: null,
  }));
  await page.route(RUTA_DETECTOR, (r) =>
    json(r, ctl.getStatus, ctl.getStatus === 200 ? ctl.det : { error: CRUDO }));
  await page.route(RUTA_INTERRUPTOR, (r) => {
    const cuerpo = r.request().postDataJSON() as { encendido: boolean };
    ctl.putsInterruptor.push(cuerpo);
    ctl.det = { ...ctl.det, encendido: cuerpo.encendido, actualizadoEn: new Date().toISOString(), actualizadoPor: 'Operaciones E2E' };
    return json(r, 200, ctl.det);
  });
  await page.route(RUTA_HORA, (r) => {
    const cuerpo = r.request().postDataJSON() as { hora: string };
    ctl.putsHora.push(cuerpo);
    ctl.det = { ...ctl.det, hora: cuerpo.hora, actualizadoEn: new Date().toISOString(), actualizadoPor: 'Operaciones E2E' };
    return json(r, 200, ctl.det);
  });
  return ctl;
}

async function abrir(page: Page) {
  await page.goto('/flito/tramites');
  await expandirSincronizacion(page);
}

const grupo = (page: Page) => page.getByTestId('grupo-detector-runt');
const sw = (page: Page) => page.getByRole('switch', { name: 'Detector RUNT de adquirido' });
const dialogo = (page: Page) => page.getByRole('dialog', { name: '¿Encender el detector RUNT?' });
const campoHora = (page: Page) => page.getByLabel('Hora de la corrida');
const botonGuardarHora = (page: Page) => page.getByRole('button', { name: 'Guardar hora', exact: true });

test.describe('Épica #14596 · bloque 3 · Detector RUNT en Sincronización', () => {
  test('admin, apagado: encender pide confirmación; Cancelar no llama al PUT y Encender sí', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page);
    await page.goto('/flito/tramites');
    await expect(cabeceraSincronizacion(page)).toBeVisible();
    await expect(page.getByTestId('resumen-detector')).toHaveText('Detector RUNT: Apagado');
    await expandirSincronizacion(page);

    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect(grupo(page).getByTestId('detector-corrida')).toHaveText('Aún no ha corrido.');

    await sw(page).click();
    await expect(dialogo(page)).toBeVisible();
    await expect(dialogo(page)).toContainText('Cada día a las 12:10 a. m. consultará el RUNT por los SOAT y derechos sin comprobante.');
    const cancelar = dialogo(page).getByRole('button', { name: 'Cancelar', exact: true });
    await expect(cancelar).toBeFocused();
    await cancelar.click();
    await expect(dialogo(page)).toHaveCount(0);
    expect(ctl.putsInterruptor).toHaveLength(0);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');

    await sw(page).click();
    await dialogo(page).getByRole('button', { name: 'Encender', exact: true }).click();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    expect(ctl.putsInterruptor).toEqual([{ encendido: true }]);
    await expect(grupo(page).getByTestId('estado-detector')).toHaveText('Encendido');
    await expect(page.getByText('Detector RUNT encendido. Corre cada día a las 12:10 a. m.', { exact: true })).toBeVisible();
    await expect(grupo(page).getByTestId('quien-cuando-detector')).toContainText('Encendido por Operaciones E2E hoy');
    await expect(page.getByTestId('resumen-detector')).toHaveText('Detector RUNT: Encendido');
  });

  test('apagar no pide confirmación', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, detector({ encendido: true, actualizadoEn: hace(60), actualizadoPor: 'Ana Pérez' }));
    await abrir(page);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    await sw(page).click();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect(dialogo(page)).toHaveCount(0);
    expect(ctl.putsInterruptor).toEqual([{ encendido: false }]);
    await expect(page.getByText('Detector RUNT apagado.', { exact: true })).toBeVisible();
  });

  test('hora: «Guardar hora» solo con cambio pendiente; fuera de rango avisa sin PUT; en rango guarda', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page);
    await abrir(page);

    await expect(campoHora(page)).toHaveValue('00:10');
    await expect(campoHora(page)).toHaveAttribute('min', '00:00');
    await expect(campoHora(page)).toHaveAttribute('max', '19:00');
    await expect(botonGuardarHora(page)).toHaveCount(0);
    await expect(grupo(page).getByTestId('detector-hora-ayuda')).toHaveText('Entre 12:00 a. m. y 7:00 p. m.');

    await campoHora(page).fill('06:00');
    await expect(botonGuardarHora(page)).toBeVisible();
    await campoHora(page).fill('00:10');
    await expect(botonGuardarHora(page)).toHaveCount(0);

    await campoHora(page).fill('20:30');
    await botonGuardarHora(page).click();
    await expect(campoHora(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(grupo(page).getByTestId('detector-hora-ayuda')).toHaveText('La hora debe estar entre 12:00 a. m. y 7:00 p. m.');
    expect(ctl.putsHora).toHaveLength(0);

    await campoHora(page).fill('06:00');
    await expect(campoHora(page)).not.toHaveAttribute('aria-invalid', 'true');
    await botonGuardarHora(page).click();
    await expect(page.getByText('Hora del detector: 6:00 a. m. Aplica desde la próxima corrida.', { exact: true })).toBeVisible();
    expect(ctl.putsHora).toEqual([{ hora: '06:00' }]);
    await expect(botonGuardarHora(page)).toHaveCount(0);
    await expect(campoHora(page)).toHaveValue('06:00');
  });

  test('corrida parcial con el detector encendido: línea y aviso role=status; apagado, sin aviso', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const corrida: Corrida = { dia: hoyBogota(), estado: 'parcial', verificados: 1200, sinVerificar: 125, proximoIntentoEn: null };
    const ctl = await mockear(page, detector({ encendido: true, ultimaCorrida: corrida }));
    await abrir(page);
    await expect(grupo(page).getByTestId('detector-corrida')).toHaveText('Última corrida: hoy · 1.200 revisados · 125 pendientes');
    const aviso = grupo(page).getByRole('status');
    await expect(aviso).toHaveText('125 quedaron sin respuesta del RUNT; se revisan de nuevo en la próxima corrida.');

    await sw(page).click();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    expect(ctl.putsInterruptor).toEqual([{ encendido: false }]);
    await expect(grupo(page).getByTestId('detector-aviso-parcial')).toHaveCount(0);
    await expect(grupo(page).getByTestId('detector-corrida')).toHaveText('Última corrida: hoy · 1.200 revisados · 125 pendientes');
  });

  test('error del GET: Reintentar en el grupo, FLIT 1/2 siguen visibles y nunca el texto crudo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page);
    ctl.getStatus = 500;
    await page.goto('/flito/tramites');
    await expect(page.getByTestId('resumen-detector')).toHaveText('Detector RUNT: estado no disponible');
    await expect(page.getByTestId('resumen-flit1')).toHaveText('FLIT 1: Encendida');
    await expandirSincronizacion(page);

    await expect(grupo(page).getByRole('alert')).toContainText('No se pudo consultar el detector.');
    await expect(page.getByTestId('grupo-flit1')).toBeVisible();
    await expect(page.getByTestId('grupo-flit2')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Recibir trámites de FLIT 1' })).toBeVisible();
    await expect(sw(page)).toHaveCount(0);
    await expect(campoHora(page)).toHaveCount(0);
    await expect(page.getByText(CRUDO)).toHaveCount(0);

    ctl.getStatus = 200;
    await grupo(page).getByRole('button', { name: 'Reintentar la consulta del detector RUNT' }).click();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect(grupo(page).getByRole('alert')).toHaveCount(0);
  });

  test('solo lectura (ver_estado sin configurar): estado y hora en texto, sin interruptor ni campo', async ({ page }) => {
    const sinConfigurar = FUNCIONES_POR_ROL.admin.filter((f) => f !== 'tramites.sincronizacion.configurar');
    expect(sinConfigurar).toContain('sync.sync.ver_estado');
    await loginAs(page, { ...OPERACIONES_USER, funciones: sinConfigurar });
    await mockear(page, detector({ actualizadoEn: hace(30), actualizadoPor: 'Ana Pérez' }));
    await abrir(page);

    await expect(grupo(page)).toBeVisible();
    await expect(grupo(page).getByTestId('estado-detector')).toHaveText('Detector RUNT: Apagado');
    await expect(grupo(page).getByText('Hora de la corrida: 12:10 a. m.')).toBeVisible();
    await expect(grupo(page).getByText('Solo un administrador puede cambiarlo.')).toBeVisible();
    await expect(sw(page)).toHaveCount(0);
    await expect(campoHora(page)).toHaveCount(0);
    await expect(grupo(page).getByTestId('quien-cuando-detector')).toHaveCount(0);
  });
});
