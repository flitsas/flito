// Épica #14596, bloques 3, 5 y 6 · grupo «Detector RUNT» en Administración › Procesos automáticos.
// Specs UX: `docs/ux/interruptor-detector-runt-slim.md` (b3), `docs/ux/flito-detector-runt-estado-corrida.md` (b5) y
// `docs/ux/flito-procesos-automaticos.md` (b6, D7: el panel se mudó TAL CUAL desde Trámites › Sincronización; los
// asertos de UI del panel son la regresión de esa mudanza).
// Backend mockeado con `page.route` (sin API real): `GET /api/flito/sync/detector-adquirido`, `PUT …/interruptor`,
// `PUT …/hora`, `POST …/reintento`, el GET de la vigencia SOAT (la otra tarjeta de la página) y los mocks mínimos de
// FLIT 1/2 para el caso negativo de Trámites.
// El refresco en vivo (cada 10 s) se acelera con `page.clock` en vez de esperar tiempo real.
//
// Los textos se escriben como literales a propósito: el spec vigila el copy que el usuario ve.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, FUNCIONES_POR_ROL } from '../helpers/auth';
import { cabeceraSincronizacion, expandirSincronizacion } from '../helpers/sincronizacion';

const PAGINA = '/admin/procesos-automaticos';
const VER = 'procesos_automaticos.corridas.ver';
const CONFIGURAR = 'procesos_automaticos.corridas.configurar';
/** Admin sin la función de configurar los procesos (solo lectura). */
const SIN_CONFIGURAR = FUNCIONES_POR_ROL.admin.filter((f) => f !== CONFIGURAR);

const RUTA_DETECTOR = /\/api\/flito\/sync\/detector-adquirido$/;
const RUTA_INTERRUPTOR = /\/api\/flito\/sync\/detector-adquirido\/interruptor$/;
const RUTA_HORA = /\/api\/flito\/sync\/detector-adquirido\/hora$/;
const RUTA_REINTENTO = /\/api\/flito\/sync\/detector-adquirido\/reintento$/;
const RUTA_VIGENCIA = /\/api\/flito\/sync\/vigencia-soat$/;
/** Texto crudo del API: nunca debe llegar a la pantalla. */
const CRUDO = 'ERROR-CRUDO-e2e-detector';

const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const hoyBogota = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

interface Conteos { procesados: number; adquiridos: number; sinRegistro: number; sinRespuesta: number }
interface Corrida {
  dia: string; estado: 'en_curso' | 'completa' | 'parcial'; verificados: number; sinVerificar: number; proximoIntentoEn: string | null;
  ejecutando: boolean; intentoEnEjecucion: { tipo: 'corrida' | 'reintento_automatico' | 'reintento_manual'; inicio: string } | null;
  conteos: Conteos | null; universo: number | null; falloInterno: boolean; reintentoManualDisponible: boolean;
  /** Bloque 6b: SOAT solicitados y derechos aprobados del último intento; `null` en corridas anteriores al cambio. */
  desglose: { soat: number; derechos: number } | null;
}
interface Detector { encendido: boolean; hora: string; actualizadoEn: string | null; actualizadoPor: string | null; ultimaCorrida: Corrida | null }

const detector = (extra: Partial<Detector> = {}): Detector => ({
  encendido: false, hora: '00:10', actualizadoEn: null, actualizadoPor: null, ultimaCorrida: null, ...extra,
});

/** ISO de una hora de hoy en Bogotá (`'10:31'` → `…T10:31:00-05:00`). */
const aHoy = (hhmm: string) => `${hoyBogota()}T${hhmm}:00-05:00`;
const conteos = (procesados: number, adquiridos: number, sinRegistro: number, sinRespuesta: number): Conteos =>
  ({ procesados, adquiridos, sinRegistro, sinRespuesta });
