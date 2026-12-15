// FLITO — «Informes» (Épica #14911, PR b, bloque B2). Lista con filtros en el body, «Nuevo informe» en una página
// (D-b1) con avisos de datos fiscales (D-b5) y de duplicado (D-b6), y detalle con la previa del PDF por blob (N6),
// hallazgos editables con control de versión (D-b3/D-b4, N5) y «Confirmar informe». UX
// `docs/ux/epica-14911-informes.md` §3–§5; maqueta aprobada `docs/ux/maquetas/epica-14911-informes/`.
//
// (c2) Envío al cliente (§17: tarjeta de estado, panel con chips, errores, sondeo) y programaciones (§18).
//
// Mock total de `/api/flito/informes` (`helpers/informes-demo.ts`): el API de la rama responde 501. Datos ficticios.
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER } from '../helpers/auth';
import {
  ANALISTA, CLIENTE_A, CLIENTE_B, CLIENTE_SIN_NIT, CORREOS, HALLAZGOS_IA, ID_ERROR_ENVIO, ID_ENVIADO, ID_GENERADO, ID_NUEVO,
  ID_POR_REVISAR, ID_PROG_A, ID_SIN_IA, LISTA, MODELOS, OPERADOR, PROGRAMACIONES, buscarEnLista,
  buscarProgramacionesEn, conEnvio, conInformes, envio, envioDetalle, informe, montarInformes, porRevisarDe, resumen, sinQuery,
  soloLectura,
} from '../helpers/informes-demo';

const RUTA = '/flito/informes';
const tarjeta = (page: Page, titulo: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) });
const estado = (page: Page) => page.getByRole('region', { name: 'Estado del informe' });
const elegirCliente = async (page: Page, etiqueta: string | RegExp, nombre: string) => {
  await page.getByLabel(etiqueta).first().click();
  await page.getByRole('option', { name: new RegExp(nombre) }).click();
};

test.describe('Informes · lista (Épica #14911)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('lista llena: aviso por revisar, estados con texto, filtros en el body y nada en la URL', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    const { peticiones } = await montarInformes(page);
    await page.goto(RUTA);

    await expect(page.getByRole('heading', { name: 'Informes', level: 1 })).toBeVisible();
    await expect(page.getByText('Hay 2 informes por revisar.')).toBeVisible();
    // N4: el conteo llega en la misma respuesta de la lista; no hay una segunda búsqueda por `por_revisar`.
    expect(peticiones.filter((p) => p.url.endsWith('/informes/buscar') && p.body?.estado === 'por_revisar')).toHaveLength(0);
    const tabla = page.getByRole('table', { name: 'Informes' });
    await expect(tabla.getByRole('row')).toHaveCount(4);
    await expect(tabla).toContainText('Noviembre 2026');
    await expect(tabla).toContainText('1 – 15 oct 2026');
    await expect(tabla).toContainText('1 oct – 30 nov 2026');
    await expect(tabla).toContainText('Por revisar');
    await expect(tabla).toContainText('Generado');
    await expect(tabla).toContainText(OPERADOR);

    // «Ver solo esos» fija Estado = Por revisar y el aviso se va.
    await page.getByRole('button', { name: 'Ver solo esos' }).click();
    await expect(tabla.getByRole('row')).toHaveCount(3);
    await expect(page.getByText(/informes por revisar/)).toHaveCount(0);
    const ultima = peticiones.filter((p) => p.url.endsWith('/informes/buscar')).at(-1)!;
    expect(ultima.body).toEqual({ pagina: 1, tamano: 25, estado: 'por_revisar' });

    // Filtro por cliente (combobox filtrado en el navegador) → `companiaId` en el body.
    await elegirCliente(page, 'Cliente', CLIENTE_B);
    await expect(page.getByText('Ningún informe coincide con estos filtros.')).toBeVisible();
    await page.getByRole('button', { name: 'Limpiar filtros' }).first().click();
    await expect(tabla.getByRole('row')).toHaveCount(4);
    expect(peticiones.some((p) => p.body?.companiaId === 402)).toBe(true);

    // Abrir una fila navega al detalle con el uuid opaco.
    await page.getByRole('button', { name: `Abrir el informe de ${CLIENTE_B}, 1 – 15 oct 2026` }).click();
    await expect(page).toHaveURL(new RegExp(`${RUTA}/${ID_GENERADO}$`));
    expect(sinQuery(peticiones)).toBe(true);
  });

  test('vacía sin filtros (con y sin permiso de generar) y error con reintento', async ({ page }) => {
    let falla = true;
    await loginAs(page, ADMIN_USER, conInformes());
    await montarInformes(page, { buscar: (b) => (falla && b.estado === undefined
      ? { status: 503, body: { error: 'no_disponible' } } : { status: 200, body: buscarEnLista(b, []) }) });
    await page.goto(RUTA);
    await expect(page.getByText('No pudimos cargar los informes. Intente de nuevo.')).toBeVisible();
    falla = false;
    await page.getByRole('button', { name: /Reintentar/ }).first().click();
    await expect(page.getByText('Todavía no hay informes.')).toBeVisible();
    await expect(page.getByText(/Genere el primero con «Nuevo informe»/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nuevo informe' })).toBeVisible();

    await loginAs(page, ADMIN_USER, soloLectura());
    await page.goto(RUTA);
    await expect(page.getByText('Cuando alguien de Operaciones genere un informe, aparecerá aquí.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nuevo informe' })).toHaveCount(0);
  });
});

