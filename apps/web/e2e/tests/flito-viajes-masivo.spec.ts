import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, AUDITOR_USER } from '../helpers/auth';
import { correrAxe, esperarSinViolacionesGraves } from '../helpers/axe';
import { abrirConfiguracion, RUTA_CONSOLA } from '../helpers/consolaLogistica';
import type { OpcionesViajeDto, ViajeLogistica } from '@operaciones/shared-types';

// FLITO — Logística · pestaña «Viajes adicionales»: registro masivo con valor por LT (HU #14128,
// Feature #14095, Épica 13758; Épica #15055, B3). Diseño: `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §4.
// El backend está mockeado: se verifica el cableado de la UI, el body (placa solo en el body) y el copy
// por código de rechazo (nunca el texto crudo del servidor).

type Page = import('@playwright/test').Page;
type Json = Record<string, unknown>;

const NORTE = { id: 'p-norte', nombre: 'Transportes Demo Norte' };
const OPCIONES: OpcionesViajeDto = {
  causales: [{ id: 'm-dev', nombre: 'Devolución', exigeDetalle: false }, { id: 'm-otro', nombre: 'Otro', exigeDetalle: true }],
  proveedores: [NORTE],
};
const viaje = (n: number, valor: number, parte: Partial<ViajeLogistica> = {}): ViajeLogistica => ({
  id: `vj-${n}-${valor}`, numero: n, modo: 'manual', valor, tarifaVigente: null, motivoId: 'm-dev', motivoNombre: 'Devolución', motivoDetalle: null,
  gestor: 'proveedor', proveedorId: NORTE.id, proveedorNombre: NORTE.nombre, transportadora: null,
  registradoPorId: 7, registradoPorNombre: 'Operaciones E2E', registradoEn: '2026-10-28T10:00:00Z', ...parte,
});

async function mockBase(page: Page) {
  const ok = (body: unknown) => (route: import('@playwright/test').Route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route(/\/api\/flito\/logistica\/facetas/, ok({ estados: [], empresas: [], organismos: [], companiasCerrables: [], mensajeros: [] }));
  await page.route(/\/api\/flito\/logistica\/actas$/, ok([]));
  await page.route(/\/api\/flito\/logistica\/buscar$/, ok({ items: [], total: 0, page: 1, pageSize: 50 }));
  await page.route(/\/api\/flito\/logistica\/viajes\/opciones$/, ok(OPCIONES));
}

type Responder = (body: { items: { placa: string; valor: number }[] }, intento: number) => { status: number; body: unknown };

async function mockMasivo(page: Page, responder: Responder) {
  const llamadas: { body: Json; llave: string | undefined; url: string }[] = [];
  await page.route(/\/api\/flito\/logistica\/viajes\/masivo$/, async (route) => {
    const req = route.request();
    const body = req.postDataJSON() as { items: { placa: string; valor: number }[] };
    llamadas.push({ body: body as unknown as Json, llave: req.headers()['idempotency-key'], url: req.url() });
    const r = responder(body, llamadas.length);
    return route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.body) });
  });
  return llamadas;
}

async function abrir(page: Page) {
  await loginAs(page, OPERACIONES_USER);
  await mockBase(page);
  // Épica #15021 (bloque 5): la pestaña es ahora una entrada del menú «Configuración».
  await page.goto(RUTA_CONSOLA);
  await abrirConfiguracion(page, 'viajes-adicionales');
}

const pegar = async (page: Page, texto: string) => {
  await page.getByLabel('Placas', { exact: true }).fill(texto);
  await page.getByRole('button', { name: 'Agregar a la lista' }).click();
};
const elegirMotivo = (page: Page) => page.getByLabel('Motivo (obligatorio)').selectOption('m-dev');

