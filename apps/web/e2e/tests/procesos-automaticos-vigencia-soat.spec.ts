// Épica #14596, bloque 6 (D7) · grupo «Vigencia SOAT» en Administración › Procesos automáticos.
// Spec UX: `docs/ux/flito-vigencia-soat-interruptor.md` (estados a–h, diálogo, toasts, frase de coincidencia) dentro
// de la página `docs/ux/flito-procesos-automaticos.md`. Maqueta aprobada: `docs/ux/mockups/procesos-automaticos.html`.
// Backend mockeado con `page.route` (sin API real): `GET /api/flito/sync/vigencia-soat`, `PUT …/interruptor`,
// `PUT …/hora`, y el detector (la otra tarjeta) con su GET y el POST del reintento para el 409 `runt_ocupado`.
//
// Los textos se escriben como literales a propósito: el spec vigila el copy que el usuario ve.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, FUNCIONES_POR_ROL } from '../helpers/auth';

const PAGINA = '/admin/procesos-automaticos';
const RUTA_VIGENCIA = /\/api\/flito\/sync\/vigencia-soat$/;
const RUTA_VIG_INTERRUPTOR = /\/api\/flito\/sync\/vigencia-soat\/interruptor$/;
const RUTA_VIG_HORA = /\/api\/flito\/sync\/vigencia-soat\/hora$/;
const RUTA_DETECTOR = /\/api\/flito\/sync\/detector-adquirido$/;
const RUTA_REINTENTO = /\/api\/flito\/sync\/detector-adquirido\/reintento$/;
/** Texto crudo del API: nunca debe llegar a la pantalla. */
const CRUDO = 'ERROR-CRUDO-e2e-vigencia';
const SIN_CONFIGURAR = FUNCIONES_POR_ROL.admin.filter((f) => f !== 'procesos_automaticos.corridas.configurar');

const hoyBogota = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const aHoy = (hhmm: string) => `${hoyBogota()}T${hhmm}:00-05:00`;

interface CorridaVig { dia: string; estado: 'en_curso' | 'completa' | 'parcial'; verificados: number; sinRespuesta: number; proximoIntentoEn: string | null }
interface Proceso<C> { encendido: boolean; hora: string; actualizadoEn: string | null; actualizadoPor: string | null; ultimaCorrida: C | null }

const vigencia = (extra: Partial<Proceso<CorridaVig>> = {}): Proceso<CorridaVig> => ({
  encendido: false, hora: '00:10', actualizadoEn: null, actualizadoPor: null, ultimaCorrida: null, ...extra,
});
const corridaVig = (extra: Partial<CorridaVig> = {}): CorridaVig => ({
  dia: hoyBogota(), estado: 'completa', verificados: 2300, sinRespuesta: 0, proximoIntentoEn: null, ...extra,
});
/** Detector mínimo (la otra tarjeta): solo lo que la frase de coincidencia necesita. */
const detector = (extra: Partial<Proceso<unknown>> = {}): Proceso<unknown> => ({
  encendido: false, hora: '02:00', actualizadoEn: null, actualizadoPor: null, ultimaCorrida: null, ...extra,
});

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function mockear(page: Page, inicial = vigencia(), det = detector()) {
  const ctl = {
    vig: inicial, det, getStatus: 200, putStatus: 200,
    putsInterruptor: [] as { encendido: boolean }[],
    putsHora: [] as { hora: string }[],
    reintento: { status: 200, body: null as unknown },
  };
  await page.route(RUTA_DETECTOR, (r) => json(r, 200, ctl.det));
  await page.route(RUTA_REINTENTO, (r) => json(r, ctl.reintento.status, ctl.reintento.body ?? { error: CRUDO }));
  await page.route(RUTA_VIGENCIA, (r) => json(r, ctl.getStatus, ctl.getStatus === 200 ? ctl.vig : { error: CRUDO }));
  await page.route(RUTA_VIG_INTERRUPTOR, (r) => {
    const cuerpo = r.request().postDataJSON() as { encendido: boolean };
    ctl.putsInterruptor.push(cuerpo);
    if (ctl.putStatus !== 200) return json(r, ctl.putStatus, { error: CRUDO });
    ctl.vig = { ...ctl.vig, encendido: cuerpo.encendido, actualizadoEn: new Date().toISOString(), actualizadoPor: 'Operaciones E2E' };
    return json(r, 200, ctl.vig);
  });
  await page.route(RUTA_VIG_HORA, (r) => {
    const cuerpo = r.request().postDataJSON() as { hora: string };
    ctl.putsHora.push(cuerpo);
    ctl.vig = { ...ctl.vig, hora: cuerpo.hora, actualizadoEn: new Date().toISOString(), actualizadoPor: 'Operaciones E2E' };
    return json(r, 200, ctl.vig);
  });
  return ctl;
}