const corrida = (extra: Partial<Corrida> = {}): Corrida => ({
  dia: hoyBogota(), estado: 'completa', verificados: 0, sinVerificar: 0, proximoIntentoEn: null,
  ejecutando: false, intentoEnEjecucion: null, conteos: conteos(0, 0, 0, 0), universo: null,
  falloInterno: false, reintentoManualDisponible: false, desglose: null, ...extra,
});
/** (d) corrida programada en ejecución: 420 de 1.325. */
const enEjecucion = (extra: Partial<Corrida> = {}) => corrida({
  estado: 'en_curso', ejecutando: true, intentoEnEjecucion: { tipo: 'corrida', inicio: aHoy('00:10') },
  conteos: conteos(420, 12, 401, 7), universo: 1325, ...extra,
});
/** (f) el RUNT no respondió por 125, reintento automático a las 10:31 a. m., reintento manual disponible. */
const runtSinRespuesta = (extra: Partial<Corrida> = {}) => corrida({
  estado: 'en_curso', proximoIntentoEn: aHoy('10:31'), conteos: conteos(1325, 37, 1163, 125),
  reintentoManualDisponible: true, desglose: { soat: 94, derechos: 1231 }, ...extra,
});

/**
 * Las horas de reintento de los mocks (10:31, 11:31 de hoy) tienen que ser FUTURAS: desde el bloque 6 (D4) una hora
 * vencida se lee «en los próximos minutos». Se fija el reloj del navegador a las 9:00 de hoy en Bogotá.
 */