test.describe('Informes · nuevo informe (Épica #14911)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('cliente sin datos fiscales avisa al elegirlo y no llama a generar (D-b5)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    const { peticiones } = await montarInformes(page);
    await page.goto(`${RUTA}/nuevo`);
    await elegirCliente(page, 'Cliente', CLIENTE_SIN_NIT);
    await expect(page.getByRole('alert').filter({ hasText: 'no tiene documento o nombre registrados' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Abrir Clientes' })).toBeVisible();
    await page.getByLabel('Modelo de informe').selectOption(MODELOS[0].id);
    await page.getByRole('button', { name: 'Generar informe' }).click();
    await expect(page.getByText(/Complételos en Clientes y vuelva a generar/).first()).toBeVisible();
    expect(peticiones.some((p) => p.metodo === 'POST' && p.url.endsWith('/informes'))).toBe(false);
  });

  test('aviso de duplicado sin bloquear (D-b6), generar navega al detalle con el body correcto', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((r) => { soltar = r; });
    const { peticiones } = await montarInformes(page, {
      // Cualquier periodo que pida el formulario «ya existe» con el modelo 1.
      buscar: (b) => ({ status: 200, body: b.companiaId === 401 && b.modeloId === MODELOS[0].id
        ? { items: [resumen(informe(ID_POR_REVISAR, { periodo: { desde: b.desde, hasta: b.hasta } }))], total: 1, pagina: 1, tamano: b.tamano, porRevisar: porRevisarDe() }
        : buscarEnLista(b) }),
      generar: async (b) => { await espera; return { status: 201, body: informe(ID_NUEVO, { periodo: { desde: b.desde, hasta: b.hasta } }) }; },
    });
    await page.goto(`${RUTA}/nuevo`);

    // Validación en línea antes de llamar al API.
    await page.getByRole('button', { name: 'Generar informe' }).click();
    await expect(page.getByText('Elija el cliente del informe.')).toBeVisible();
    await expect(page.getByText('Elija un modelo de informe.')).toBeVisible();

    await elegirCliente(page, 'Cliente', CLIENTE_A);
    await page.getByLabel('Modelo de informe').selectOption(MODELOS[0].id);
    await expect(page.getByTestId('resumen-modelo')).toContainText('10 secciones');
    await expect(page.getByTestId('resumen-modelo')).toContainText('Causales de rechazo y Identidad FLIT 2.0 saldrán con «Sin dato en FLITO»');
    await expect(page.getByText(/Ya hay un informe de este cliente con este modelo y periodo/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Abrir el informe' })).toHaveAttribute('href', `${RUTA}/${ID_POR_REVISAR}`);

    await page.getByRole('button', { name: 'Generar informe' }).click();
    await expect(page.getByText(`Generando el informe de ${CLIENTE_A}… puede tardar hasta un minuto.`)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Generando…' })).toBeDisabled();
    soltar();
    await expect(page).toHaveURL(new RegExp(`${RUTA}/${ID_NUEVO}$`));
    const gen = peticiones.find((p) => p.metodo === 'POST' && p.url.endsWith('/informes'))!;
    expect(Object.keys(gen.body!).sort()).toEqual(['companiaId', 'desde', 'hasta', 'modeloId']);
    expect(gen.body).toMatchObject({ companiaId: 401, modeloId: MODELOS[0].id });
    expect(sinQuery(peticiones)).toBe(true);
  });

  test('errores al generar con copy pulido: 422 sin datos, 429 y 503', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    let respuesta = { status: 422, body: { error: 'INFORME_SIN_DATOS' } as unknown };
    await montarInformes(page, { generar: () => respuesta });
    await page.goto(`${RUTA}/nuevo`);
    await elegirCliente(page, 'Cliente', CLIENTE_A);
    await page.getByLabel('Modelo de informe').selectOption(MODELOS[1].id);
    const generar = page.getByRole('button', { name: /Generar informe|Reintentar/ }).first();

    await generar.click();
    await expect(page.getByText(/no tuvo operación en el periodo elegido/)).toBeVisible();
    respuesta = { status: 429, body: { error: 'Demasiadas solicitudes' } };
    await page.getByRole('button', { name: 'Generar informe' }).click();
    await expect(page.getByText('Ya está generando otro informe. Espere a que termine e intente de nuevo.')).toBeVisible();
    respuesta = { status: 503, body: { error: 'no_disponible' } };
    await page.getByRole('button', { name: 'Generar informe' }).click();
    await expect(page.getByText('No pudimos armar el PDF en este momento. Intente de nuevo en unos minutos.')).toBeVisible();
    await expect(page.getByText(/Demasiadas solicitudes|no_disponible/)).toHaveCount(0);
  });

  test('sin `informes.generar`: aviso en lugar del formulario', async ({ page }) => {
    await loginAs(page, ADMIN_USER, soloLectura());
    await montarInformes(page);
    await page.goto(`${RUTA}/nuevo`);
    await expect(page.getByText('No tiene permiso para generar informes.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Generar informe' })).toHaveCount(0);
  });
});

