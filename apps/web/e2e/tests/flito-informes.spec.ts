// FLITO — «Informes» (Épica #14911, PR b, bloque B2). Lista con filtros en el body, «Nuevo informe» en una página
// (D-b1) con avisos de datos fiscales (D-b5) y de duplicado (D-b6), y detalle con la previa del PDF por blob (N6),
// hallazgos editables con control de versión (D-b3/D-b4, N5) y «Confirmar informe». UX
// `docs/ux/epica-14911-informes.md` §3–§5; maqueta aprobada `docs/ux/maquetas/epica-14911-informes/`.
//
// Mock total de `/api/flito/informes` (`helpers/informes-demo.ts`): el API de la rama responde 501. Datos ficticios.
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER } from '../helpers/auth';
import {
  ANALISTA, CLIENTE_A, CLIENTE_B, CLIENTE_SIN_NIT, HALLAZGOS_IA, ID_GENERADO, ID_NUEVO, ID_POR_REVISAR, ID_SIN_IA, LISTA, MODELOS,
  OPERADOR, buscarEnLista, conInformes, informe, montarInformes, porRevisarDe, resumen, sinQuery, soloLectura,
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