const antesDeLasDiez = (page: Page) => page.clock.setFixedTime(new Date(aHoy('09:00')));

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** Mocks del panel completo; devuelve un control con contadores y respuestas cambiables. */
async function mockear(page: Page, inicial: Detector = detector()) {
  const ctl = {
    det: inicial, getStatus: 200,
    putsInterruptor: [] as { encendido: boolean }[],
    putsHora: [] as { hora: string }[],
    gets: 0,
    postsReintento: [] as unknown[],
    reintento: { status: 200, body: null as unknown },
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
  await page.route(RUTA_VIGENCIA, (r) => json(r, 200, {
    encendido: false, hora: '00:10', actualizadoEn: null, actualizadoPor: null, ultimaCorrida: null,
  }));
  await page.route(RUTA_DETECTOR, (r) => {
    ctl.gets += 1;
    return json(r, ctl.getStatus, ctl.getStatus === 200 ? ctl.det : { error: CRUDO });
  });
  await page.route(RUTA_REINTENTO, (r) => {
    ctl.postsReintento.push(r.request().postDataJSON());
    return json(r, ctl.reintento.status, ctl.reintento.body ?? { error: CRUDO });
  });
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
  await page.goto(PAGINA);
  await expect(page.getByRole('heading', { level: 1, name: 'Procesos automáticos' })).toBeVisible();
}

const grupo = (page: Page) => page.getByTestId('grupo-detector-runt');
const sw = (page: Page) => page.getByRole('switch', { name: 'Detector RUNT de adquirido' });
const dialogo = (page: Page) => page.getByRole('dialog', { name: '¿Encender el detector RUNT?' });
const campoHora = (page: Page) => grupo(page).getByLabel('Hora de la corrida');
const botonGuardarHora = (page: Page) => grupo(page).getByRole('button', { name: 'Guardar hora', exact: true });

test.describe('Épica #14596 · bloque 3 · Detector RUNT en Procesos automáticos', () => {
  test('admin, apagado: encender pide confirmación; Cancelar no llama al PUT y Encender sí', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page);
    await abrir(page);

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

  test('corrida completa: titular, cuatro conteos en un <dl> y sin aviso; el bloque va encima de la hora', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, detector({ encendido: true, ultimaCorrida: corrida({ conteos: conteos(1325, 37, 1288, 0) }) }));
    await abrir(page);
    await expect(grupo(page).getByTestId('detector-corrida')).toHaveText('Última corrida: hoy · completa');
    await expect(grupo(page).getByTestId('conteo-procesados')).toHaveText('1.325');
    await expect(grupo(page).getByTestId('conteo-adquiridos')).toHaveText('37');
    await expect(grupo(page).getByTestId('conteo-sin-registro')).toHaveText('1.288');
    await expect(grupo(page).getByTestId('conteo-sin-respuesta')).toHaveText('0');
    await expect(grupo(page).locator('dt')).toHaveText(['Procesados', 'Marcados como adquiridos', 'Sin registro en el RUNT', 'El RUNT no respondió']);
    await expect(grupo(page).locator('.kit-alerta')).toHaveCount(0);
    const yCorrida = (await grupo(page).getByTestId('detector-corrida').boundingBox())?.y ?? 0;
    const yHora = (await campoHora(page).boundingBox())?.y ?? 0;
    expect(yCorrida).toBeLessThan(yHora);
  });

  test('error del GET: Reintentar en la tarjeta, la vigencia sigue pintando y nunca el texto crudo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page);
    ctl.getStatus = 500;
    await abrir(page);

    await expect(grupo(page).getByRole('alert')).toContainText('No se pudo consultar el detector.');
    await expect(page.getByTestId('grupo-vigencia-soat')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Verificación de vigencia SOAT' })).toBeVisible();
    await expect(sw(page)).toHaveCount(0);
    await expect(campoHora(page)).toHaveCount(0);
    await expect(page.getByText(CRUDO)).toHaveCount(0);

    ctl.getStatus = 200;
    await grupo(page).getByRole('button', { name: 'Reintentar la consulta del detector RUNT' }).click();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect(grupo(page).getByRole('alert')).toHaveCount(0);
  });

  test('solo lectura (ver sin configurar): estado y hora en texto, sin interruptor ni campo', async ({ page }) => {
    expect(SIN_CONFIGURAR).toContain(VER);
    await loginAs(page, { ...OPERACIONES_USER, funciones: SIN_CONFIGURAR });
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

// ── Bloque 5 · estado de la corrida ──────────────────────────────────────────────────────────────

const pastilla = (page: Page) => grupo(page).getByTestId('detector-pastilla');
const botonReintentarAhora = (page: Page) => grupo(page).getByRole('button', { name: 'Reintentar ahora', exact: true });
const dialogoReintento = (page: Page) => page.getByRole('dialog', { name: '¿Reintentar los vehículos sin respuesta?' });

test.describe('Épica #14596 · bloque 5 · estado de la corrida del detector', () => {
  test('(d) en ejecución: pastilla, conteos que se refrescan cada 10 s y el refresco para al terminar', async ({ page }) => {
    await page.clock.install();
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, detector({ encendido: true, ultimaCorrida: enEjecucion() }));
    await abrir(page);

    await expect(pastilla(page)).toContainText('Corrida de hoy en ejecución…');
    await expect(pastilla(page).getByRole('status')).toContainText('Corrida del detector RUNT en ejecución.');
    await expect(grupo(page).getByTestId('conteo-procesados')).toHaveText('420 de 1.325');
    await expect(grupo(page).getByTestId('detector-corrida-linea')).toHaveText('Empezó a las 12:10 a. m. · el avance se actualiza solo.');
    await expect(grupo(page).locator('.kit-alerta')).toHaveCount(0);
    await expect(botonReintentarAhora(page)).toHaveCount(0);

    ctl.det = { ...ctl.det, ultimaCorrida: enEjecucion({ conteos: conteos(800, 20, 760, 20) }) };
    await page.clock.runFor(10_000);
    await expect(grupo(page).getByTestId('conteo-procesados')).toHaveText('800 de 1.325');

    ctl.det = { ...ctl.det, ultimaCorrida: corrida({ conteos: conteos(1325, 37, 1288, 0) }) };
    await page.clock.runFor(10_000);
    await expect(pastilla(page)).toHaveCount(0);
    await expect(grupo(page).getByTestId('detector-corrida')).toHaveText('Última corrida: hoy · completa');
    await expect(grupo(page).getByTestId('detector-anuncio-fin')).toHaveText('Terminó la corrida del detector RUNT.');

    const lecturas = ctl.gets;
    await page.clock.runFor(30_000);
    expect(ctl.gets).toBe(lecturas);
  });

  test('(d) refresco con 3 fallos seguidos: conserva los datos, pastilla sin actualizar y Reintentar lo reanuda', async ({ page }) => {
    await page.clock.install();
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, detector({ encendido: true, ultimaCorrida: enEjecucion() }));
    await abrir(page);
    await expect(grupo(page).getByTestId('conteo-procesados')).toHaveText('420 de 1.325');

    ctl.getStatus = 500;
    // Cada tic espera a que su lectura vuelva: una lectura en vuelo hace que el tic siguiente se salte (`enVuelo`).
    for (let k = 0; k < 3; k += 1) {
      const antes = ctl.gets;
      await page.clock.runFor(10_000);
      await expect.poll(() => ctl.gets).toBe(antes + 1);
      await page.waitForTimeout(50);
    }
    await expect(grupo(page).getByTestId('detector-error-refresco')).toContainText('No se pudo actualizar el avance.');
    await expect(pastilla(page)).toContainText('Corrida de hoy en ejecución (avance sin actualizar)');
    await expect(grupo(page).getByTestId('conteo-procesados')).toHaveText('420 de 1.325');
    await expect(page.getByText(CRUDO)).toHaveCount(0);

    ctl.getStatus = 200;
    ctl.det = { ...ctl.det, ultimaCorrida: enEjecucion({ conteos: conteos(900, 30, 850, 20) }) };
    await grupo(page).getByRole('button', { name: 'Reintentar la actualización del detector RUNT' }).click();
    await expect(grupo(page).getByTestId('detector-error-refresco')).toHaveCount(0);
    await expect(grupo(page).getByTestId('conteo-procesados')).toHaveText('900 de 1.325');
    await expect(pastilla(page)).toContainText('Corrida de hoy en ejecución…');
  });

  test('(f) ámbar + «Reintentar ahora»: Esc no envía; confirmar → 200, toast y pastilla del reintento manual', async ({ page }) => {
    await antesDeLasDiez(page);
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, detector({ encendido: true, ultimaCorrida: runtSinRespuesta() }));
    await abrir(page);

    await expect(grupo(page).getByTestId('detector-corrida')).toHaveText('Corrida de hoy · esperando nuevo intento');
    const aviso = grupo(page).getByTestId('detector-aviso-warn');
    await expect(aviso).toHaveAttribute('role', 'status');
    await expect(aviso).toContainText('El RUNT no respondió por 125 vehículos.');
    await expect(aviso).toContainText('Nuevo intento automático a las 10:31 a. m.');
    await expect(grupo(page)).not.toContainText('pendientes');

    await botonReintentarAhora(page).click();
    await expect(dialogoReintento(page)).toContainText('Se consultará otra vez el RUNT solo por los 125 vehículos que no tuvieron respuesta hoy.');
    await expect(dialogoReintento(page)).toContainText('El intento automático a las 10:31 a. m. sigue programado.');
    await expect(dialogoReintento(page).getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialogoReintento(page)).toHaveCount(0);
    expect(ctl.postsReintento).toHaveLength(0);

    ctl.reintento = {
      status: 200,
      body: { ...ctl.det, ultimaCorrida: runtSinRespuesta({ ejecutando: true, reintentoManualDisponible: false,
        intentoEnEjecucion: { tipo: 'reintento_manual', inicio: aHoy('10:42') } }) },
    };
    await botonReintentarAhora(page).click();
    await dialogoReintento(page).getByRole('button', { name: 'Reintentar ahora', exact: true }).click();
    await expect(page.getByText('Reintento en marcha para 125 vehículos.', { exact: true })).toBeVisible();
    expect(ctl.postsReintento).toEqual([{}]);
    await expect(pastilla(page)).toContainText('Reintento manual en ejecución…');
    await expect(pastilla(page)).toBeFocused();
    await expect(grupo(page).getByTestId('detector-corrida-linea'))
      .toHaveText('Empezó a las 10:42 a. m. · consulta solo los vehículos sin respuesta del RUNT.');
    await expect(botonReintentarAhora(page)).toHaveCount(0);
  });

  test('(g) singular y 409 ya_en_ejecucion: toast con frase propia y el panel aplica el estado del 409', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, detector({
      encendido: true,
      ultimaCorrida: runtSinRespuesta({ estado: 'parcial', proximoIntentoEn: null, conteos: conteos(1325, 52, 1272, 1) }),
    }));
    await abrir(page);
    await expect(grupo(page).getByTestId('detector-corrida')).toHaveText('Última corrida: hoy · parcial');
    const aviso = grupo(page).getByTestId('detector-aviso-warn');
    await expect(aviso).toContainText('El RUNT no respondió por 1 vehículo.');
    await expect(aviso).toContainText('Ya se hicieron los reintentos automáticos de hoy; se revisan de nuevo en la próxima corrida.');

    ctl.reintento = {
      status: 409,
      body: { error: CRUDO, codigo: 'ya_en_ejecucion', estado: { ...ctl.det, ultimaCorrida: enEjecucion({
        intentoEnEjecucion: { tipo: 'reintento_automatico', inicio: aHoy('10:31') }, universo: null }) } },
    };
    await botonReintentarAhora(page).click();
    await expect(dialogoReintento(page)).toContainText('solo por el vehículo que no tuvo respuesta hoy.');
    await dialogoReintento(page).getByRole('button', { name: 'Reintentar ahora', exact: true }).click();
    await expect(page.getByText('Ya hay una corrida en ejecución; el panel muestra su avance.', { exact: true })).toBeVisible();
    await expect(pastilla(page)).toContainText('Reintento automático en ejecución…');
    await expect(page.getByText(CRUDO)).toHaveCount(0);
  });

  test('POST 500: toast «No se pudo iniciar el reintento.» sin el error crudo; el aviso sigue', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, detector({ encendido: true, ultimaCorrida: runtSinRespuesta() }));
    ctl.reintento = { status: 500, body: null };
    await abrir(page);
    await botonReintentarAhora(page).click();
    await dialogoReintento(page).getByRole('button', { name: 'Reintentar ahora', exact: true }).click();
    await expect(page.getByText('No se pudo iniciar el reintento.', { exact: true })).toBeVisible();
    await expect(page.getByText(CRUDO)).toHaveCount(0);
    await expect(botonReintentarAhora(page)).toBeEnabled();
  });

  test('(h) fallo interno: aviso rojo sin botón ni código', async ({ page }) => {
    await antesDeLasDiez(page);
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, detector({
      encendido: true,
      ultimaCorrida: corrida({ estado: 'en_curso', falloInterno: true, proximoIntentoEn: aHoy('11:31'), conteos: conteos(640, 18, 622, 0) }),
    }));
    await abrir(page);
    await expect(grupo(page).getByTestId('detector-corrida')).toHaveText('Última corrida: hoy · no terminó');
    const aviso = grupo(page).getByTestId('detector-aviso-danger');
    await expect(aviso).toHaveAttribute('role', 'status');
    await expect(aviso).toContainText('La corrida no terminó por un error interno.');
    await expect(aviso).toContainText('No es una falla del RUNT. Siguiente paso: avisar a soporte de FLITO.');
    await expect(aviso).toContainText('Nuevo intento automático a las 11:31 a. m.');
    await expect(botonReintentarAhora(page)).toHaveCount(0);
  });

  test('(b) apagado con el día abierto: aviso azul, sin hora de nuevo intento y sin «Reintentar ahora» (H5)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    // Aunque el servidor dejara una hora de reintento, la UI no la anuncia con el detector apagado.
    await mockear(page, detector({ encendido: false, ultimaCorrida: runtSinRespuesta({ reintentoManualDisponible: false }) }));
    await abrir(page);
    await expect(grupo(page).getByTestId('detector-corrida')).toHaveText('Corrida de hoy · sin terminar');
    const aviso = grupo(page).getByTestId('detector-aviso-azul');
    await expect(aviso).toContainText('El detector está apagado: hoy no habrá más intentos.');
    await expect(aviso).toContainText('Los 125 vehículos sin respuesta del RUNT se revisan en la próxima corrida después de encenderlo.');
    await expect(grupo(page)).not.toContainText('Nuevo intento');
    await expect(botonReintentarAhora(page)).toHaveCount(0);
  });

  test('(i) solo lectura en (f): mismo aviso ámbar, sin botón y con «Un administrador puede reintentarlos ahora.»', async ({ page }) => {
    await antesDeLasDiez(page);
    await loginAs(page, { ...OPERACIONES_USER, funciones: SIN_CONFIGURAR });
    await mockear(page, detector({ encendido: true, ultimaCorrida: runtSinRespuesta() }));
    await abrir(page);
    const aviso = grupo(page).getByTestId('detector-aviso-warn');
    await expect(aviso).toContainText('El RUNT no respondió por 125 vehículos.');
    await expect(aviso).toContainText('Un administrador puede reintentarlos ahora.');
    await expect(botonReintentarAhora(page)).toHaveCount(0);
    await expect(grupo(page).getByTestId('conteo-procesados')).toHaveText('1.325');
  });
});