test.describe('Informes · detalle (Épica #14911)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('por revisar: previa del PDF por blob, editar hallazgos bloquea Confirmar, guardar sube la versión y confirmar', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    const { peticiones } = await montarInformes(page);
    await page.goto(`${RUTA}/${ID_POR_REVISAR}`);

    await expect(page.getByRole('heading', { name: CLIENTE_A, level: 1 })).toBeVisible();
    await expect(estado(page)).toContainText('Por revisar');
    await expect(estado(page)).toContainText(`por ${OPERADOR} · versión 1`);
    // El visor pinta las dos páginas del fixture (pdf.js sobre el objectURL).
    await expect(page.getByRole('region', { name: 'Previa del PDF' }).locator('img')).toHaveCount(2, { timeout: 15_000 });
    const pdfs = peticiones.filter((p) => p.url.endsWith(`/informes/${ID_POR_REVISAR}/pdf`));
    expect(pdfs.length).toBeGreaterThan(0);

    const texto = page.getByLabel('Texto del PDF');
    await expect(texto).toHaveValue(HALLAZGOS_IA);
    await expect(tarjeta(page, 'Hallazgos y recomendaciones')).toContainText('Escritos por la IA. Revíselos antes de confirmar.');
    await texto.fill('Hallazgo revisado por Operaciones.');
    await expect(page.getByText('34 / 4.000')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirmar informe' })).toBeDisabled();
    await expect(page.getByText('Guarde o descarte los cambios de los hallazgos antes de confirmar.')).toBeVisible();

    await page.getByRole('button', { name: 'Guardar y actualizar el PDF' }).click();
    await expect(page.getByText('Hallazgos guardados. El PDF ya está actualizado (versión 2).')).toBeVisible();
    const put = peticiones.find((p) => p.metodo === 'PUT')!;
    expect(put.body).toEqual({ version: 1, hallazgos: 'Hallazgo revisado por Operaciones.' });
    await expect(estado(page)).toContainText('versión 2');

    await page.getByRole('button', { name: 'Confirmar informe' }).click();
    await expect(page.getByText('Informe confirmado. Ya está listo para el cliente.')).toBeVisible();
    await expect(estado(page)).toContainText('Generado');
    await expect(estado(page)).toContainText(`confirmado por ${OPERADOR}`);
    await expect(page.getByRole('button', { name: 'Confirmar informe' })).toHaveCount(0);
    await expect(page.getByText('Cambiar los hallazgos crea una versión nueva del PDF; el informe sigue «Generado».')).toBeVisible();
  });

  test('sin IA: aviso y confirmar con hallazgos vacíos (D-b3); 409 al guardar conserva el texto', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    let conflicto = true;
    await montarInformes(page, {
      // N5: el 409 trae el estado vigente y quién y cuándo guardó.
      hallazgos: () => (conflicto ? { status: 409, body: { error: 'VERSION_DESACTUALIZADA', version: 2, estado: 'por_revisar',
        actualizadoPor: { id: 9, nombre: ANALISTA }, actualizadoEn: '2026-12-11T15:20:00.000Z' } } : { status: 200, body: informe(ID_SIN_IA) }),
      detalle: (id) => ({ status: 200, body: id === ID_SIN_IA && !conflicto
        ? informe(ID_SIN_IA, { hallazgos: 'Texto de otra persona.', hallazgosOrigen: 'editado', version: 2 })
        : LISTA.find((i) => i.id === id)! }),
    });
    await page.goto(`${RUTA}/${ID_SIN_IA}`);
    await expect(page.getByText(/La IA no pudo escribir los hallazgos esta vez/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirmar informe' })).toBeEnabled();

    await page.getByLabel('Texto del PDF').fill('Mi texto.');
    await page.getByRole('button', { name: 'Guardar y actualizar el PDF' }).click();
    await expect(page.getByText(`${ANALISTA} guardó cambios en este informe el 11 dic 2026, 10:20, mientras usted editaba.`, { exact: false })).toBeVisible();
    await expect(page.getByLabel('Texto del PDF')).toHaveValue('Mi texto.');
    await expect(page.getByRole('button', { name: 'Guardar y actualizar el PDF' })).toBeDisabled();
    conflicto = false;
    await page.getByRole('button', { name: 'Cargar la versión actual' }).click();
    await expect(page.getByLabel('Texto del PDF')).toHaveValue('Texto de otra persona.');
    await expect(estado(page)).toContainText('versión 2');
  });

  test('confirmar con 409: dice quién y cuándo desde el cuerpo (N5), sin toast de error, y ofrece recargar', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    let confirmado = false;
    const lecturas: string[] = [];
    page.on('request', (r) => { if (r.method() === 'GET' && r.url().endsWith(`/api/flito/informes/informes/${ID_POR_REVISAR}`)) lecturas.push(r.url()); });
    await montarInformes(page, {
      confirmar: () => {
        confirmado = true;
        return { status: 409, body: { error: 'ESTADO_INVALIDO', version: 1, estado: 'generado',
          actualizadoPor: { id: 9, nombre: ANALISTA }, actualizadoEn: '2026-12-11T15:20:00.000Z' } };
      },
      detalle: (id) => ({ status: 200, body: confirmado
        ? informe(id, { estado: 'generado', confirmadoPor: { id: 9, nombre: ANALISTA }, confirmadoEn: '2026-12-11T15:20:00.000Z' })
        : informe(id) }),
    });
    await page.goto(`${RUTA}/${ID_POR_REVISAR}`);
    await expect(page.getByRole('button', { name: 'Confirmar informe' })).toBeEnabled();
    const antes = lecturas.length;
    await page.getByRole('button', { name: 'Confirmar informe' }).click();
    await expect(estado(page)).toContainText(`${ANALISTA} ya confirmó este informe el 11 dic 2026, 10:20.`);
    await expect(estado(page)).toContainText('Generado');
    await expect(page.getByRole('button', { name: 'Confirmar informe' })).toHaveCount(0);
    await expect(page.getByText('No pudimos confirmar el informe.')).toHaveCount(0);
    expect(lecturas).toHaveLength(antes); // sin otra lectura: lo dice el 409
    await estado(page).getByRole('button', { name: 'Recargar el informe' }).click();
    await expect(estado(page)).toContainText(`confirmado por ${ANALISTA} el 11 dic 2026, 10:20`);
    await expect(estado(page).getByRole('button', { name: 'Recargar el informe' })).toHaveCount(0);
  });

  test('sin permiso de generar: hallazgos en lectura y sin Confirmar; PDF en error no tumba los hallazgos', async ({ page }) => {
    await loginAs(page, ADMIN_USER, soloLectura());
    let pdfFalla = true;
    await montarInformes(page, { pdf: () => (pdfFalla ? { status: 503 } : null) });
    await page.goto(`${RUTA}/${ID_POR_REVISAR}`);
    await expect(page.getByText('No pudimos cargar el PDF. Intente de nuevo.')).toBeVisible();
    await expect(tarjeta(page, 'Hallazgos y recomendaciones')).toContainText('En noviembre se crearon 623 trámites');
    await expect(page.getByLabel('Texto del PDF')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Confirmar informe' })).toHaveCount(0);
    pdfFalla = false;
    await tarjeta(page, 'Previa del PDF').getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('region', { name: 'Previa del PDF' }).locator('img')).toHaveCount(2, { timeout: 15_000 });
  });

  test('404 e id que no es uuid (sin ir al API)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    const { peticiones } = await montarInformes(page);
    await page.goto(`${RUTA}/aaaaaaaa-0000-4000-8000-0000000000ff`);
    await expect(page.getByText('No encontramos este informe.')).toBeVisible();
    const antes = peticiones.length;
    await page.goto(`${RUTA}/no-es-un-id`);
    await expect(page.getByText('No encontramos este informe.')).toBeVisible();
    await page.getByRole('button', { name: 'Ir a Informes' }).click();
    await expect(page).toHaveURL(new RegExp(`${RUTA}$`));
    expect(peticiones.slice(antes).some((p) => p.url.includes('no-es-un-id'))).toBe(false);
  });

  test('móvil 375 px: lista y detalle sin desborde horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, ADMIN_USER, conInformes());
    await montarInformes(page);
    const desborde = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.goto(RUTA);
    await expect(page.getByRole('button', { name: /^Filtros/ })).toBeVisible();
    await expect(page.getByText('Hay 2 informes por revisar.')).toBeVisible();
    expect(await desborde()).toBeLessThanOrEqual(0);
    await page.goto(`${RUTA}/${ID_POR_REVISAR}`);
    await expect(page.getByLabel('Texto del PDF')).toBeVisible();
    expect(await desborde()).toBeLessThanOrEqual(0);
  });
});

