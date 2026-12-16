import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, MENSAJERO_USER, funcionesDe } from '../helpers/auth';
import { DATOS_DEMO, EMPRESAS_DEMO, NOMBRES_DEMO } from '../helpers/datos-demo';

// Épica #15021, B4-UI (fase 1b) — «Mi ruta» del mensajero: el viaje a FLIT sin firma, la tarjeta «Recoger en FLIT y
// entregar», «Desde FLIT» frente a «directo», el vacío nuevo de «Entregas», «Sin dirección» y «Dónde entregar» (mapas sin
// indicaciones ni contacto, «Llamar al …» con `tel:`). UX de B3U §10.2 y de B4 §7. Backend mockeado; datos demo.

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json' as const, body: JSON.stringify(body) });

// Con `firmar_flit`: aun así el viaje a FLIT ya no se firma en Mi ruta.
const FUN = ['logistica.ruta.ver', 'logistica.documento.escanear', 'logistica.recogida.confirmar', 'logistica.actas.firmar_flit'];
const BASE = funcionesDe(MENSAJERO_USER).filter((f) => !f.startsWith('logistica.'));

const [ZZA101, ZZB202, ZZC303, ZZD404] = DATOS_DEMO.placas;
const [CIA_NORTE, CIA_SUR, CIA_CENTRO] = EMPRESAS_DEMO;
const TEL = DATOS_DEMO.telefonos[0];
/** El teléfono es texto libre: se muestra como se escribió y el `tel:` lleva solo dígitos y «+» (D5). */
const TEL_ESCRITO = `+57 ${TEL.slice(0, 3)} ${TEL.slice(3, 6)}-${TEL.slice(6)}`;
const DIRECCION = 'Calle Demo 10 # 43-20, oficina 501';
const MUNICIPIO = 'Manizales';
const INDICACIONES = `Recepción del piso 5, preguntar por ${NOMBRES_DEMO[3]}`;
const MAPAS = 'https://www.google.com/maps/search/?api=1&query=';
const SIN_DIRECCION = 'Sin dirección de entrega. Llame a la compañía y confirme dónde entregar.';
const VACIO = 'No tiene viajes para entregar. Cuando le despachen un viaje o le programen una entrega desde FLIT, aparece aquí.';

const doc = (n: number, placa: string) => ({ id: `doc-b4-${n}`, placa, idFlit: `FLIT-DEMO-${n}`, numeroLt: `LT9000000040${n}` });
const sinDatos = { direccionEntrega: null, direccionMunicipio: null, direccionIndicaciones: null, contactoNombre: null, contactoTelefono: null };

const DESDE_FLIT = {
  actaId: 'acta-b4-desde-flit', companiaNombre: CIA_NORTE, destino: 'cliente', trasladoId: 'tr-b4-1', origen: 'flit',
  direccionEntrega: DIRECCION, direccionMunicipio: MUNICIPIO, direccionIndicaciones: INDICACIONES,
  contactoNombre: NOMBRES_DEMO[2], contactoTelefono: TEL_ESCRITO,
  documentos: [doc(1, ZZA101), doc(2, ZZB202)],
};
/** Directa del organismo y sin dirección; N1 copió el nombre de la compañía como contacto (otra caja y espacios). */
const DIRECTA = {
  ...sinDatos, actaId: 'acta-b4-directa', companiaNombre: CIA_SUR, destino: 'cliente', trasladoId: 'tr-b4-2', origen: 'organismo',
  contactoNombre: `  ${CIA_SUR.toUpperCase()} `, documentos: [doc(3, ZZC303)],
};
const A_FLIT = {
  ...sinDatos, actaId: 'acta-b4-a-flit', companiaNombre: CIA_CENTRO, destino: 'flit', trasladoId: 'tr-b4-3', origen: 'organismo',
  documentos: [doc(4, ZZD404)],
};
const RECOGER = {
  trasladoId: 'tr-b4-4', actaId: 'acta-b4-recoger', companiaNombre: CIA_SUR, direccionEntrega: 'Carrera Demo 23 # 65-10',
  direccionMunicipio: MUNICIPIO, programadaEn: '2026-12-13T14:00:00.000Z', documentos: [doc(5, ZZA101), doc(6, ZZB202), doc(7, ZZC303)],
};
const RECOGER_SIN_DIRECCION = {
  trasladoId: 'tr-b4-5', actaId: 'acta-b4-recoger-2', companiaNombre: CIA_CENTRO, direccionEntrega: null, direccionMunicipio: null,
  programadaEn: '2026-12-13T15:00:00.000Z', documentos: [doc(8, ZZD404)],
};