// ── Bloque 6 (D4 y D7) ───────────────────────────────────────────────────────────────────────────

test.describe('Épica #14596 · bloque 6 · el detector en Administración › Procesos automáticos', () => {
  test('página: miga, título, subtítulo, descripción nueva, h2 por tarjeta y detector arriba de la vigencia', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, detector({ encendido: true, hora: '02:00', ultimaCorrida: corrida({ conteos: conteos(1325, 37, 1288, 0) }) }));
    await abrir(page);
    await expect(page.getByText('Lo que FLITO hace solo cada día en este ambiente: si está encendido, a qué hora corre y cómo terminó la última corrida.', { exact: true })).toBeVisible();
    await expect(grupo(page).getByTestId('descripcion-detector')).toHaveText(
      'Una vez al día revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen comprobante cargado, y marca los que el RUNT ya muestra como adquiridos.');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Detector RUNT', 'Vigencia SOAT']);
    await expect(grupo(page)).toHaveAttribute('aria-labelledby', 'detector-titulo');
    const yDetector = (await grupo(page).boundingBox())?.y ?? 0;
    const yVigencia = (await page.getByTestId('grupo-vigencia-soat').boundingBox())?.y ?? 0;
    expect(yDetector).toBeLessThan(yVigencia);
  });

  test('Trámites › Sincronización ya no muestra el detector: ni grupo ni entrada en el resumen', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, detector({ encendido: true }));
    await page.goto('/flito/tramites');
    await expect(cabeceraSincronizacion(page)).toBeVisible();
    await expect(page.getByTestId('resumen-flit1')).toHaveText('FLIT 1: Encendida');
    await expect(page.getByTestId('resumen-flit2')).toHaveText('FLIT 2: Encendida');
    await expect(page.getByTestId('resumen-detector')).toHaveCount(0);
    await expandirSincronizacion(page);
    await expect(page.getByTestId('grupo-flit1')).toBeVisible();
    await expect(page.getByTestId('grupo-flit2')).toBeVisible();
    await expect(page.getByTestId('grupo-detector-runt')).toHaveCount(0);
    await expect(page.getByTestId('seccion-sincronizacion')).not.toContainText('Detector RUNT');
    await expect(page.getByTestId('seccion-sincronizacion')).not.toContainText('Vigencia SOAT');
    expect(ctl.gets).toBe(0);
  });

  test('sin la función de ver: las dos tarjetas dicen que su rol no puede consultarlas, sin Reintentar ni GET', async ({ page }) => {
    await loginAs(page, { ...OPERACIONES_USER, funciones: FUNCIONES_POR_ROL.admin.filter((f) => f !== VER && f !== CONFIGURAR) });
    const ctl = await mockear(page);
    await abrir(page);
    const texto = 'Su rol no puede consultar este proceso. Pídale a un administrador el permiso en Roles y permisos.';
    await expect(grupo(page).getByTestId('error-detector-sin-permiso')).toHaveText(texto);
    await expect(grupo(page).getByTestId('error-detector-sin-permiso')).toHaveAttribute('role', 'status');
    await expect(page.getByTestId('grupo-vigencia-soat').getByTestId('error-vigencia-sin-permiso')).toHaveText(texto);
    await expect(page.getByRole('button', { name: /Reintentar/ })).toHaveCount(0);
    await expect(sw(page)).toHaveCount(0);
    expect(ctl.gets).toBe(0);
  });

  test('GET 403 (permiso revocado en el servidor): estado de tarjeta sin Reintentar; la vigencia pinta normal', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page);
    ctl.getStatus = 403;
    await abrir(page);
    await expect(grupo(page).getByTestId('error-detector-sin-permiso')).toBeVisible();
    await expect(grupo(page).getByRole('button', { name: 'Reintentar la consulta del detector RUNT' })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'Verificación de vigencia SOAT' })).toBeVisible();
    await expect(page.getByText(CRUDO)).toHaveCount(0);
  });

  test('solo lectura: con `tramites.sincronizacion.configurar` pero sin la de configurar procesos no hay controles', async ({ page }) => {
    expect(SIN_CONFIGURAR).toContain('tramites.sincronizacion.configurar');
    await loginAs(page, { ...OPERACIONES_USER, funciones: SIN_CONFIGURAR });
    await mockear(page, detector({ encendido: true, ultimaCorrida: runtSinRespuesta() }));
    await abrir(page);
    await expect(grupo(page).getByTestId('estado-detector')).toHaveText('Detector RUNT: Encendido');
    await expect(sw(page)).toHaveCount(0);
    await expect(campoHora(page)).toHaveCount(0);
    await expect(botonReintentarAhora(page)).toHaveCount(0);
    await expect(page.getByRole('switch')).toHaveCount(0);
  });

  test('D4: un próximo intento vencido se dice «en los próximos minutos», nunca la hora vencida', async ({ page }) => {
    await antesDeLasDiez(page);
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, detector({ encendido: true, ultimaCorrida: runtSinRespuesta({ proximoIntentoEn: aHoy('08:31') }) }));
    await abrir(page);
    const aviso = grupo(page).getByTestId('detector-aviso-warn');
    await expect(aviso).toContainText('Nuevo intento automático en los próximos minutos.');
    await expect(aviso).not.toContainText('8:31');
    await botonReintentarAhora(page).click();
    await expect(dialogoReintento(page)).toContainText('El intento automático de los próximos minutos sigue programado.');
  });
});