// Capturas de la verificación visual (HANDOFF): solo con INFORMES_CAPTURAS_DIR. El tema se fija en `flit-tema`.
test.describe('Informes · capturas (opt-in)', () => {
  test('lista, nuevo y detalle en claro/oscuro/móvil', async ({ page }) => {
    const dir = process.env.INFORMES_CAPTURAS_DIR;
    test.skip(!dir, 'Solo con INFORMES_CAPTURAS_DIR');
    test.setTimeout(180_000);
    await page.addInitScript(() => { localStorage.setItem('flit-tema', sessionStorage.getItem('tema-captura') ?? 'light'); });
    await loginAs(page, ADMIN_USER, conInformes());
    let vacia = false;
    await montarInformes(page, {
      buscar: (b) => (vacia ? { status: 200, body: buscarEnLista(b, []) }
        : b.companiaId === 401 && b.modeloId === MODELOS[0].id
          ? { status: 200, body: { items: [resumen(informe(ID_POR_REVISAR, { periodo: { desde: b.desde, hasta: b.hasta } }))], total: 1, pagina: 1, tamano: b.tamano, porRevisar: porRevisarDe() } }
          : { status: 200, body: buscarEnLista(b) }),
    });
    const tomar = async (nombre: string, ancho: number, alto: number) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${dir}/${nombre}.png`, fullPage: true });
      const d = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(d, `desborde en ${nombre}`).toBeLessThanOrEqual(0);
    };
    const tema = async (t: 'light' | 'dark') => { await page.evaluate((x) => sessionStorage.setItem('tema-captura', x), t); };

    for (const [t, sufijo] of [['light', 'claro'], ['dark', 'oscuro']] as const) {
      await page.goto(RUTA);
      await tema(t);
      await page.reload();
      await expect(page.getByRole('table', { name: 'Informes' }).getByRole('row')).toHaveCount(4);
      await tomar(`informes-lista-1366-${sufijo}`, 1366, 768);
      if (t === 'light') {
        await page.getByRole('table', { name: 'Informes' }).getByRole('row').nth(1).hover();
        await page.screenshot({ path: `${dir}/informes-lista-hover-1366-claro.png` });
        await tomar('informes-lista-375-claro', 375, 812);
        vacia = true;
        await page.reload();
        await expect(page.getByText('Todavía no hay informes.')).toBeVisible();
        await tomar('informes-lista-vacia-1366-claro', 1366, 768);
        await tomar('informes-lista-vacia-375-claro', 375, 812);
        vacia = false;
      }

      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(`${RUTA}/nuevo`);
      await elegirCliente(page, 'Cliente', CLIENTE_SIN_NIT);
      await page.getByLabel('Modelo de informe').selectOption(MODELOS[0].id);
      await tomar(`informes-nuevo-sin-datos-fiscales-1366-${sufijo}`, 1366, 768);
      await elegirCliente(page, 'Cliente', CLIENTE_A);
      await expect(page.getByText(/Ya hay un informe de este cliente/)).toBeVisible();
      await tomar(`informes-nuevo-duplicado-1366-${sufijo}`, 1366, 768);
      if (t === 'light') await tomar('informes-nuevo-duplicado-375-claro', 375, 812);

      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(`${RUTA}/${ID_POR_REVISAR}`);
      await expect(page.getByRole('region', { name: 'Previa del PDF' }).locator('img')).toHaveCount(2, { timeout: 15_000 });
      await tomar(`informes-detalle-por-revisar-1366-${sufijo}`, 1366, 768);
      if (t === 'light') {
        await tomar('informes-detalle-por-revisar-375-claro', 375, 812);
        await page.setViewportSize({ width: 1366, height: 768 });
      }
      await page.goto(`${RUTA}/${ID_SIN_IA}`);
      await expect(page.getByText(/La IA no pudo escribir los hallazgos/)).toBeVisible();
      await expect(page.getByRole('region', { name: 'Previa del PDF' }).locator('img')).toHaveCount(2, { timeout: 15_000 });
      await tomar(`informes-detalle-sin-ia-1366-${sufijo}`, 1366, 768);
      if (t === 'light') await tomar('informes-detalle-sin-ia-375-claro', 375, 812);
    }
  });
});

// ── (c2) Envío al cliente ─────────────────────────────────────────────────────────────────────────────────────────

const panel = (page: Page) => page.getByRole('dialog');
const correosEn = (page: Page, campo: string) => panel(page).getByRole('list', { name: `Correos en ${campo}` }).getByRole('listitem');
/** `n` correos de demo distintos separados por coma (pegar una lista la parte en chips). */
const correosDemo = (n: number, prefijo: string) => Array.from({ length: n }, (_, i) => `${prefijo}${i + 1}@cliente-a.ejemplo.test`).join(',') + ',';
/** Ninguna petición lleva correos en la URL (AGENTS §14). */
const sinCorreosEnUrl = (peticiones: { url: string }[]) => peticiones.every((p) => !decodeURIComponent(p.url).includes('@'));

test.describe('Informes · enviar al cliente (Épica #14911, PR c2)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('generado → panel con la propuesta, chips, validación en línea, body con versión y correos, Enviando… → Enviado', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conEnvio());
    let fase: 'generado' | 'pendiente' | 'enviado' = 'generado';
    let lecturas = 0;
    const { peticiones } = await montarInformes(page, {
      detalle: (id) => {
        if (fase === 'pendiente' && ++lecturas >= 2) fase = 'enviado';
        return { status: 200, body: informe(id, {
          estado: fase === 'enviado' ? 'enviado' : 'generado', version: 2,
          envio: fase === 'generado' ? null : envio({ estado: fase, version: 2, destinatarios: 4, actualizadoEn: '2026-12-11T15:05:00.000Z' }),
        }) };
      },
      enviar: (_id, body) => { fase = 'pendiente'; lecturas = 0; return { status: 202, body: { envio: envio({ version: body.version, destinatarios: 4 }) } }; },
    });
    await page.goto(`${RUTA}/${ID_GENERADO}`);
    await expect(estado(page)).toContainText('Listo para el cliente. Revise la previa y envíelo.');

    await estado(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page)).toContainText(`Destinatarios y mensaje del último informe que se envió a ${CLIENTE_A}. Revíselos antes de enviar.`);
    await expect(correosEn(page, 'Para')).toHaveCount(2);
    await expect(correosEn(page, 'CC')).toHaveCount(1);
    await expect(panel(page)).toContainText('Informe-2026-11-01_2026-11-30.pdf');
    await expect(panel(page)).toContainText('3 destinatarios');

    // Chips: Enter agrega; un correo inválido queda marcado en su sitio y se quita con su «✕».
    const para = panel(page).getByLabel('Para', { exact: true });
    await para.fill('soporte@cliente-a.ejemplo.test');
    await para.press('Enter');
    await para.fill('malo@');
    await para.press('Enter');
    await expect(panel(page).getByText('«malo@» no es un correo válido. Corríjalo o quítelo.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Quitar malo@ de Para' }).click();
    await expect(correosEn(page, 'Para')).toHaveCount(3);
    await expect(panel(page).getByText('3 / 10')).toBeVisible();
    await expect(panel(page)).toContainText('4 destinatarios');

    // Asunto vacío: error en línea y no se llama al API.
    await panel(page).getByLabel('Asunto').fill('');
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page).getByText('Escriba el asunto.')).toBeVisible();
    expect(peticiones.filter((p) => p.url.endsWith('/enviar'))).toHaveLength(0);
    await panel(page).getByLabel('Asunto').fill('Informe de noviembre');
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();

    await expect(panel(page)).toHaveCount(0);
    const post = peticiones.find((p) => p.url.endsWith('/enviar'))!;
    expect(post.body).toEqual({
      version: 2, para: [...CORREOS.a, 'soporte@cliente-a.ejemplo.test'], cc: CORREOS.aCc, asunto: 'Informe de noviembre',
      cuerpo: (envioDetalle().propuesta as { cuerpo: string }).cuerpo,
    });
    expect(sinQuery(peticiones)).toBe(true);
    expect(sinCorreosEnUrl(peticiones)).toBe(true);

    // Encolado: la tarjeta dice «Enviando…» (sin toast) y los hallazgos quedan bloqueados con su motivo.
    await expect(estado(page)).toContainText('Enviando a 4 destinatarios… Puede salir de esta página: el envío sigue.');
    await expect(page.getByLabel('Texto del PDF')).toBeDisabled();
    await expect(page.getByText('No se pueden cambiar los hallazgos mientras se envía el informe.')).toBeVisible();

    // El sondeo (cada 5 s) trae el desenlace: toast y chip «Enviado»; «Reenviar» es secundario.
    await expect(page.getByText('Informe enviado a 4 destinatarios.')).toBeVisible({ timeout: 20_000 });
    await expect(estado(page)).toContainText('Enviado a 4 destinatarios el 11 dic 2026, 10:05.');
    await expect(estado(page).getByRole('button', { name: 'Reenviar' })).toBeVisible();
    await expect(page.getByText(/Cambiar los hallazgos crea la versión 3 del PDF y el informe vuelve a «Generado»: el cliente se queda con la versión 2/)).toBeVisible();
  });

  test('panel: error al cargar con reintento, plantilla con Para vacío y errores del envío que conservan el borrador', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conEnvio());
    // Falla hasta «Reintentar» (un contador no sirve: StrictMode monta el efecto dos veces en dev).
    let fallaLeer = true;
    const respuestas = [
      { status: 503, body: { error: 'CORREO_SIN_REMITENTE' } },
      { status: 503, body: { error: 'CORREO_NO_DISPONIBLE' } },
      { status: 503, body: { error: 'no_disponible' } },
      { status: 429, body: { error: 'Demasiados envíos en poco tiempo.' } },
      { status: 400, body: { error: 'Datos inválidos.', campos: ['para.0'] } },
      { status: 409, body: { error: 'ENVIO_EN_CURSO' } },
    ];
    let envios = 0;
    await montarInformes(page, {
      detalle: (id) => ({ status: 200, body: informe(id, { estado: 'generado' }) }),
      leerEnvio: () => (fallaLeer ? { status: 503, body: { error: 'no_disponible' } } : { status: 200, body: envioDetalle('plantilla') }),
      enviar: () => respuestas[envios++],
    });
    await page.goto(`${RUTA}/${ID_GENERADO}`);
    await estado(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page).getByText('No pudimos cargar los destinatarios. Intente de nuevo.')).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'Enviar al cliente' })).toHaveCount(0);
    fallaLeer = false;
    await panel(page).getByRole('button', { name: 'Reintentar' }).click();

    await expect(panel(page)).toContainText(`Es el primer informe que se envía a ${CLIENTE_A}: escriba a quién va.`);
    await expect(panel(page).getByLabel('Para', { exact: true })).toHaveAttribute('placeholder', 'nombre@empresa.com');
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page).getByText('Escriba al menos un correo en Para.')).toBeVisible();
    await expect(panel(page).getByLabel('Para', { exact: true })).toBeFocused();

    await panel(page).getByLabel('Para', { exact: true }).fill('gerencia@cliente-a.ejemplo.test ');
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page).getByText('Falta configurar el correo remitente y el informe no se envió. Pídale a un administrador que lo guarde en Envío de soportes › Configuración de envíos; mientras tanto puede descargar el PDF.')).toBeVisible();
    await expect(correosEn(page, 'Para')).toHaveCount(1);
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page).getByText('El servidor de correo no está configurado y el informe no se envió. Avise a Tecnología; mientras tanto puede descargar el PDF.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    // Un 503 sin código de correo no afirma nada sobre la configuración.
    await expect(panel(page).getByText('El correo de FLITO no está disponible ahora y el informe no se envió. Avise a soporte; mientras tanto puede descargar el PDF.')).toBeVisible();
    await expect(correosEn(page, 'Para')).toHaveCount(1);
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page).getByText('Ha enviado varios informes seguidos. Espere un minuto e intente de nuevo.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page).getByText('El correo 1 de Para no es válido. Corríjalo o quítelo.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page).getByText('Este informe ya se está enviando. Espere a que termine para enviarlo de nuevo.')).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'Enviar al cliente' })).toHaveCount(0);
    await expect(correosEn(page, 'Para')).toHaveCount(1);
    await panel(page).getByRole('button', { name: 'Cancelar' }).click();
    await expect(panel(page)).toHaveCount(0);
  });

  test('tarjeta de estado: error de envío, reintentando, cambió tras el envío y programado por revisar; sin permiso no hay envío', async ({ page }) => {
    const ID_REINTENTO = 'aaaaaaaa-0000-4000-8000-000000000006';
    const ID_EDITADO = 'aaaaaaaa-0000-4000-8000-000000000007';
    const ID_PROGRAMADO = 'aaaaaaaa-0000-4000-8000-000000000008';
    const DETALLES: Record<string, Record<string, unknown>> = {
      [ID_ERROR_ENVIO]: informe(ID_ERROR_ENVIO, { estado: 'error_envio', envio: envio({ estado: 'error', intentos: 5, errorCodigo: 'INTENTOS_AGOTADOS' }) }),
      [ID_REINTENTO]: informe(ID_REINTENTO, { estado: 'generado', envio: envio({ intentos: 2, proximoIntentoEn: '2026-12-11T15:50:00.000Z', errorCodigo: 'ERROR_SMTP' }) }),
      [ID_EDITADO]: informe(ID_EDITADO, { estado: 'generado', version: 3, enviadoEn: '2026-12-10T15:05:00.000Z',
        envio: envio({ estado: 'enviado', version: 2, destinatarios: 3, actualizadoEn: '2026-12-10T15:05:00.000Z' }) }),
      [ID_PROGRAMADO]: informe(ID_PROGRAMADO, { origen: 'programado', generadoPor: null, programacion: { id: ID_PROG_A } }),
      [ID_ENVIADO]: informe(ID_ENVIADO, { estado: 'enviado', enviadoEn: '2026-12-10T15:05:00.000Z',
        envio: envio({ estado: 'enviado', destinatarios: 1, actualizadoEn: '2026-12-10T15:05:00.000Z' }) }),
    };
    await loginAs(page, ADMIN_USER, conEnvio());
    await montarInformes(page, { detalle: (id) => ({ status: 200, body: DETALLES[id] }) });

    await page.goto(`${RUTA}/${ID_ERROR_ENVIO}`);
    await expect(estado(page)).toContainText('Error de envío');
    await expect(estado(page)).toContainText('No pudimos entregar el correo después de 5 intentos. Revise los destinatarios e intente de nuevo.');
    await expect(estado(page).getByRole('button', { name: 'Reintentar envío' })).toBeVisible();
    await expect(page.getByText('Cambiar los hallazgos crea la versión 2 del PDF y el informe vuelve a «Generado».')).toBeVisible();

    await page.goto(`${RUTA}/${ID_REINTENTO}`);
    await expect(estado(page)).toContainText('El intento 2 no salió. FLITO lo intenta otra vez a las 10:50 a. m. (intento 3 de 5).');
    await expect(estado(page).getByRole('button')).toHaveCount(0);

    await page.goto(`${RUTA}/${ID_EDITADO}`);
    await expect(estado(page)).toContainText('Cambió después del último envío: el cliente tiene la versión 2. Envíele la versión 3 si quiere que la vea.');
    await expect(estado(page)).toContainText('último envío: versión 2, 10 dic 2026, 10:05, a 3 destinatarios');

    await page.goto(`${RUTA}/${ID_ENVIADO}`);
    await expect(estado(page)).toContainText('Enviado a 1 destinatario el 10 dic 2026, 10:05.');
    await estado(page).getByRole('button', { name: 'Reenviar' }).click();
    await expect(panel(page)).toContainText('El cliente ya recibió la versión 1 el 10 dic 2026, 10:05. Se le enviará otra vez.');
    await panel(page).getByRole('button', { name: 'Cancelar' }).click();
    await expect(estado(page).getByRole('button', { name: 'Reenviar' })).toBeFocused();

    await page.goto(`${RUTA}/${ID_PROGRAMADO}`);
    await expect(estado(page)).toContainText('Lo preparó la programación mensual de este cliente.');
    await expect(estado(page).getByRole('link', { name: 'programación mensual' })).toHaveAttribute('href', '/flito/informes/programaciones');

    // Sin `informes.enviar`: la tarjeta lo dice y no ofrece el envío.
    await loginAs(page, ADMIN_USER, conInformes());
    await page.goto(`${RUTA}/${ID_ERROR_ENVIO}`);
    await expect(estado(page)).toContainText('Error de envío');
    await expect(estado(page).getByRole('button', { name: 'Reintentar envío' })).toHaveCount(0);
  });

  test('tope de 10 en Para y en CC, y un correo en los dos: error en línea y no se llama a enviar', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conEnvio());
    const { peticiones } = await montarInformes(page, { detalle: (id) => ({ status: 200, body: informe(id, { estado: 'generado' }) }) });
    const envios = () => peticiones.filter((p) => p.metodo === 'POST' && p.url.endsWith('/enviar')).length;
    await page.goto(`${RUTA}/${ID_GENERADO}`);
    await estado(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(correosEn(page, 'Para')).toHaveCount(2);

    // Para: 2 propuestos + 9 = 11.
    await panel(page).getByLabel('Para', { exact: true }).fill(correosDemo(9, 'para'));
    await expect(correosEn(page, 'Para')).toHaveCount(11);
    await expect(panel(page).getByText('Máximo 10 correos en Para. Quite 1.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page).getByLabel('Para', { exact: true })).toBeFocused();
    expect(envios()).toBe(0);
    await panel(page).getByRole('button', { name: 'Quitar para9@cliente-a.ejemplo.test de Para' }).click();
    await expect(panel(page).getByText(/^Máximo 10 correos en Para/)).toHaveCount(0);

    // CC: 1 propuesto + 10 = 11.
    await panel(page).getByLabel('CC (opcional)').fill(correosDemo(10, 'cc'));
    await expect(correosEn(page, 'CC')).toHaveCount(11);
    await expect(panel(page).getByText('Máximo 10 correos en CC. Quite 1.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    expect(envios()).toBe(0);
    await panel(page).getByRole('button', { name: 'Quitar cc10@cliente-a.ejemplo.test de CC' }).click();
    await expect(panel(page).getByText(/^Máximo 10 correos en CC/)).toHaveCount(0);

    // Un correo de Para repetido en CC.
    await panel(page).getByRole('button', { name: 'Quitar cc9@cliente-a.ejemplo.test de CC' }).click();
    await panel(page).getByLabel('CC (opcional)').fill(`${CORREOS.a[0]},`);
    await expect(panel(page).getByText(`«${CORREOS.a[0]}» ya está en Para. Un correo va solo en Para o en CC.`)).toBeVisible();
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    expect(envios()).toBe(0);

    // Con 10 + 10 sin repetidos sí sale (el tope es 10, no menos).
    await panel(page).getByRole('button', { name: `Quitar ${CORREOS.a[0]} de CC` }).click();
    await panel(page).getByLabel('CC (opcional)').fill('cc9@cliente-a.ejemplo.test,');
    await expect(correosEn(page, 'Para')).toHaveCount(10);
    await expect(correosEn(page, 'CC')).toHaveCount(10);
    await panel(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(panel(page)).toHaveCount(0);
    expect(envios()).toBe(1);
  });

  test('lista: el filtro de estado ofrece «Enviado» y «Error de envío» y viaja en el body', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conEnvio());
    const { peticiones } = await montarInformes(page);
    await page.goto(RUTA);
    await page.getByLabel('Estado').selectOption('error_envio');
    await expect.poll(() => peticiones.filter((p) => p.url.endsWith('/informes/buscar')).at(-1)?.body?.estado).toBe('error_envio');
    await page.getByLabel('Estado').selectOption('enviado');
    await expect.poll(() => peticiones.filter((p) => p.url.endsWith('/informes/buscar')).at(-1)?.body?.estado).toBe('enviado');
    expect(sinQuery(peticiones)).toBe(true);
  });
});

// ── (c2) Programaciones ───────────────────────────────────────────────────────────────────────────────────────────

const RUTA_PROG = '/flito/informes/programaciones';
const tablaProg = (page: Page) => page.getByRole('table', { name: 'Programaciones de informes' });

test.describe('Informes · programaciones (Épica #14911, PR c2)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('lista: pestañas, aviso de atención (sin filtros), columnas sin direcciones, filtro en el body', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conEnvio());
    const { peticiones } = await montarInformes(page);
    await page.goto(RUTA);
    await page.getByRole('link', { name: 'Programaciones' }).click();
    await expect(page).toHaveURL(new RegExp(`${RUTA_PROG}$`));

    await expect(page.getByText('1 programación activa no está generando informes.')).toBeVisible();
    await expect(tablaProg(page).getByRole('row')).toHaveCount(4);
    const t = tablaProg(page);
    await expect(t).toContainText('3 destinatarios');
    await expect(t).toContainText('1 destinatario');
    await expect(t).toContainText('Día 5 de cada mes, 7:00 a. m.');
    await expect(t).toContainText('5 ene 2027, 7:00 a. m.');
    await expect(t).toContainText('Periodo: Diciembre 2026');
    await expect(t).toContainText('Informe generado');
    await expect(t).toContainText('Sin modelo válido');
    await expect(t).toContainText(`Era «${MODELOS[1].nombre}»`);
    await expect(t).toContainText('No genera hasta que tenga un modelo.');
    await expect(t).toContainText('En pausa');
    await expect(t).toContainText('Todos los días, 6:00 a. m.');
    await expect(t).toContainText('Todavía no ha generado ningún informe.');
    await expect(t).not.toContainText('@');

    await elegirCliente(page, 'Cliente', CLIENTE_B);
    await expect(t.getByRole('row')).toHaveCount(2);
    // N-c2: el aviso cuenta sin filtros (llega en la misma respuesta).
    await expect(page.getByText('1 programación activa no está generando informes.')).toBeVisible();
    expect(peticiones.filter((p) => p.url.endsWith('/programaciones/buscar')).at(-1)!.body).toEqual({ pagina: 1, tamano: 25, companiaId: 402 });
    await page.getByRole('button', { name: 'Limpiar filtro' }).click();
    await expect(t.getByRole('row')).toHaveCount(4);
    expect(sinQuery(peticiones)).toBe(true);

    await t.getByRole('button', { name: 'Ver el informe' }).click();
    await expect(page).toHaveURL(new RegExp(`${RUTA}/${ID_POR_REVISAR}$`));
  });

  test('vacía, error con reintento y sin permiso de programar (sin pestañas y con aviso)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conEnvio());
    let modo: 'error' | 'vacia' = 'error';
    await montarInformes(page, {
      buscarProgramaciones: (b) => (modo === 'error' ? { status: 500, body: { error: 'x' } } : { status: 200, body: buscarProgramacionesEn(b, []) }),
    });
    await page.goto(RUTA_PROG);
    await expect(page.getByText('No pudimos cargar las programaciones. Intente de nuevo.')).toBeVisible();
    modo = 'vacia';
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Todavía no hay programaciones.')).toBeVisible();
    await expect(page.getByText('Cree una para que FLITO prepare el informe de un cliente en cada corte. Usted lo revisa y lo envía.')).toBeVisible();

    await loginAs(page, ADMIN_USER, conInformes());
    await page.goto(RUTA);
    await expect(page.getByRole('heading', { name: 'Informes', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Programaciones' })).toHaveCount(0);
    await page.goto(RUTA_PROG);
    await expect(page.getByText('No tiene permiso para programar informes.')).toBeVisible();
  });

  test('nueva: defectos, resumen del corte, validación, variable inválida, 409 duplicada y crear con el body correcto', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conEnvio());
    let creaciones = 0;
    const { peticiones } = await montarInformes(page, {
      guardarProgramacion: (body, id) => (id === null && ++creaciones === 1
        ? { status: 409, body: { error: 'PROGRAMACION_DUPLICADA' } }
        : { status: 201, body: { ...PROGRAMACIONES[0], ...body, id: 'bbbbbbbb-0000-4000-8000-000000000009' } }),
    });
    await page.goto(RUTA_PROG);
    await page.getByRole('button', { name: 'Nueva programación' }).first().click();
    await expect(panel(page).getByRole('heading', { name: 'Nueva programación' })).toBeVisible();
    await expect(panel(page).getByLabel('Frecuencia')).toHaveValue('mensual');
    await expect(panel(page).getByLabel('Día')).toHaveValue('5');
    await expect(panel(page).getByLabel('Hora')).toHaveValue('7');
    await expect(panel(page)).toContainText('Día 5 de cada mes, 7:00 a. m.');
    await expect(panel(page)).toContainText('Cada informe cubre el mes anterior completo.');
    await expect(panel(page)).toContainText('No genera informes de periodos que ya pasaron: para esos, use «Nuevo informe».');
    await expect(panel(page)).toContainText('Cada informe queda «Por revisar»: nada se envía al cliente sin que alguien lo confirme y lo envíe.');
    await expect(panel(page).getByLabel('Mensaje')).toHaveValue(/^Buenos días:\n\nAdjuntamos el informe de operación de \{cliente\} del \{periodo\}\./);
    await expect(panel(page).getByLabel('Mensaje')).toHaveValue(/Si tiene preguntas, escríbale a su asesor de FLIT: este correo no recibe respuestas\.\n\nCordialmente,\nEquipo de Operaciones FLIT$/);

    await panel(page).getByRole('button', { name: 'Crear programación' }).click();
    await expect(panel(page).getByText('Elija el cliente.')).toBeVisible();
    await expect(panel(page).getByText('Elija el modelo del informe.')).toBeVisible();
    await expect(panel(page).getByText('Escriba al menos un correo en Para.')).toBeVisible();

    await panel(page).getByLabel('Cliente').click();
    await page.getByRole('option', { name: new RegExp(CLIENTE_A) }).click();
    // Solo los modelos que permiten programación.
    await expect(panel(page).getByLabel('Modelo').locator('option')).toHaveCount(2);
    await panel(page).getByLabel('Modelo').selectOption(MODELOS[0].id);
    await expect(panel(page)).toContainText(`Así se verá: Informe de operación — ${CLIENTE_A} —`);
    await panel(page).getByLabel('Para', { exact: true }).fill('gerencia@cliente-a.ejemplo.test,');
    await panel(page).getByLabel('Asunto').fill('Informe de {mes}');
    await panel(page).getByRole('button', { name: 'Crear programación' }).click();
    await expect(panel(page).getByText('{mes} no es una variable válida. Use {cliente}, {periodo}, {desde} o {hasta}.')).toBeVisible();
    await panel(page).getByLabel('Asunto').fill('Informe de {periodo}');

    await panel(page).getByRole('button', { name: 'Crear programación' }).click();
    await expect(panel(page).getByText(`${CLIENTE_A} ya tiene una programación mensual con el modelo «${MODELOS[0].nombre}». Edítela en lugar de crear otra.`)).toBeVisible();

    await panel(page).getByLabel('Frecuencia').selectOption('trimestral');
    await expect(panel(page)).toContainText('Día 5 de enero, abril, julio y octubre, 7:00 a. m.');
    await panel(page).getByRole('button', { name: 'Crear programación' }).click();
    await expect(page.getByText('Programación creada. Primer informe: 5 ene 2027, 7:00 a. m.')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    const post = peticiones.filter((p) => p.metodo === 'POST' && p.url.endsWith('/programaciones')).at(-1)!;
    expect(post.body).toMatchObject({
      companiaId: 401, modeloId: MODELOS[0].id, frecuencia: 'trimestral', diaDelMes: 5, hora: 7, activa: true,
      para: ['gerencia@cliente-a.ejemplo.test'], cc: [], asunto: 'Informe de {periodo}',
    });
    expect(sinCorreosEnUrl(peticiones)).toBe(true);
  });

  test('editar sin modelo válido, cliente sin datos fiscales, pausar/reanudar por el menú y eliminar', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conEnvio());
    let fallaA = true;
    let borrados = 0;
    const { peticiones } = await montarInformes(page, {
      programacion: (id) => (id === ID_PROG_A && fallaA ? { status: 500, body: { error: 'x' } } : { status: 200, body: PROGRAMACIONES.find((p) => p.id === id) }),
      borrarProgramacion: () => (++borrados === 1 ? { status: 500, body: { error: 'x' } } : { status: 204, body: null }),
    });
    await page.goto(RUTA_PROG);

    // Error al abrir la edición → Reintentar.
    await tablaProg(page).getByRole('row').nth(1).click();
    await expect(panel(page).getByText('No pudimos cargar la programación. Intente de nuevo.')).toBeVisible();
    fallaA = false;
    await panel(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(panel(page).getByRole('heading', { name: 'Editar programación' })).toBeVisible();
    await expect(panel(page)).toContainText('El cliente no se cambia. Para otro cliente, cree otra programación.');
    await expect(panel(page)).toContainText('Próximo informe: 5 ene 2027, 7:00 a. m., con el periodo diciembre 2026.');
    await panel(page).getByLabel('Hora').selectOption('8');
    await expect(panel(page).getByText('Al cambiar la frecuencia, el día o la hora, la programación empieza de nuevo desde el próximo corte.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Cancelar' }).click();

    // Sin modelo válido: lo dice al abrir, sin esperar al guardar.
    await tablaProg(page).getByRole('row').nth(2).click();
    await expect(panel(page).getByText('El modelo de esta programación se eliminó. Elija otro para que vuelva a generar informes.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Cancelar' }).click();

    // Cliente sin datos fiscales: se avisa antes de llamar al API.
    await page.getByRole('button', { name: 'Nueva programación' }).first().click();
    await panel(page).getByLabel('Cliente').click();
    await page.getByRole('option', { name: new RegExp(CLIENTE_SIN_NIT) }).click();
    await panel(page).getByLabel('Modelo').selectOption(MODELOS[0].id);
    await panel(page).getByLabel('Para', { exact: true }).fill('a@cliente-c.ejemplo.test ');
    await panel(page).getByRole('button', { name: 'Crear programación' }).click();
    await expect(panel(page).getByText(/Este cliente no tiene documento o nombre registrados/)).toBeVisible();
    await expect(panel(page).getByRole('link', { name: 'Abrir Clientes' })).toHaveAttribute('href', '/clients');
    expect(peticiones.filter((p) => p.metodo === 'POST' && p.url.endsWith('/programaciones'))).toHaveLength(0);
    await panel(page).getByRole('button', { name: 'Cancelar' }).click();

    // Pausar (lee la programación y manda el cuerpo completo con `activa: false`).
    await page.getByRole('button', { name: `Acciones de la programación de ${CLIENTE_A}` }).click();
    await page.getByRole('menuitem', { name: 'Pausar' }).click();
    await expect(page.getByText('Programación en pausa. No generará informes hasta que la reanude.')).toBeVisible();
    const put = peticiones.filter((p) => p.metodo === 'PUT' && p.url.endsWith(`/programaciones/${ID_PROG_A}`)).at(-1)!;
    expect(put.body).toMatchObject({ activa: false, para: CORREOS.a, cc: CORREOS.aCc, modeloId: MODELOS[0].id });
    await page.getByRole('button', { name: `Acciones de la programación de ${CLIENTE_SIN_NIT}` }).click();
    await page.getByRole('menuitem', { name: /^Reanudar/ }).click();
    await expect(page.getByText(/^Programación reanudada\./)).toBeVisible();

    // Eliminar: el error queda en el modal; el segundo intento borra.
    await page.getByRole('button', { name: `Acciones de la programación de ${CLIENTE_A}` }).click();
    await page.getByRole('menuitem', { name: 'Eliminar' }).click();
    await expect(panel(page)).toContainText(`${CLIENTE_A} deja de tener el informe mensual «${MODELOS[0].nombre}» (día 5 de cada mes, 7:00 a. m.).`);
    await panel(page).getByRole('button', { name: 'Eliminar programación' }).click();
    await expect(panel(page).getByText('No pudimos eliminar la programación. Intente de nuevo.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Eliminar programación' }).click();
    await expect(page.getByText('Programación eliminada.')).toBeVisible();
    expect(sinCorreosEnUrl(peticiones)).toBe(true);
  });

  test('panel: tope de 10 en Para y en CC, y un correo en los dos, sin llamar a crear', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conEnvio());
    const { peticiones } = await montarInformes(page);
    const creaciones = () => peticiones.filter((p) => p.metodo === 'POST' && p.url.endsWith('/programaciones')).length;
    await page.goto(RUTA_PROG);
    await page.getByRole('button', { name: 'Nueva programación' }).first().click();
    await panel(page).getByLabel('Cliente').click();
    await page.getByRole('option', { name: new RegExp(CLIENTE_A) }).click();
    await panel(page).getByLabel('Modelo').selectOption(MODELOS[0].id);

    await panel(page).getByLabel('Para', { exact: true }).fill(correosDemo(11, 'para'));
    await expect(correosEn(page, 'Para')).toHaveCount(11);
    await expect(panel(page).getByText('Máximo 10 correos en Para. Quite 1.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Crear programación' }).click();
    expect(creaciones()).toBe(0);
    await panel(page).getByRole('button', { name: 'Quitar para11@cliente-a.ejemplo.test de Para' }).click();

    await panel(page).getByLabel('CC (opcional)').fill(correosDemo(11, 'cc'));
    await expect(panel(page).getByText('Máximo 10 correos en CC. Quite 1.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Crear programación' }).click();
    expect(creaciones()).toBe(0);
    await panel(page).getByRole('button', { name: 'Quitar cc11@cliente-a.ejemplo.test de CC' }).click();

    await panel(page).getByRole('button', { name: 'Quitar cc10@cliente-a.ejemplo.test de CC' }).click();
    await panel(page).getByLabel('CC (opcional)').fill('para1@cliente-a.ejemplo.test,');
    await expect(panel(page).getByText('«para1@cliente-a.ejemplo.test» ya está en Para. Un correo va solo en Para o en CC.')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Crear programación' }).click();
    expect(creaciones()).toBe(0);

    await panel(page).getByRole('button', { name: 'Quitar para1@cliente-a.ejemplo.test de CC' }).click();
    await panel(page).getByRole('button', { name: 'Crear programación' }).click();
    await expect(page.getByText(/^Programación creada\./)).toBeVisible();
    expect(creaciones()).toBe(1);
  });

  test('móvil 375 px: programaciones, panel y envío sin desborde horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, ADMIN_USER, conEnvio());
    await montarInformes(page, { detalle: (id) => ({ status: 200, body: informe(id, { estado: 'generado' }) }) });
    const desborde = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.goto(RUTA_PROG);
    await expect(page.getByText(CLIENTE_A).first()).toBeVisible();
    expect(await desborde()).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Nueva programación' }).first().click();
    await expect(panel(page).getByLabel('Frecuencia')).toBeVisible();
    expect(await desborde()).toBeLessThanOrEqual(0);
    await page.goto(`${RUTA}/${ID_GENERADO}`);
    await estado(page).getByRole('button', { name: 'Enviar al cliente' }).click();
    await expect(correosEn(page, 'Para')).toHaveCount(2);
    expect(await desborde()).toBeLessThanOrEqual(0);
  });
});

// Capturas (c2) de la verificación visual (HANDOFF): solo con INFORMES_CAPTURAS_DIR.
test.describe('Informes · capturas (c2, opt-in)', () => {
  test('enviar, tarjeta en error de envío, programaciones y nueva programación en claro/oscuro/móvil', async ({ page }) => {
    const dir = process.env.INFORMES_CAPTURAS_DIR;
    test.skip(!dir, 'Solo con INFORMES_CAPTURAS_DIR');
    test.setTimeout(180_000);
    await page.addInitScript(() => { localStorage.setItem('flit-tema', sessionStorage.getItem('tema-captura') ?? 'light'); });
    await loginAs(page, ADMIN_USER, conEnvio());
    await montarInformes(page, {
      detalle: (id) => ({ status: 200, body: id === ID_ERROR_ENVIO
        ? informe(id, { estado: 'error_envio', version: 2, enviadoEn: '2026-12-01T15:05:00.000Z', envio: envio({ estado: 'error', version: 2, intentos: 5, errorCodigo: 'INTENTOS_AGOTADOS' }) })
        : informe(id, { estado: 'generado', version: 2 }) }),
    });
    const tomar = async (nombre: string, ancho: number, alto: number) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${dir}/${nombre}.png`, fullPage: true });
      const d = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(d, `desborde en ${nombre}`).toBeLessThanOrEqual(0);
    };
    const tema = async (t: 'light' | 'dark') => { await page.evaluate((x) => sessionStorage.setItem('tema-captura', x), t); };

    for (const [t, sufijo] of [['light', 'claro'], ['dark', 'oscuro']] as const) {
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(`${RUTA}/${ID_GENERADO}`);
      await tema(t);
      await page.reload();
      await estado(page).getByRole('button', { name: 'Enviar al cliente' }).click();
      await expect(correosEn(page, 'Para')).toHaveCount(2);
      await panel(page).getByLabel('Para', { exact: true }).fill('gerencia@cliente-a');
      await panel(page).getByLabel('Para', { exact: true }).press('Enter');
      await tomar(`c2-enviar-1366-${sufijo}`, 1366, 768);
      if (t === 'light') await tomar('c2-enviar-375-claro', 375, 812);

      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(`${RUTA}/${ID_ERROR_ENVIO}`);
      await expect(estado(page)).toContainText('Error de envío');
      await expect(page.getByRole('region', { name: 'Previa del PDF' }).locator('img')).toHaveCount(2, { timeout: 15_000 });
      await tomar(`c2-estado-error-envio-1366-${sufijo}`, 1366, 768);
      if (t === 'light') await tomar('c2-estado-error-envio-375-claro', 375, 812);

      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(RUTA_PROG);
      await expect(tablaProg(page).getByRole('row')).toHaveCount(4);
      await tomar(`c2-programaciones-1366-${sufijo}`, 1366, 768);
      if (t === 'light') await tomar('c2-programaciones-375-claro', 375, 812);

      await page.setViewportSize({ width: 1366, height: 768 });
      await page.getByRole('button', { name: 'Nueva programación' }).first().click();
      await panel(page).getByLabel('Cliente').click();
      await page.getByRole('option', { name: new RegExp(CLIENTE_A) }).click();
      await panel(page).getByLabel('Modelo').selectOption(MODELOS[0].id);
      await panel(page).getByLabel('Para', { exact: true }).fill('gerencia@cliente-a.ejemplo.test ');
      await tomar(`c2-programacion-nueva-1366-${sufijo}`, 1366, 768);
      if (t === 'light') await tomar('c2-programacion-nueva-375-claro', 375, 812);
    }
  });
});