const ruta = (entregas: unknown[], recogerEnFlit: unknown[] = []) => ({
  generadoEn: '2026-12-13T15:30:00.000Z', paradas: [], motivosLlegada: [], entregas, recogerEnFlit,
});

const entrar = async (page: Page, cuerpo: () => unknown) => {
  await loginAs(page, MENSAJERO_USER, { funciones: [...BASE, ...FUN] });
  await page.route(/\/api\/flito\/logistica\/mi-ruta/, (r) => r.fulfill(json(cuerpo())));
  await page.goto('/flito/ruta');
};
const tarjeta = (page: Page, nombre: string) => page.getByRole('article', { name: nombre, exact: true });
const entregar = (page: Page, compania: string) => tarjeta(page, `${compania}, para entregar`).getByRole('button', { name: 'Entregar' }).click();
const firmar = (page: Page) => page.getByLabel(/Firma de quien recibe/).evaluate((el: HTMLCanvasElement) => {
  const r = el.getBoundingClientRect();
  const pe = (type: string, x: number, y: number) => el.dispatchEvent(new PointerEvent(type, { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerId: 1 }));
  pe('pointerdown', 20, 20); pe('pointermove', 90, 60); pe('pointerup', 90, 60);
});

test.describe('Entregas · tarjetas (UX de B3U §10.2)', () => {
  test('contador, viaje a FLIT en espera, «Desde FLIT» frente a directo y «Recoger en FLIT», sin desborde a 375', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await entrar(page, () => ruta([DESDE_FLIT, DIRECTA, A_FLIT], [RECOGER, RECOGER_SIN_DIRECCION]));
    await expect(page.getByRole('heading', { name: 'Entregas · 5', exact: true })).toBeVisible();

    const aFlit = tarjeta(page, `${CIA_CENTRO}, a FLIT, esperando confirmación`);
    await expect(aFlit.getByText('A FLIT', { exact: true })).toBeVisible();
    await expect(aFlit).toContainText('1 licencia: ZZD 404');
    await expect(aFlit.getByText('Esperando confirmación de FLIT', { exact: true })).toBeVisible();
    await expect(aFlit.getByText('Entréguelas en la recepción de FLIT. Allí confirman que llegaron: usted no tiene que firmar nada.', { exact: true })).toBeVisible();
    await expect(aFlit.getByRole('button')).toHaveCount(1);
    await expect(aFlit.getByRole('button', { name: 'Devolver el viaje' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Firmar llegada' })).toHaveCount(0);

    const desdeFlit = tarjeta(page, `${CIA_NORTE}, para entregar`);
    await expect(desdeFlit.getByText('Desde FLIT', { exact: true })).toBeVisible();
    await expect(desdeFlit).toContainText('2 licencias: ZZA 101, ZZB 202');
    await expect(desdeFlit.getByText(`${DIRECCION}, ${MUNICIPIO}`, { exact: true })).toBeVisible();
    // La tarjeta no lleva indicaciones ni contacto: eso queda en «Dónde entregar».
    await expect(desdeFlit).not.toContainText(INDICACIONES);
    await expect(desdeFlit).not.toContainText(NOMBRES_DEMO[2]);
    await expect(desdeFlit.getByRole('button', { name: 'Entregar' })).toBeVisible();

    const directa = tarjeta(page, `${CIA_SUR}, para entregar`);
    await expect(directa.getByText('Desde FLIT')).toHaveCount(0);
    await expect(directa.getByText(SIN_DIRECCION, { exact: true })).toBeVisible();
    await expect(directa.getByRole('button', { name: 'Entregar' })).toBeVisible();

    const recoger = tarjeta(page, `${CIA_SUR}, recoger en FLIT y entregar`);
    await expect(recoger.getByText('Desde FLIT', { exact: true })).toBeVisible();
    await expect(recoger).toContainText('3 licencias: ZZA 101, ZZB 202, ZZC 303');
    await expect(recoger.getByText(`Carrera Demo 23 # 65-10, ${MUNICIPIO}`, { exact: true })).toBeVisible();
    await expect(recoger.getByText('Recoger en FLIT y entregar', { exact: true })).toBeVisible();
    await expect(recoger.getByText('Pase por FLIT a recogerlas. Cuando se las entreguen allí, aquí aparece «Entregar».', { exact: true })).toBeVisible();
    await expect(recoger.getByRole('button')).toHaveCount(0);
    await expect(recoger.getByRole('link')).toHaveCount(0);

    const recogerSin = tarjeta(page, `${CIA_CENTRO}, recoger en FLIT y entregar`);
    await expect(recogerSin.getByText(SIN_DIRECCION, { exact: true })).toBeVisible();
    await expect(recogerSin.getByRole('button')).toHaveCount(0);

    const desborda = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    expect(desborda).toBe(false);
  });

  test('el vacío nuevo sale solo sin entregas ni tarjetas «Recoger»', async ({ page }) => {
    let recoger: unknown[] = [RECOGER_SIN_DIRECCION];
    await entrar(page, () => ruta([], recoger));
    await expect(page.getByRole('heading', { name: 'Entregas · 1', exact: true })).toBeVisible();
    await expect(tarjeta(page, `${CIA_CENTRO}, recoger en FLIT y entregar`)).toBeVisible();
    await expect(page.getByText('No tiene viajes para entregar.')).toHaveCount(0);

    recoger = [];
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Entregas · 0', exact: true })).toBeVisible();
    await expect(page.getByText(VACIO, { exact: true })).toBeVisible();
  });

  test('una entrega sin los campos nuevos (fixture viejo) se pinta como si vinieran en null', async ({ page }) => {
    const VIEJA = {
      actaId: 'acta-b4-vieja', companiaNombre: CIA_NORTE, direccionEntrega: 'Calle Demo 1 # 2-3', destino: 'cliente', trasladoId: 'tr-b4-6',
      documentos: [doc(9, ZZA101)],
    };
    await entrar(page, () => ({ entregas: [VIEJA] }));
    await expect(page.getByRole('heading', { name: 'Entregas · 1', exact: true })).toBeVisible();
    const vieja = tarjeta(page, `${CIA_NORTE}, para entregar`);
    await expect(vieja.getByText('Calle Demo 1 # 2-3', { exact: true })).toBeVisible();
    await expect(vieja.getByText('Desde FLIT')).toHaveCount(0);
    await expect(vieja).not.toContainText('undefined');

    await entregar(page, CIA_NORTE);
    await expect(page.getByText('1 licencia', { exact: true })).toBeVisible();
    const donde = page.getByRole('region', { name: 'Dónde entregar' });
    await expect(donde.getByRole('link', { name: 'Abrir en mapas (abre otra aplicación)', exact: true }))
      .toHaveAttribute('href', `${MAPAS}${encodeURIComponent('Calle Demo 1 # 2-3, Colombia')}`);
    await expect(donde.getByText('Contacto')).toHaveCount(0);
    await expect(donde).not.toContainText('undefined');
    await expect(donde).not.toContainText('null');
  });
});

test.describe('«Dónde entregar» (UX de B4 §7)', () => {
  test('dirección, municipio e indicaciones; mapas sin indicaciones ni contacto; «Llamar al …» con tel:', async ({ page }) => {
    const consola: string[] = [];
    page.on('console', (m) => consola.push(m.text()));
    await entrar(page, () => ruta([DESDE_FLIT]));
    await entregar(page, CIA_NORTE);
    await expect(page.getByRole('heading', { level: 2, name: CIA_NORTE })).toBeVisible();
    await expect(page.getByText('2 licencias · desde FLIT', { exact: true })).toBeVisible();

    const donde = page.getByRole('region', { name: 'Dónde entregar' });
    await expect(donde.getByText(DIRECCION, { exact: true })).toBeVisible();
    await expect(donde.getByText(MUNICIPIO, { exact: true })).toBeVisible();
    await expect(donde.getByText(INDICACIONES, { exact: true })).toBeVisible();

    const mapas = donde.getByRole('link', { name: 'Abrir en mapas (abre otra aplicación)', exact: true });
    await expect(mapas).toHaveAttribute('href', `${MAPAS}${encodeURIComponent(`${DIRECCION}, ${MUNICIPIO}, Colombia`)}`);
    await expect(mapas).toHaveAttribute('target', '_blank');
    await expect(mapas).toHaveAttribute('rel', 'noopener noreferrer');
    const href = decodeURIComponent((await mapas.getAttribute('href')) ?? '');
    for (const dato of [INDICACIONES, NOMBRES_DEMO[3], NOMBRES_DEMO[2], TEL, TEL_ESCRITO]) expect(href).not.toContain(dato);

    await expect(donde.getByText('Contacto', { exact: true })).toBeVisible();
    await expect(donde.getByText(NOMBRES_DEMO[2], { exact: true })).toBeVisible();
    const llamar = donde.getByRole('link', { name: `Llamar al ${TEL_ESCRITO}`, exact: true });
    await expect(llamar).toHaveAttribute('href', `tel:+57${TEL}`);
    for (const enlace of [mapas, llamar]) expect((await enlace.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Los datos personales no van a la URL del SPA, ni a la consola, ni al almacenamiento del navegador.
    const almacen = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    for (const dato of [DIRECCION, INDICACIONES, NOMBRES_DEMO[2], TEL, TEL_ESCRITO]) {
      expect(page.url()).not.toContain(encodeURIComponent(dato));
      expect(consola.join('\n')).not.toContain(dato);
      expect(almacen).not.toContain(dato);
    }
  });

  test('sin dirección: el aviso de B3U y sin mapas; el contacto que repite la compañía sin teléfono no se pinta', async ({ page }) => {
    await entrar(page, () => ruta([DIRECTA]));
    await entregar(page, CIA_SUR);
    await expect(page.getByText('1 licencia · directo', { exact: true })).toBeVisible();
    const donde = page.getByRole('region', { name: 'Dónde entregar' });
    await expect(donde.getByText(SIN_DIRECCION, { exact: true })).toBeVisible();
    await expect(donde.getByRole('link')).toHaveCount(0);
    await expect(donde.getByText('Contacto')).toHaveCount(0);
  });

  test('contacto igual a la compañía con teléfono: se pinta con ese nombre; sin indicaciones no hay línea', async ({ page }) => {
    const MISMO = { ...DESDE_FLIT, direccionIndicaciones: null, contactoNombre: CIA_NORTE, contactoTelefono: DATOS_DEMO.telefonos[1] };
    await entrar(page, () => ruta([MISMO]));
    await entregar(page, CIA_NORTE);
    const donde = page.getByRole('region', { name: 'Dónde entregar' });
    await expect(donde.getByText(DIRECCION, { exact: true })).toBeVisible();
    await expect(donde).not.toContainText('Recepción del piso 5');
    await expect(donde.getByText('Contacto', { exact: true })).toBeVisible();
    await expect(donde.getByText(CIA_NORTE, { exact: true })).toBeVisible();
    await expect(donde.getByRole('link', { name: `Llamar al ${DATOS_DEMO.telefonos[1]}`, exact: true }))
      .toHaveAttribute('href', `tel:${DATOS_DEMO.telefonos[1]}`);
  });

  test('sin dirección, el contacto se sigue mostrando; sin teléfono no hay «Llamar»', async ({ page }) => {
    const CON_TEL = { ...DIRECTA, contactoNombre: NOMBRES_DEMO[3], contactoTelefono: DATOS_DEMO.telefonos[2] };
    const SIN_TEL = { ...DESDE_FLIT, contactoNombre: NOMBRES_DEMO[3], contactoTelefono: null };
    let entrega: unknown = CON_TEL;
    await entrar(page, () => ruta([entrega]));
    await entregar(page, CIA_SUR);
    let donde = page.getByRole('region', { name: 'Dónde entregar' });
    await expect(donde.getByText(SIN_DIRECCION, { exact: true })).toBeVisible();
    await expect(donde.getByRole('link', { name: /Abrir en mapas/ })).toHaveCount(0);
    await expect(donde.getByText(NOMBRES_DEMO[3], { exact: true })).toBeVisible();
    await expect(donde.getByRole('link', { name: `Llamar al ${DATOS_DEMO.telefonos[2]}`, exact: true }))
      .toHaveAttribute('href', `tel:${DATOS_DEMO.telefonos[2]}`);

    entrega = SIN_TEL;
    await page.reload();
    await entregar(page, CIA_NORTE);
    donde = page.getByRole('region', { name: 'Dónde entregar' });
    await expect(donde.getByText(NOMBRES_DEMO[3], { exact: true })).toBeVisible();
    await expect(donde.getByRole('link', { name: /Llamar al/ })).toHaveCount(0);
  });
});

test('copy de la entrega en usted (tabla del §10.2 de B3U)', async ({ page }) => {
  let respuesta = json({ error: 'interno' }, 500);
  await entrar(page, () => ruta([DESDE_FLIT]));
  await page.route(/\/api\/flito\/logistica\/actas\/acta-b4-desde-flit\/entregar$/, (r) => r.fulfill(respuesta));
  await entregar(page, CIA_NORTE);
  await expect(page.getByRole('group', { name: 'Licencias de este viaje' })).toBeVisible();
  await expect(page.getByText('Marque las que no entrega. Las demás quedan entregadas.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Confirmar entrega' }).click();
  await expect(page.getByText('Escriba el nombre completo de quien recibe.', { exact: true })).toBeVisible();
  await expect(page.getByText('Escriba la cédula solo con números (de 5 a 12).', { exact: true })).toBeVisible();
  await expect(page.getByText('Falta la firma de quien recibe.', { exact: true })).toBeVisible();

  for (const placa of [ZZA101, ZZB202]) await page.getByRole('checkbox', { name: new RegExp(placa) }).check();
  await expect(page.getByRole('status').filter({ hasText: 'Para devolver las 2 licencias use «Devolver el viaje», no esta entrega.' })).toBeVisible();
  await page.getByRole('checkbox', { name: new RegExp(ZZB202) }).uncheck();

  await page.getByLabel('Nombre de quien recibe').fill(NOMBRES_DEMO[3]);
  await page.getByLabel('Cédula de quien recibe').fill(DATOS_DEMO.cedulas[0]);
  await firmar(page);
  await page.getByRole('button', { name: 'Confirmar entrega' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'No se pudo registrar la entrega. Nombre, cédula y firma siguen aquí; vuelva a intentarlo.' })).toBeVisible();

  respuesta = json({ error: 'Sin licencias entregadas', codigo: 'ENTREGA_SIN_ENTREGADAS' }, 422);
  await page.getByRole('button', { name: 'Confirmar entrega' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'La entrega necesita al menos una licencia. Para devolver todas, use «Devolver el viaje».' })).toBeVisible();
});