test.describe('Épica #14596 · bloque 6b · desglose del último intento del detector', () => {
  test('con desglose: la línea va debajo de los conteos, con miles es-CO y en plural', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, detector({ encendido: true, ultimaCorrida: corrida({
      conteos: conteos(2426, 37, 2389, 0), desglose: { soat: 94, derechos: 2332 } }) }));
    await abrir(page);
    const linea = grupo(page).getByTestId('detector-corrida-desglose');
    await expect(linea).toHaveText('Último intento: 94 SOAT solicitados y 2.332 derechos aprobados.');
    const yConteos = (await grupo(page).getByTestId('conteo-procesados').boundingBox())?.y ?? 0;
    const yLinea = (await linea.boundingBox())?.y ?? 0;
    expect(yLinea).toBeGreaterThan(yConteos);
  });

  test('singular: «1 SOAT solicitado» y «1 derecho aprobado»; también mientras el intento está en ejecución', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, detector({ encendido: true, ultimaCorrida: enEjecucion({ desglose: { soat: 1, derechos: 1 } }) }));
    await abrir(page);
    await expect(grupo(page).getByTestId('detector-pastilla')).toBeVisible();
    await expect(grupo(page).getByTestId('detector-corrida-desglose'))
      .toHaveText('Último intento: 1 SOAT solicitado y 1 derecho aprobado.');
  });

  test('sin desglose (`null`, corridas anteriores al cambio): no se pinta la línea', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, detector({ encendido: true, ultimaCorrida: corrida({ conteos: conteos(1325, 37, 1288, 0) }) }));
    await abrir(page);
    await expect(grupo(page).getByTestId('conteo-procesados')).toHaveText('1.325');
    await expect(grupo(page).getByTestId('detector-corrida-desglose')).toHaveCount(0);
    await expect(grupo(page).getByText('Último intento:')).toHaveCount(0);
  });
});