async function abrir(page: Page) {
  await page.goto(PAGINA);
  await expect(page.getByRole('heading', { level: 1, name: 'Procesos automáticos' })).toBeVisible();
}

const grupo = (page: Page) => page.getByTestId('grupo-vigencia-soat');
const sw = (page: Page) => page.getByRole('switch', { name: 'Verificación de vigencia SOAT' });
const dialogo = (page: Page) => page.getByRole('dialog', { name: '¿Encender la verificación de vigencia SOAT?' });
const campoHora = (page: Page) => grupo(page).getByLabel('Hora de la corrida');
const botonGuardarHora = (page: Page) => grupo(page).getByRole('button', { name: 'Guardar hora', exact: true });
const AVISO_ADMIN = 'La verificación está apagada: la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se actualiza. Enciéndala con el interruptor para que se verifique cada día.';
const COINCIDE_VIG = 'A esta hora también corre el detector RUNT: nunca consultan el RUNT a la vez, así que una espera a que la otra termine.';
const COINCIDE_DET = 'A esta hora también corre la verificación de vigencia SOAT: nunca consultan el RUNT a la vez, así que una espera a que la otra termine.';

test.describe('Épica #14596 · bloque 6 · Vigencia SOAT en Procesos automáticos', () => {
  test('(a) arranque apagada: «Aún no ha corrido.», aviso azul y sin quién/cuándo; encender pide confirmación', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page);
    await abrir(page);

    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect(grupo(page).getByTestId('estado-vigencia')).toHaveText('Apagada');
    await expect(grupo(page).getByTestId('vigencia-corrida')).toHaveText('Aún no ha corrido.');
    await expect(grupo(page).getByTestId('vigencia-motivo')).toHaveText(AVISO_ADMIN);
    await expect(grupo(page).getByTestId('vigencia-motivo')).toHaveAttribute('role', 'status');
    await expect(grupo(page).getByTestId('quien-cuando-vigencia')).toHaveCount(0);
    await expect(grupo(page).getByTestId('descripcion-vigencia')).toHaveText(
      'Una vez al día confirma en el RUNT que los SOAT con comprobante cargado siguen vigentes. Con eso se actualiza la vigencia que muestran la bandeja SOAT, su filtro, el Excel y la Torre.');

    // Diálogo de encendido: foco en Cancelar; Esc no envía nada.
    await sw(page).click();
    await expect(dialogo(page)).toContainText(
      'Cada día a las 12:10 a. m. consultará el RUNT por los SOAT con comprobante cargado para confirmar su vigencia. Son consultas reales desde este ambiente.');
    await expect(dialogo(page).getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialogo(page)).toHaveCount(0);
    expect(ctl.putsInterruptor).toHaveLength(0);
    await expect(sw(page)).toBeFocused();

    await sw(page).click();
    await dialogo(page).getByRole('button', { name: 'Encender', exact: true }).click();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    expect(ctl.putsInterruptor).toEqual([{ encendido: true }]);
    await expect(grupo(page).getByTestId('estado-vigencia')).toHaveText('Encendida');
    await expect(page.getByText('Vigencia SOAT encendida. Corre cada día a las 12:10 a. m.', { exact: true })).toBeVisible();
    await expect(grupo(page).getByTestId('vigencia-motivo')).toHaveCount(0);
    await expect(grupo(page).getByTestId('quien-cuando-vigencia')).toContainText('Encendida por Operaciones E2E hoy');
    await expect(grupo(page).getByTestId('vigencia-corrida')).toHaveText('Aún no ha corrido. La primera es a las 12:10 a. m.');

    // Apagar: sin diálogo, toast y vuelve el aviso.
    await sw(page).click();
    await expect(dialogo(page)).toHaveCount(0);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    expect(ctl.putsInterruptor).toEqual([{ encendido: true }, { encendido: false }]);
    await expect(page.getByText('Vigencia SOAT apagada.', { exact: true })).toBeVisible();
    await expect(grupo(page).getByTestId('vigencia-motivo')).toBeVisible();
  });

  test('(c) en curso: titular, dos conteos y «se reintentan solos»; singular con 1; sin pastilla ni «Reintentar ahora»', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, vigencia({ encendido: true, ultimaCorrida: corridaVig({ estado: 'en_curso', verificados: 2175, sinRespuesta: 125 }) }));
    await abrir(page);
    await expect(grupo(page).getByTestId('vigencia-corrida')).toHaveText('Corrida de hoy · en curso');
    await expect(grupo(page).locator('dt')).toHaveText(['Verificados', 'El RUNT no respondió']);
    await expect(grupo(page).getByTestId('conteo-vigencia-verificados')).toHaveText('2.175');
    await expect(grupo(page).getByTestId('conteo-vigencia-sin-respuesta')).toHaveText('125');
    await expect(grupo(page).getByTestId('vigencia-corrida-linea')).toHaveText('Los SOAT sin respuesta del RUNT se reintentan solos, cada hora.');
    await expect(grupo(page).locator('.kit-alerta')).toHaveCount(0);
    await expect(grupo(page).getByRole('button', { name: 'Reintentar ahora' })).toHaveCount(0);

    ctl.vig = vigencia({ encendido: true, ultimaCorrida: corridaVig({ estado: 'en_curso', verificados: 2299, sinRespuesta: 1 }) });
    await page.reload();
    await expect(grupo(page).getByTestId('vigencia-corrida-linea')).toHaveText('El SOAT sin respuesta del RUNT se reintenta solo, cada hora.');
  });

  test('(c) apagada con el día abierto: «sin terminar», aviso azul y nunca «se reintentan solos»', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, vigencia({ encendido: false, ultimaCorrida: corridaVig({ estado: 'en_curso', verificados: 2175, sinRespuesta: 125 }) }));
    await abrir(page);
    await expect(grupo(page).getByTestId('vigencia-corrida')).toHaveText('Corrida de hoy · sin terminar');
    await expect(grupo(page).getByTestId('vigencia-motivo')).toBeVisible();
    await expect(grupo(page)).not.toContainText('reintentan solos');
  });

  test('(d) parcial: titular, conteos y «se revisan de nuevo en la próxima corrida»', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, vigencia({ encendido: true, ultimaCorrida: corridaVig({ estado: 'parcial', verificados: 2275, sinRespuesta: 25 }) }));
    await abrir(page);
    await expect(grupo(page).getByTestId('vigencia-corrida')).toHaveText('Última corrida: hoy · parcial');
    await expect(grupo(page).getByTestId('conteo-vigencia-verificados')).toHaveText('2.275');
    await expect(grupo(page).getByTestId('conteo-vigencia-sin-respuesta')).toHaveText('25');
    await expect(grupo(page).getByTestId('vigencia-corrida-linea')).toHaveText('Los SOAT sin respuesta del RUNT se revisan de nuevo en la próxima corrida.');
    await expect(grupo(page).locator('.kit-alerta')).toHaveCount(0);
  });

  test('(g) solo lectura: sin interruptor, campo ni quién/cuándo; aviso «Pídale a un administrador…»', async ({ page }) => {
    await loginAs(page, { ...OPERACIONES_USER, funciones: SIN_CONFIGURAR });
    await mockear(page, vigencia({ actualizadoEn: new Date().toISOString(), actualizadoPor: 'Ana Pérez' }));
    await abrir(page);
    await expect(grupo(page).getByTestId('estado-vigencia')).toHaveText('Vigencia SOAT: Apagada');
    await expect(grupo(page).getByTestId('vigencia-motivo')).toHaveText(
      'La verificación está apagada en este ambiente: la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se actualiza. Pídale a un administrador que la encienda.');
    await expect(grupo(page).getByTestId('vigencia-hora-texto')).toHaveText('Hora de la corrida: 12:10 a. m.');
    await expect(grupo(page).getByText('Solo un administrador puede cambiarla.')).toBeVisible();
    await expect(sw(page)).toHaveCount(0);
    await expect(campoHora(page)).toHaveCount(0);
    await expect(grupo(page).getByTestId('quien-cuando-vigencia')).toHaveCount(0);
  });

  test('cargando: esqueleto y aria-busy en la tarjeta; la descripción ya está pintada', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page);
    let soltar: () => void = () => {};
    const espera = new Promise<void>((res) => { soltar = res; });
    await page.route(RUTA_VIGENCIA, async (r) => { await espera; return json(r, 200, ctl.vig); });
    await abrir(page);
    await expect(grupo(page)).toHaveAttribute('aria-busy', 'true');
    await expect(grupo(page).getByTestId('esqueleto-corrida-vigencia')).toBeVisible();
    await expect(grupo(page).getByTestId('esqueleto-switch-vigencia')).toBeVisible();
    await expect(grupo(page).getByTestId('descripcion-vigencia')).toBeVisible();
    await expect(page.getByTestId('grupo-detector-runt')).not.toHaveAttribute('aria-busy', 'true');
    soltar();
    await expect(grupo(page)).not.toHaveAttribute('aria-busy', 'true');
    await expect(sw(page)).toBeVisible();
  });

  test('error del GET: solo esta tarjeta lo dice con Reintentar; el detector pinta y nunca el texto crudo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page);
    ctl.getStatus = 500;
    await abrir(page);
    await expect(grupo(page).getByRole('alert')).toHaveText('No se pudo consultar la vigencia SOAT. Reintentar');
    await expect(page.getByRole('switch', { name: 'Detector RUNT de adquirido' })).toBeVisible();
    await expect(sw(page)).toHaveCount(0);
    await expect(page.getByText(CRUDO)).toHaveCount(0);

    ctl.getStatus = 200;
    await grupo(page).getByRole('button', { name: 'Reintentar la consulta de la vigencia SOAT' }).click();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect(grupo(page).getByRole('alert')).toHaveCount(0);
  });

  test('hora: fuera de rango avisa sin PUT; en rango guarda con su toast', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, vigencia({ encendido: true }));
    await abrir(page);
    await expect(campoHora(page)).toHaveValue('00:10');
    await expect(botonGuardarHora(page)).toHaveCount(0);
    await expect(grupo(page).getByTestId('vigencia-hora-ayuda')).toHaveText('Entre 12:00 a. m. y 7:00 p. m.');

    await campoHora(page).fill('19:30');
    await botonGuardarHora(page).click();
    await expect(campoHora(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(grupo(page).getByTestId('vigencia-hora-ayuda')).toHaveText('La hora debe estar entre 12:00 a. m. y 7:00 p. m.');
    expect(ctl.putsHora).toHaveLength(0);

    await campoHora(page).fill('06:00');
    await botonGuardarHora(page).click();
    await expect(page.getByText('Hora de la vigencia SOAT: 6:00 a. m. Aplica desde la próxima corrida.', { exact: true })).toBeVisible();
    expect(ctl.putsHora).toEqual([{ hora: '06:00' }]);
    await expect(botonGuardarHora(page)).toHaveCount(0);
  });

  test('PUT 403: toast propio y la tarjeta pasa a solo lectura, sin el texto crudo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, vigencia({ encendido: true }));
    ctl.putStatus = 403;
    await abrir(page);
    await sw(page).click();
    await expect(page.getByText('Solo un administrador puede cambiar la vigencia SOAT.', { exact: true })).toBeVisible();
    await expect(sw(page)).toHaveCount(0);
    await expect(grupo(page).getByTestId('vigencia-hora-texto')).toHaveText('Hora de la corrida: 12:10 a. m.');
    await expect(page.getByText(CRUDO)).toHaveCount(0);
  });

  test('frase de coincidencia: los dos encendidos a menos de 60 min → sale en las dos tarjetas', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockear(page, vigencia({ encendido: true, hora: '00:10' }), detector({ encendido: true, hora: '00:40' }));
    await abrir(page);
    await expect(grupo(page).getByTestId('vigencia-hora-ayuda')).toHaveText(`Entre 12:00 a. m. y 7:00 p. m. ${COINCIDE_VIG}`);
    await expect(page.getByTestId('grupo-detector-runt').getByTestId('detector-hora-ayuda'))
      .toHaveText(`Entre 12:00 a. m. y 7:00 p. m. ${COINCIDE_DET}`);
  });

  test('frase de coincidencia: no sale con el otro apagado, a una hora o más, ni con el GET del otro fallido', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const ctl = await mockear(page, vigencia({ encendido: true, hora: '00:10' }), detector({ encendido: false, hora: '00:10' }));
    await abrir(page);
    // Detector apagado: la vigencia no la dice; el detector sí (la vigencia está encendida).
    await expect(grupo(page).getByTestId('vigencia-hora-ayuda')).toHaveText('Entre 12:00 a. m. y 7:00 p. m.');
    await expect(page.getByTestId('grupo-detector-runt').getByTestId('detector-hora-ayuda'))
      .toHaveText(`Entre 12:00 a. m. y 7:00 p. m. ${COINCIDE_DET}`);

    ctl.det = detector({ encendido: true, hora: '01:10' });
    await page.reload();
    await expect(grupo(page).getByTestId('vigencia-hora-ayuda')).toHaveText('Entre 12:00 a. m. y 7:00 p. m.');

    await page.route(RUTA_DETECTOR, (r) => json(r, 500, { error: CRUDO }));
    ctl.det = detector({ encendido: true, hora: '00:10' });
    await page.reload();
    await expect(page.getByTestId('grupo-detector-runt').getByRole('alert')).toBeVisible();
    await expect(grupo(page).getByTestId('vigencia-hora-ayuda')).toHaveText('Entre 12:00 a. m. y 7:00 p. m.');
  });

  test('409 `runt_ocupado` del reintento del detector: toast en usted, sin el texto crudo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const conteos = { procesados: 1325, adquiridos: 37, sinRegistro: 1163, sinRespuesta: 125 };
    const det = detector({
      encendido: true, hora: '00:10',
      ultimaCorrida: {
        dia: hoyBogota(), estado: 'parcial', verificados: 0, sinVerificar: 0, proximoIntentoEn: null, ejecutando: false,
        intentoEnEjecucion: null, conteos, universo: null, falloInterno: false, reintentoManualDisponible: true,
        desglose: { soat: 94, derechos: 1231 },
      },
    });
    const ctl = await mockear(page, vigencia({ encendido: true, ultimaCorrida: corridaVig({ estado: 'en_curso', proximoIntentoEn: aHoy('23:59') }) }), det);
    ctl.reintento = { status: 409, body: { error: CRUDO, codigo: 'runt_ocupado', estado: det } };
    await abrir(page);
    const detGrupo = page.getByTestId('grupo-detector-runt');
    await detGrupo.getByRole('button', { name: 'Reintentar ahora', exact: true }).click();
    await page.getByRole('dialog', { name: '¿Reintentar los vehículos sin respuesta?' })
      .getByRole('button', { name: 'Reintentar ahora', exact: true }).click();
    await expect(page.getByText(
      'Ahora mismo está corriendo la verificación de vigencia SOAT, que también consulta el RUNT. Puede intentarlo en unos minutos.',
      { exact: true })).toBeVisible();
    await expect(page.getByText(CRUDO)).toHaveCount(0);
  });
});