test.describe('FLITO — Logística · registro masivo de viajes adicionales', () => {
  test('sin la función registrar la entrada no se pinta', async ({ page }) => {
    await loginAs(page, AUDITOR_USER);
    await mockBase(page);
    await page.goto(RUTA_CONSOLA);
    await expect(page.getByRole('heading', { name: 'Logística', level: 1 })).toBeVisible();
    // El auditor no tiene ninguna entrada de «Configuración»: el botón ni se pinta.
    await expect(page.getByTestId('configuracion-logistica')).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Viajes adicionales' })).toHaveCount(0);
  });

  test('estado vacío: contador 0/200, siguiente paso y sin primaria', async ({ page }) => {
    await abrir(page);
    await expect(page.getByText('0 / 200')).toBeVisible();
    await expect(page.getByText('Aún no hay placas en la lista.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Registrar \d+ viaje/ })).toHaveCount(0);
  });

  test('AC1-AC2: pega placas (una y dos columnas), valor común a las seleccionadas, fila editable, repetidas omitidas', async ({ page }) => {
    await abrir(page);
    await pegar(page, 'abc123\t$ 280.000\ndef456\nGHI789\nabc123');
    await expect(page.getByRole('status').filter({ hasText: 'Se omitió 1 placa repetida.' })).toBeVisible();
    await expect(page.getByText('3 / 200')).toBeVisible();
    await expect(page.getByLabel('Valor en pesos de ABC123')).toHaveValue('280000');
    await expect(page.getByLabel('Valor en pesos de DEF456')).toHaveValue('');

    await page.getByRole('checkbox', { name: 'Seleccionar GHI789' }).uncheck();
    await expect(page.getByText('2 de 3 seleccionadas')).toBeVisible();
    await page.getByLabel('Mismo valor para varias').fill('350.000');
    await page.getByRole('button', { name: 'Aplicar a las seleccionadas' }).click();
    await expect(page.getByText('Valor aplicado a 2 placas.')).toBeVisible();
    await expect(page.getByLabel('Valor en pesos de ABC123')).toHaveValue('350000');
    await expect(page.getByLabel('Valor en pesos de DEF456')).toHaveValue('350000');
    await expect(page.getByLabel('Valor en pesos de GHI789')).toHaveValue('');
    // Cada fila sigue editable, y un valor de cero o con decimales se marca (R10).
    await page.getByLabel('Valor en pesos de DEF456').fill('0');
    await expect(page.getByText('Escriba un valor mayor que $ 0.')).toBeVisible();
    await page.getByLabel('Valor en pesos de DEF456').fill('1.5');
    await expect(page.getByText('Use solo números, sin decimales.')).toBeVisible();
    await expect(page.getByText('Revise el valor de 1 placa seleccionada.')).toBeVisible();
  });

  test('la primaria exige valor y motivo; deshabilitada dice por qué; Enter pasa al valor siguiente', async ({ page }) => {
    await abrir(page);
    await pegar(page, 'AAA111\nBBB222');
    const primaria = page.getByRole('button', { name: /^Registrar/ });
    await expect(primaria).toBeDisabled();
    await expect(page.getByText('Falta el valor en 2 placas seleccionadas.')).toBeVisible();
    await expect(page.getByText('Escriba un valor mayor que $ 0.').first()).toBeVisible();
    await page.getByLabel('Valor en pesos de AAA111').fill('1000');
    await page.getByLabel('Valor en pesos de AAA111').press('Enter');
    await expect(page.getByLabel('Valor en pesos de BBB222')).toBeFocused();
    await page.getByLabel('Valor en pesos de BBB222').fill('2000');
    await expect(page.getByText('Elija el motivo.')).toBeVisible();
    await elegirMotivo(page);
    await expect(page.getByRole('button', { name: 'Registrar 2 viajes' })).toBeEnabled();
  });

  test('AC3: resumen mixto con el copy por código, nunca el texto crudo; placa solo en el body', async ({ page }) => {
    await abrir(page);
    const llamadas = await mockMasivo(page, () => ({
      status: 201,
      body: {
        creados: [{ placa: 'AAA111', tramiteId: 't1', idFlit: 'FLIT-1', envioExterno: false, viaje: viaje(2, 350000) }],
        rechazados: [
          { placa: 'BBB222', motivo: 'CRUDO-NO-ENC', codigo: 'NO_ENCONTRADO' },
          { placa: 'CCC333', motivo: 'CRUDO-VARIOS', codigo: 'VARIOS_TRAMITES_APROBADOS', candidatos: [{ tramiteId: 'a', idFlit: 'FLIT-10234' }, { tramiteId: 'b', idFlit: 'FLIT-10311' }] },
          { placa: 'DDD444', motivo: 'CRUDO-LIQ', codigo: 'TRAMITE_LIQUIDADO' },
          { placa: 'EEE555', motivo: 'CRUDO-AUTO', codigo: 'LOGISTICA_AUTOGESTIONADA' },
          { placa: 'FFF666', motivo: 'CRUDO-INV', codigo: 'PLACA_INVALIDA' },
          { placa: 'GGG777', motivo: 'CRUDO-VAL', codigo: 'VALOR_INVALIDO' },
          { placa: 'HHH888', motivo: 'CRUDO-REP', codigo: 'PLACA_REPETIDA' },
          { placa: 'III999', motivo: 'CRUDO-RARO', codigo: 'XYZ' },
          { placa: 'JJJ000', motivo: 'CRUDO-PROV', codigo: 'SIN_PROVEEDOR' },
        ],
      },
    }));
    await pegar(page, 'AAA111 350000\nBBB222 1\nCCC333 2');
    await elegirMotivo(page);
    await page.getByRole('button', { name: 'Registrar 3 viajes' }).click();

    await expect(page.getByRole('heading', { name: 'Resultado del registro' })).toBeFocused();
    await expect(page.getByText('Se registró 1 viaje por $ 350.000. No se registraron 9 placas.')).toBeVisible();
    const tabla = page.getByRole('table', { name: 'Placas no registradas' });
    for (const texto of [
      'No encontramos un trámite entregado o aprobado con esta placa. Revise que esté bien escrita.',
      'La placa tiene varios trámites (FLIT-10234, FLIT-10311). Registre el viaje desde el detalle del que corresponda.',
      'El trámite está liquidado. Para registrar el viaje, reverse la liquidación en «Reporte de costos».',
      'FLITO no gestiona la logística de este trámite.',
      'La placa no tiene un formato válido. Corríjala.',
      'Escriba un valor mayor que $ 0, sin decimales.',
      'La placa estaba repetida; se tomó una sola vez.',
      'No pudimos registrar este viaje. Intente de nuevo.',
      'La compañía no tiene proveedor de logística. Registre esta placa eligiendo quién hizo el viaje.',
    ]) await expect(tabla.getByText(texto)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('CRUDO-');
    // Las registradas entran abiertas: ahí se confirma el proveedor que tomó cada placa.
    const registrados = page.getByRole('table', { name: 'Viajes registrados' });
    await expect(registrados).toContainText('FLIT-1');
    await expect(registrados).toContainText('Transportes Demo Norte');
    await page.getByRole('button', { name: /Registrados/ }).click();
    await expect(registrados).toHaveCount(0);

    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].body).toEqual({ items: [{ placa: 'AAA111', valor: 350000 }, { placa: 'BBB222', valor: 1 }, { placa: 'CCC333', valor: 2 }], motivoId: 'm-dev', gestor: 'proveedor_de_la_compania' });
    expect(llamadas[0].llave).toBeTruthy();
    expect(llamadas[0].url).not.toContain('AAA111');
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('AAA111');
  });

  test('«Corregir N placas» devuelve solo las corregibles, con su motivo en línea y llave nueva', async ({ page }) => {
    await abrir(page);
    const llamadas = await mockMasivo(page, (_b, n) => (n === 1
      ? {
        status: 201,
        body: {
          creados: [{ placa: 'AAA111', tramiteId: 't1', idFlit: 'FLIT-1', envioExterno: false, viaje: viaje(2, 100) }],
          rechazados: [
            { placa: 'BBB222', motivo: 'x', codigo: 'NO_ENCONTRADO' },
            { placa: 'DDD444', motivo: 'x', codigo: 'TRAMITE_LIQUIDADO' },
          ],
        },
      }
      : { status: 201, body: { creados: [{ placa: 'BBB222', tramiteId: 't2', idFlit: 'FLIT-2', envioExterno: false, viaje: viaje(2, 100) }], rechazados: [] } }));
    await pegar(page, 'AAA111 100\nBBB222 100\nDDD444 100');
    await elegirMotivo(page);
    await page.getByRole('button', { name: 'Registrar 3 viajes' }).click();
    await page.getByRole('button', { name: 'Corregir 1 placa' }).click();
    await expect(page.getByLabel('Valor en pesos de BBB222')).toHaveValue('100');
    await expect(page.getByText('No encontramos un trámite entregado o aprobado con esta placa. Revise que esté bien escrita.')).toBeVisible();
    await expect(page.getByLabel('Valor en pesos de AAA111')).toHaveCount(0);
    await expect(page.getByLabel('Valor en pesos de DDD444')).toHaveCount(0);
    await page.getByRole('button', { name: 'Registrar 1 viaje' }).click();
    await expect(page.getByText('Se registró 1 viaje por $ 100.')).toBeVisible();
    expect(llamadas[1].llave).not.toBe(llamadas[0].llave);
  });

  test('todo registrado: una frase y solo «Empezar otra tanda»', async ({ page }) => {
    await abrir(page);
    await mockMasivo(page, (b) => ({
      status: 201,
      body: { creados: b.items.map((i, k) => ({ placa: i.placa, tramiteId: `t${k}`, idFlit: `FLIT-${k}`, envioExterno: false, viaje: viaje(2, i.valor) })), rechazados: [] },
    }));
    await pegar(page, 'AAA111 5\nBBB222 6');
    await elegirMotivo(page);
    await page.getByRole('button', { name: 'Registrar 2 viajes' }).click();
    await expect(page.getByText('Se registraron 2 viajes por $ 11.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Corregir/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Empezar otra tanda' }).click();
    await expect(page.getByText('Aún no hay placas en la lista.')).toBeVisible();
  });

  test('todo rechazado: «No se registró ningún viaje.»', async ({ page }) => {
    await abrir(page);
    await mockMasivo(page, (b) => ({ status: 200, body: { creados: [], rechazados: b.items.map((i) => ({ placa: i.placa, motivo: 'x', codigo: 'TRAMITE_LIQUIDADO' })) } }));
    await pegar(page, 'AAA111 5');
    await elegirMotivo(page);
    await page.getByRole('button', { name: 'Registrar 1 viaje' }).click();
    await expect(page.getByText('No se registró ningún viaje.')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Placas no registradas' })).toContainText('El trámite está liquidado.');
  });

  test('error de la solicitud: lista intacta, copy propio y «Reintentar» reutiliza la Idempotency-Key', async ({ page }) => {
    await abrir(page);
    const llamadas = await mockMasivo(page, (b, n) => (n === 1
      ? { status: 500, body: { error: 'SQLSTATE 23505 volcado interno' } }
      : { status: 201, body: { creados: b.items.map((i) => ({ placa: i.placa, tramiteId: 't', idFlit: 'FLIT-9', envioExterno: false, viaje: viaje(2, i.valor) })), rechazados: [] } }));
    await pegar(page, 'AAA111 5');
    await elegirMotivo(page);
    await page.getByRole('button', { name: 'Registrar 1 viaje' }).click();
    const alerta = page.getByRole('alert');
    await expect(alerta).toContainText('No pudimos confirmar el registro. Sus placas siguen en la lista; intente de nuevo: lo ya registrado no se repite.');
    await expect(page.locator('body')).not.toContainText('SQLSTATE');
    await expect(page.getByLabel('Valor en pesos de AAA111')).toHaveValue('5');
    await alerta.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Se registró 1 viaje por $ 5.')).toBeVisible();
    expect(llamadas).toHaveLength(2);
    expect(llamadas[1].llave).toBe(llamadas[0].llave);
  });

  test('quién hizo los viajes: uno para todas o un tercero viajan en el body; lo ya cobrado por envío se avisa', async ({ page }) => {
    await abrir(page);
    const llamadas = await mockMasivo(page, (b) => ({
      status: 201,
      body: {
        creados: b.items.map((i, k) => ({ placa: i.placa, tramiteId: `t${k}`, idFlit: `FLIT-${k}`, envioExterno: k === 0, viaje: viaje(2, i.valor, { gestor: 'tercero', proveedorId: null, proveedorNombre: null, transportadora: 'Paquetería Demo' }) })),
        rechazados: [],
      },
    }));
    await pegar(page, 'AAA111 5\nBBB222 6');
    await elegirMotivo(page);
    await expect(page.getByRole('radio', { name: /El proveedor de cada compañía/ })).toBeChecked();
    await page.getByRole('radio', { name: 'Un mismo proveedor para todas' }).check();
    await expect(page.getByRole('button', { name: 'Registrar 2 viajes' })).toBeDisabled();
    await expect(page.getByText('Elija el proveedor.')).toBeVisible();
    await page.getByLabel('Proveedor (obligatorio)').selectOption(NORTE.id);
    await expect(page.getByRole('button', { name: 'Registrar 2 viajes' })).toBeEnabled();
    await page.getByRole('radio', { name: /Un tercero para todas/ }).check();
    await page.getByLabel('Transportadora (obligatorio)').fill('Paquetería Demo');
    await page.getByRole('button', { name: 'Registrar 2 viajes' }).click();
    await expect(page.getByText('1 placa ya tenía un envío cobrado por paquetería o correo')).toBeVisible();
    await expect(page.getByText('AAA 111. El viaje quedó registrado. Si era ese mismo envío, quítelo en el detalle del trámite.')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Viajes registrados' })).toContainText('Paquetería Demo (tercero)');
    expect(llamadas[0].body).toEqual({
      items: [{ placa: 'AAA111', valor: 5 }, { placa: 'BBB222', valor: 6 }], motivoId: 'm-dev', gestor: 'tercero', transportadora: 'Paquetería Demo',
    });
  });

  test('el motivo se desactivó mientras tanto: lo dice en el campo y la lista sigue', async ({ page }) => {
    await abrir(page);
    await mockMasivo(page, () => ({ status: 422, body: { error: 'crudo', codigo: 'CAUSAL_NO_DISPONIBLE' } }));
    await pegar(page, 'AAA111 5');
    await elegirMotivo(page);
    await page.getByRole('button', { name: 'Registrar 1 viaje' }).click();
    await expect(page.getByText('Ese motivo ya no está disponible. Elija otro.')).toBeVisible();
    await expect(page.getByLabel('Motivo (obligatorio)')).toHaveValue('');
    await expect(page.getByLabel('Valor en pesos de AAA111')).toHaveValue('5');
  });

  test('sin las opciones no se puede registrar: lo dice y «Reintentar» las trae', async ({ page }) => {
    await abrir(page);
    let cae = true;
    await page.route(/\/api\/flito\/logistica\/viajes\/opciones$/, (route) => (cae
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"crudo"}' }) : route.fallback()));
    await page.reload();
    await pegar(page, 'AAA111 5');
    await expect(page.getByText('No pudimos cargar los datos del viaje. Revise la conexión e intente de nuevo.')).toBeVisible();
    cae = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await elegirMotivo(page);
    await expect(page.getByRole('button', { name: 'Registrar 1 viaje' })).toBeEnabled();
  });

  test('403: aviso de permiso sin «Reintentar»', async ({ page }) => {
    await abrir(page);
    await mockMasivo(page, () => ({ status: 403, body: { error: 'Forbidden' } }));
    await pegar(page, 'AAA111 5');
    await elegirMotivo(page);
    await page.getByRole('button', { name: 'Registrar 1 viaje' }).click();
    await expect(page.getByRole('alert')).toContainText('No tiene permiso para registrar viajes.');
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
  });

  test('tope 200: entran 200, las 50 que sobran se quedan en el cuadro con aviso exacto', async ({ page }) => {
    await abrir(page);
    const placas = Array.from({ length: 250 }, (_, i) => `P${String(i).padStart(5, '0')}`);
    await pegar(page, placas.join('\n'));
    await expect(page.getByText('200 / 200')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Se agregaron 200 placas. Quedan 50 por fuera: regístrelas en otra tanda cuando termine esta.' })).toBeVisible();
    await expect(page.getByLabel('Placas', { exact: true })).toHaveValue(placas.slice(200).join('\n'));
    await expect(page.getByRole('button', { name: 'Agregar a la lista' })).toBeDisabled();
    // Al quitar una, vuelve a haber lugar.
    await page.getByRole('button', { name: 'Quitar P00000' }).click();
    await expect(page.getByRole('button', { name: 'Agregar a la lista' })).toBeEnabled();
  });

  test('a11y: axe sin violaciones graves en la lista y en el resumen (QA_AXE_CDN=1)', async ({ page }) => {
    await abrir(page);
    await mockMasivo(page, (b) => ({ status: 200, body: { creados: [], rechazados: b.items.map((i) => ({ placa: i.placa, motivo: 'x', codigo: 'NO_ENCONTRADO' })) } }));
    await pegar(page, 'AAA111 5\nBBB222');
    await elegirMotivo(page);
    esperarSinViolacionesGraves(await correrAxe(page));
    await page.getByLabel('Valor en pesos de BBB222').fill('7');
    await page.getByRole('button', { name: 'Registrar 2 viajes' }).click();
    await expect(page.getByRole('heading', { name: 'Resultado del registro' })).toBeVisible();
    esperarSinViolacionesGraves(await correrAxe(page));
  });
});
