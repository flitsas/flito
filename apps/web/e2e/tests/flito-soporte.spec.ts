// Épica #15202 (PR 4) — Soporte: bandeja, crear ticket y ficha del ticket. API simulada con concurrencia por versión (`helpers/soporte.ts`).
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER } from '../helpers/auth';
import { cargarAxe, correrAxe, esperarSinViolacionesGraves } from '../helpers/axe';
import { agente, CREAR, evento, JULIAN, jsonSoporte, mockSoporte, OPERAR, OSCAR, TICKETS, VER } from '../helpers/soporte';

const BANDEJA = '/flito/soporte';
const FICHA = `${BANDEJA}/tickets`;
const toast = (page: Page, texto: string | RegExp) => expect(page.getByRole('status').filter({ hasText: texto }).first()).toBeVisible();
const fila = (page: Page, numero: number) => page.getByRole('row').filter({ hasText: String(numero) });
const bitacora = (page: Page) => page.getByRole('list', { name: /^Bitácora/ });

test.describe('Soporte — bandeja', () => {
  test('bloques en su orden, cuentas y resueltos aparte; se entra desde el menú', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, ADMIN_USER);
    await page.goto(BANDEJA);
    await expect(page.getByRole('heading', { name: 'Soporte', level: 1 })).toBeVisible();
    await expect(page.locator('th[scope="rowgroup"]')).toHaveText([/^Nadie los ha tomado · 3\s*El más antiguo espera hace 1 día y 1 h$/, 'En curso · 2', 'En espera · 1']);
    await expect(fila(page, 100044)).toContainText('Responsable inactivo');
    await expect(fila(page, 100040)).toHaveCount(0);
    await expect(page.getByText('Laura Peña Ficticia')).toHaveCount(0);
    await expect(page.getByText(/ANS|vencid|incidente|próximamente/i)).toHaveCount(0);

    await page.getByRole('group', { name: 'Filtrar por estado' }).getByRole('button', { name: /Resuelto/ }).click();
    await expect(page.locator('th[scope="rowgroup"]')).toHaveText(['Resueltos en los últimos 30 días · 1']);
    expect(m.pedidos.filter((p) => p.ruta === '/buscar').at(-1)!.cuerpo).toMatchObject({ estados: ['resuelto'], resueltosDesde: expect.any(String) });

    await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name: 'Operaciones', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Soporte', exact: true })).toHaveAttribute('href', BANDEJA);
  });

  test('cargando, error con reintento, vacío y filtro sin resultados', async ({ page }) => {
    const m = await mockSoporte(page, []);
    await loginAs(page, agente());
    let soltar = () => {};
    const espera = new Promise<void>((ok) => { soltar = ok; });
    m.fallar.set('/buscar', async (r) => { await espera; await r.fulfill(jsonSoporte({ error: 'x' }, 500)); });
    await page.goto(BANDEJA);
    await expect(page.getByRole('status', { name: 'Cargando los tickets' })).toBeVisible();
    await expect(page.getByRole('searchbox')).toBeVisible();
    soltar();
    await expect(page.getByText('No pudimos cargar los tickets.')).toBeVisible();
    m.fallar.clear();
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Todavía no hay tickets. Llegan solos desde los sistemas conectados, y también puedes crear uno aquí.')).toBeVisible();

    await page.getByRole('searchbox').fill('zzz');
    await expect(page.getByText('Ningún ticket coincide con lo que buscas. Quita un filtro o cambia la búsqueda.')).toBeVisible();
    await page.getByRole('button', { name: 'Quitar filtros' }).click();
    await expect(page.getByRole('searchbox')).toHaveValue('');
    await expect(page.getByText(/^Todavía no hay tickets/)).toBeVisible();
  });

  test('lo que se busca viaja en el cuerpo, nunca en la dirección', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    await page.getByRole('searchbox').fill('Laura Peña');
    await expect.poll(() => m.pedidos.at(-1)!.cuerpo.texto).toBe('Laura Peña');
    await page.getByRole('radio', { name: 'Míos' }).or(page.getByRole('button', { name: 'Míos' })).first().click();
    await expect.poll(() => m.pedidos.at(-1)!.cuerpo.responsable).toBe('mios');
    expect(page.url()).toMatch(/\/flito\/soporte$/);
    expect(m.pedidos.every((p) => !/laura/i.test(p.ruta))).toBe(true);
  });

  test('filtro por responsable: reemplaza a «Míos» y se quita con su chip', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    await expect(fila(page, 100042)).toBeVisible();
    expect(m.pedidos.some((p) => p.ruta === '/asignables')).toBe(false);
    await page.getByRole('button', { name: /^Filtros/ }).click();
    await page.getByRole('button', { name: /^Filtrar por responsable/ }).click();
    await page.getByRole('radio', { name: JULIAN.nombre! }).click();
    await expect.poll(() => m.pedidos.filter((p) => p.ruta === '/buscar').at(-1)!.cuerpo.responsable).toEqual({ asignableId: JULIAN.id });
    await expect(fila(page, 100042)).toHaveCount(0);
    await page.getByRole('button', { name: /Quitar.*Julián Ejemplo/ }).click();
    await expect(fila(page, 100042)).toBeVisible();
  });

  test('Tomar: queda a tu nombre, lo dice y el foco sigue al ticket', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    await page.getByRole('button', { name: 'Tomar el ticket 100042' }).click();
    await toast(page, 'Tomaste el ticket 100042. Quedó En gestión.');
    expect(m.pedidos.find((p) => p.ruta.endsWith('/asignar'))!.cuerpo).toEqual({ version: 1, aMi: true });
    await expect(page.getByRole('button', { name: 'Tomar el ticket 100042' })).toHaveCount(0);
    await expect(page.locator('#ticket-100042')).toBeFocused();
  });

  test('Tomar uno que otra persona ya tomó: dice quién y refresca', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    await expect(fila(page, 100042)).toBeVisible();
    m.cambioAjeno(100042, { estado: 'en_gestion', responsable: { id: JULIAN.id, nombre: JULIAN.nombre, activo: true, acceso: 'con_acceso' } }, { tipo: 'asignacion' });
    await page.getByRole('button', { name: 'Tomar el ticket 100042' }).click();
    await expect(page.getByText('Julián Ejemplo ya tomó este ticket.')).toBeVisible();
    await expect(fila(page, 100042)).toContainText('Julián Ejemplo');
  });

  test('Asignar a alguien sin cuenta: avisa del enlace y, si el ticket cambió, conserva el mensaje', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    await page.getByRole('button', { name: 'Acciones del ticket 100043' }).click();
    await page.getByRole('menuitem', { name: 'Asignar', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Asignar ticket' });
    await modal.getByLabel('Buscar persona').fill('oscar');
    await modal.getByRole('radio', { name: /Óscar Muestra/ }).check({ force: true });
    await expect(modal.getByText('Óscar no tiene cuenta en FLITO. Le llega un correo con un enlace seguro para ver este ticket y responder.')).toBeVisible();
    await modal.getByLabel(/^Mensaje para esa persona/).fill('Revisa la placa.');

    m.cambioAjeno(100043, { prioridad: 'alta' }, { tipo: 'clasificacion', campo: 'prioridad' });
    await modal.getByRole('button', { name: 'Asignar a Óscar' }).click();
    await expect(modal.getByText('Este ticket cambió mientras lo tenías abierto.')).toBeVisible();
    await expect(modal.getByLabel(/^Mensaje para esa persona/)).toHaveValue('Revisa la placa.');
    await modal.getByRole('button', { name: 'Asignar a Óscar' }).click();
    await toast(page, 'Asignaste el ticket 100043 a Óscar Muestra.');
    expect(m.pedidos.filter((p) => p.ruta.endsWith('/asignar')).at(-1)!.cuerpo).toEqual({ version: 2, asignableId: OSCAR.id, mensaje: 'Revisa la placa.' });
  });
});

test.describe('Soporte — crear ticket', () => {
  test('errores por campo con foco en el primero; el reintento conserva lo escrito y la misma clave', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    await page.getByRole('button', { name: 'Crear ticket' }).click();
    const modal = page.getByRole('dialog', { name: 'Crear ticket' });
    await modal.getByRole('button', { name: 'Crear ticket' }).click();
    for (const e of ['Elige el sistema donde pasó.', 'Escribe un título.', 'Cuenta qué pasó.', 'Escribe el nombre.', 'Escribe el correo.']) await expect(modal.getByText(e)).toBeVisible();
    await expect(modal.getByLabel('Sistema')).toBeFocused();
    expect(m.pedidos.some((p) => p.ruta === '/')).toBe(false);

    await modal.getByLabel('Sistema').selectOption({ label: 'FLIT 2' });
    await modal.getByLabel('Título').fill('No abre el recibo');
    await modal.getByLabel('Detalle').fill('Al abrir el recibo sale una página en blanco.');
    await modal.getByLabel('Nombre').fill('Laura Peña Ficticia');
    await modal.getByLabel('Correo').fill('laura');
    await modal.getByRole('button', { name: 'Crear ticket' }).click();
    await expect(modal.getByText('Revisa el correo: debe tener la forma nombre@dominio.com.')).toBeVisible();
    await expect(modal.getByLabel('Correo')).toBeFocused();
    await modal.getByLabel('Correo').fill('laura.pena@correo.test');

    await modal.getByRole('button', { name: /Agregar más datos/ }).click();
    await modal.locator('input[type="file"]').setInputFiles({ name: 'hoja.xlsx', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x') });
    await expect(modal.getByText('Ese archivo no se puede subir. Usa PDF, JPG o PNG de hasta 10 MB.')).toBeVisible();
    await modal.locator('input[type="file"]').setInputFiles({ name: 'evidencia.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });

    m.fallar.set('/', (r) => r.fulfill(jsonSoporte({ error: 'Texto técnico que no debe verse.' }, 500)));
    await modal.getByRole('button', { name: 'Crear ticket' }).click();
    await expect(modal.getByText('No pudimos crear el ticket. Inténtalo de nuevo: lo que escribiste sigue aquí.')).toBeVisible();
    m.fallar.clear();
    await expect(modal.getByLabel('Título')).toHaveValue('No abre el recibo');
    await modal.getByRole('button', { name: 'Crear ticket' }).click();
    await toast(page, 'Creaste el ticket 100078. Le avisaremos a Laura por correo.');
    await expect(modal).toHaveCount(0);
    await expect(fila(page, 100078)).toBeVisible();

    const envios = m.pedidos.filter((p) => p.ruta === '/').map((p) => p.cuerpo.claveIdempotencia);
    expect(envios).toHaveLength(2);
    expect(new Set(envios).size).toBe(1);
    expect(m.pedidos.filter((p) => /\/adjuntos$/.test(p.ruta))).toHaveLength(1);
  });

  test('si el correo no va a salir no lo promete; «Lo reporto yo» llena los datos', async ({ page }) => {
    const m = await mockSoporte(page);
    m.impedimento = 'envio_apagado';
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    await page.getByRole('button', { name: 'Crear ticket' }).click();
    const modal = page.getByRole('dialog', { name: 'Crear ticket' });
    await modal.getByRole('button', { name: 'Lo reporto yo' }).click();
    await expect(modal.getByLabel('Nombre')).toHaveValue('Marta Prueba');
    await expect(modal.getByLabel('Correo')).toHaveValue('marta.prueba@correo.test');
    await modal.getByLabel('Sistema').selectOption({ label: 'Quala' });
    await modal.getByLabel('Título').fill('Prueba sin correo');
    await modal.getByLabel('Detalle').fill('Un detalle suficientemente largo.');
    await modal.getByRole('button', { name: 'Crear ticket' }).click();
    await toast(page, 'Creaste el ticket 100078.');
    await expect(page.getByText('Le avisaremos')).toHaveCount(0);
  });

  test('cerrar con texto pide confirmación y seguir escribiendo no pierde nada', async ({ page }) => {
    await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    const abrir = page.getByRole('button', { name: 'Crear ticket' });
    await abrir.click();
    const modal = page.getByRole('dialog', { name: 'Crear ticket' });
    await modal.getByLabel('Título').fill('A medias');
    await page.keyboard.press('Escape');
    const pregunta = page.getByRole('dialog', { name: '¿Salir sin guardar?' });
    await expect(pregunta.getByText('Se pierde lo que escribiste.')).toBeVisible();
    await pregunta.getByRole('button', { name: 'Seguir escribiendo' }).click();
    await expect(modal.getByLabel('Título')).toHaveValue('A medias');
    await modal.getByRole('button', { name: 'Volver' }).click();
    await pregunta.getByRole('button', { name: 'Salir sin guardar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(abrir).toBeFocused();
  });
});

test.describe('Soporte — ficha del ticket', () => {
  test('cargando, error con reintento y ticket que no existe', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    let soltar = () => {};
    const espera = new Promise<void>((ok) => { soltar = ok; });
    m.fallar.set('/numero/100042', async (r) => { await espera; await r.fulfill(jsonSoporte({ error: 'x' }, 500)); });
    await page.goto(`${FICHA}/100042`);
    await expect(page.getByRole('status', { name: 'Cargando el ticket' })).toBeVisible();
    soltar();
    await expect(page.getByText('No pudimos cargar el ticket.')).toBeVisible();
    m.fallar.clear();
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('heading', { name: '100042 · No puedo descargar el SOAT' })).toBeVisible();
    for (const n of ['999999', 'abc']) {
      await page.goto(`${FICHA}/${n}`);
      await expect(page.getByText('No encontramos este ticket. Revisa el número o búscalo en la bandeja.')).toBeVisible();
    }
    await page.getByRole('link', { name: 'Ir a la bandeja' }).click();
    await expect(page).toHaveURL(/\/flito\/soporte$/);
  });

  test('una sola acción principal según la situación; Tomar cambia la ficha', async ({ page }) => {
    await mockSoporte(page);
    await loginAs(page, agente());
    const botones = async (n: number) => {
      await page.goto(`${FICHA}/${n}`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(`${n} ·`);
      return page.locator('main').getByRole('button', { name: /^(Tomar ticket|Asignar|Reasignar|Cambiar estado|Resolver|Retomar|Reabrir)$/ }).allInnerTexts();
    };
    expect(await botones(100045)).toEqual(['Reasignar', 'Cambiar estado', 'Resolver']);
    expect(await botones(100047)).toEqual(['Reasignar', 'Cambiar estado', 'Retomar']);
    await expect(page.getByText('Esperamos a un tercero', { exact: false }).first()).toBeVisible();
    expect(await botones(100040)).toEqual(['Reabrir']);
    expect(await botones(100044)).toEqual(['Reasignar', 'Tomar ticket']);
    expect(await botones(100042)).toEqual(['Asignar', 'Tomar ticket']);
    await expect(page.getByText('Nadie ha tomado este ticket. Espera hace 1 día y 1 h.')).toBeVisible();
    await page.getByRole('button', { name: 'Tomar ticket' }).click();
    await toast(page, 'Tomaste el ticket 100042. Quedó En gestión.');
    await expect(page.getByRole('button', { name: 'Resolver' })).toBeVisible();
    await expect(page.getByText('Nadie ha tomado este ticket')).toHaveCount(0);
    await expect(bitacora(page).getByText('tomó el ticket')).toBeVisible();
  });

  test('lo que escribió la persona se pinta como texto y sus archivos se descargan', async ({ page }) => {
    const malo = '<img src=x onerror="window.__xss=1"><b>hola</b>';
    const [t] = TICKETS();
    const m = await mockSoporte(page, [{ ...t, titulo: malo, detalle: malo }]);
    m.eventos[t.id].push(evento(2, 'nota_interna', { texto: malo }));
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100042`);
    // Miga, título, lo que reportó y la bitácora.
    await expect(page.getByText(malo)).toHaveCount(4);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    await expect(page.getByText('Archivo externo, sin analizar. Ábrelo solo si lo esperabas.')).toBeVisible();
    const descarga = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar pantallazo.png' }).click();
    expect((await descarga).suggestedFilename()).toBe('pantallazo.png');
  });

  test('nota interna: se guarda sin correo, no pasa al mensaje al cliente y los filtros la separan', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    const nota = page.getByLabel('Nota interna', { exact: true });
    await nota.fill('Solo para el equipo.');
    await page.getByRole('button', { name: 'Escribir al cliente' }).click();
    const modal = page.getByRole('dialog', { name: 'Escribirle a Laura Peña Ficticia' });
    await expect(modal.getByRole('textbox', { name: 'El avance' })).toHaveValue('');
    await modal.getByRole('button', { name: 'Volver sin enviar' }).click();
    await expect(nota).toHaveValue('Solo para el equipo.');
    await page.getByRole('button', { name: 'Guardar nota interna' }).click();
    await toast(page, 'Guardaste la nota interna.');
    await expect(nota).toHaveValue('');
    await expect(bitacora(page).getByRole('listitem').first()).toContainText('Interna');
    expect(m.pedidos.some((p) => /respuestas/.test(p.ruta))).toBe(false);
    await page.getByText('Lo que recibió el cliente', { exact: true }).click();
    await expect(page.getByText('Todavía no hay nada aquí.')).toBeVisible();
    await page.getByText('Notas internas', { exact: true }).click();
    await expect(bitacora(page).getByRole('listitem')).toHaveCount(1);
  });

  test('avance: la vista se pide una vez, se envía con aviso al cliente y queda en la bitácora', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    await page.getByRole('button', { name: 'Escribir al cliente' }).click();
    const modal = page.getByRole('dialog', { name: 'Escribirle a Laura Peña Ficticia' });
    await expect(modal.getByText('Llega a laura.pena@correo.test y no se puede deshacer.')).toBeVisible();
    await modal.getByRole('button', { name: 'Enviar avance a Laura' }).click();
    await expect(modal.getByText('Escribe el avance.')).toBeVisible();
    await modal.getByRole('textbox', { name: 'El avance' }).pressSequentially('Ya encontramos <b>la causa</b>.');
    expect(m.pedidos.filter((p) => p.ruta.endsWith('/vista'))).toHaveLength(0);
    await modal.getByRole('button', { name: 'Ver el correo' }).click();
    const vista = modal.getByRole('region', { name: 'Así le llega' });
    await expect(vista).toContainText('Avance de su ticket 100045');
    await expect(vista).toContainText('Ya encontramos <b>la causa</b>.');
    expect(m.pedidos.filter((p) => p.ruta.endsWith('/vista'))).toHaveLength(1);
    await modal.getByRole('button', { name: 'Enviar avance a Laura' }).click();
    await toast(page, 'Guardaste el avance. Le llega a Laura por correo.');
    expect(m.pedidos.find((p) => p.ruta.endsWith('/respuestas'))!.cuerpo).toEqual({ version: 3, mensajePublico: 'Ya encontramos <b>la causa</b>.', avisarCliente: true });
    await expect(bitacora(page).getByText('le contó un avance a Laura Peña Ficticia')).toBeVisible();
  });

  test('con un impedimento, la vista lo dice y nada promete un correo', async ({ page }) => {
    const m = await mockSoporte(page);
    m.impedimento = 'dominio_no_permitido';
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    await page.getByRole('button', { name: 'Escribir al cliente' }).click();
    const modal = page.getByRole('dialog', { name: 'Escribirle a Laura Peña Ficticia' });
    await modal.getByRole('textbox', { name: 'El avance' }).fill('Vamos bien.');
    await modal.getByRole('button', { name: 'Ver el correo' }).click();
    await expect(modal.getByText('A Laura Peña Ficticia no le llega este correo.')).toBeVisible();
    await modal.getByRole('button', { name: 'Guardar avance' }).click();
    await toast(page, 'Guardaste el avance. El correo no sale por ahora: este ambiente no le escribe a esa dirección.');
    await expect(page.getByText('El correo con el avance no salió: este ambiente no le escribe a esa dirección.')).toBeVisible();
    await expect(bitacora(page).getByText('Lo recibió el cliente')).toHaveCount(0);
  });

  test('resolver y reabrir', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    await page.getByRole('button', { name: 'Resolver', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Escribirle a Laura Peña Ficticia' });
    await modal.getByRole('textbox', { name: 'La solución' }).fill('Ya puede descargarlo.');
    await modal.getByRole('button', { name: 'Resolver y avisar a Laura' }).click();
    await toast(page, 'Resolviste el ticket 100045. La solución le llega a Laura por correo.');
    await expect(page.getByRole('button', { name: 'Escribir al cliente' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Editar' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Reabrir', exact: true }).click();
    const reabrir = page.getByRole('dialog', { name: 'Reabrir ticket' });
    await reabrir.getByRole('button', { name: 'Reabrir ticket' }).click();
    await expect(reabrir.getByText('Escribe por qué lo reabres.')).toBeVisible();
    await reabrir.getByLabel('¿Por qué lo reabres?').fill('Volvió a fallar.');
    await reabrir.getByRole('button', { name: 'Reabrir ticket' }).click();
    await toast(page, 'Reabriste el ticket. Quedó En gestión.');
    expect(m.pedidos.find((p) => p.ruta.endsWith('/reabrir'))!.cuerpo).toEqual({ version: 4, motivo: 'Volvió a fallar.' });
  });

  test('409: dice quién lo cambió, trae los datos nuevos y lo escrito sigue ahí', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    await page.getByRole('button', { name: 'Escribir al cliente' }).click();
    const modal = page.getByRole('dialog', { name: 'Escribirle a Laura Peña Ficticia' });
    await modal.getByRole('textbox', { name: 'El avance' }).fill('Un avance que costó escribir.');
    m.cambioAjeno(100045, { prioridad: 'alta' }, { tipo: 'clasificacion', campo: 'prioridad', anterior: { valor: 'media', etiqueta: 'Media' }, nuevo: { valor: 'alta', etiqueta: 'Alta' } });
    await modal.getByRole('button', { name: 'Enviar avance a Laura' }).click();
    await expect(page.getByText('Julián Ejemplo cambió este ticket mientras lo tenías abierto.')).toHaveCount(1);
    await expect(modal.getByText('Ya ves los datos nuevos. Lo que escribiste sigue aquí: revísalo y vuelve a guardar.')).toBeInViewport();
    await expect(modal.getByRole('textbox', { name: 'El avance' })).toHaveValue('Un avance que costó escribir.');
    expect(m.pedidos.at(-1)!.ruta + m.pedidos.at(-2)!.ruta).toContain('/eventos?despues=1');
    await modal.getByRole('button', { name: 'Enviar avance a Laura' }).click();
    await toast(page, 'Guardaste el avance.');
    await expect(modal).toHaveCount(0);
    await expect(page.getByRole('definition').filter({ hasText: 'Alta' })).toBeVisible();
  });

  test('409 en un botón de la página: el aviso va en la página, no solo en un toast', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100042`);
    await expect(bitacora(page)).toBeVisible();
    m.cambioAjeno(100042, { estado: 'en_gestion', responsable: { id: JULIAN.id, nombre: JULIAN.nombre, activo: true, acceso: 'con_acceso' } }, { tipo: 'asignacion', nuevo: { valor: JULIAN.id, etiqueta: JULIAN.nombre } });
    await page.getByRole('button', { name: 'Tomar ticket' }).click();
    await expect(page.getByText('Julián Ejemplo cambió este ticket mientras lo tenías abierto.')).toBeVisible();
    await expect(page.getByText('Ya ves los datos nuevos. Revísalos antes de seguir.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tomar ticket' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reasignar' })).toBeVisible();
  });

  test('la respuesta se perdió pero el avance sí quedó: el reintento no pide enviarlo otra vez', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    await page.getByRole('button', { name: 'Escribir al cliente' }).click();
    const modal = page.getByRole('dialog', { name: 'Escribirle a Laura Peña Ficticia' });
    await modal.getByRole('textbox', { name: 'El avance' }).fill('Llegó una sola vez.');
    m.fallar.set('/respuestas', async (r) => {
      m.cambioAjeno(100045, {}, { tipo: 'respuesta_publica', texto: 'Llegó una sola vez.', actor: { tipo: 'usuario', nombre: 'Marta Prueba' } });
      await r.fulfill(jsonSoporte({ error: 'x' }, 502));
    });
    await modal.getByRole('button', { name: 'Enviar avance a Laura' }).click();
    await expect(page.getByText('No pudimos guardar el cambio. Inténtalo de nuevo.')).toBeVisible();
    m.fallar.clear();
    await modal.getByRole('button', { name: 'Enviar avance a Laura' }).click();
    await expect(modal).toHaveCount(0);
    await expect(bitacora(page).getByText('Llegó una sola vez.')).toHaveCount(1);
  });

  test('cambiar estado pide el motivo; editar envía solo lo que cambió; reenviar el enlace', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100046`);
    await expect(page.getByText('Responde por correo')).toBeVisible();
    await expect(page.getByText('El correo con el avance no salió: falló el envío.')).toBeVisible();
    await page.getByRole('button', { name: 'Reenviar enlace' }).click();
    await toast(page, 'Su enlace va en camino por correo.');

    await page.getByRole('button', { name: 'Cambiar estado' }).click();
    const estado = page.getByRole('dialog', { name: 'Cambiar estado' });
    await estado.getByRole('button', { name: 'Cambiar estado' }).click();
    await expect(estado.getByText('Elige qué estamos esperando.')).toBeVisible();
    await estado.getByLabel('¿Qué estamos esperando?').selectOption({ label: 'Una entrega de Tecnología' });
    await estado.getByRole('button', { name: 'Cambiar estado' }).click();
    await toast(page, 'Cambiaste el estado. Solo lo ve el equipo.');
    await expect(bitacora(page).getByRole('listitem').first()).toContainText('cambió el estado de En gestión a En espera');

    await page.getByRole('button', { name: 'Editar' }).click();
    const editar = page.getByRole('dialog', { name: 'Editar datos' });
    await editar.getByLabel('Prioridad').selectOption({ label: 'Alta' });
    await editar.getByRole('button', { name: 'Guardar' }).click();
    await toast(page, 'Guardaste los cambios. Quedaron en la bitácora.');
    expect(m.pedidos.find((p) => p.ruta.endsWith('/clasificacion'))!.cuerpo).toEqual({ version: 6, prioridad: 'alta' });
  });

  test('adjuntar desde la bitácora', async ({ page }) => {
    await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    await page.getByTestId('adjuntar-ticket').setInputFiles({ name: 'evidencia.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await toast(page, 'Agregaste el archivo. Solo lo ve el equipo.');
    await expect(page.getByRole('list', { name: 'Archivos que agregó el equipo' }).getByRole('button', { name: 'Descargar evidencia.pdf' })).toBeVisible();
  });

  test('cada mensaje al cliente dice qué pasó con su propio correo', async ({ page }) => {
    const m = await mockSoporte(page);
    const t = m.tickets.find((x) => x.numero === 100045)!;
    const mensaje = (orden: number, texto: string, correo?: { estado: 'enviado' | 'no_salio' | 'esperando'; codigo: string | null }) => {
      const e = evento(orden, 'respuesta_publica', { texto });
      m.eventos[t.id].push(e);
      if (correo) t.correos.mensajes.unshift({ plantilla: 'avance', fecha: e.creadoEn, eventoId: e.id, ...correo });
    };
    mensaje(2, 'Falló.', { estado: 'no_salio', codigo: 'error_envio' });
    mensaje(3, 'Llegó.', { estado: 'enviado', codigo: null });
    mensaje(4, 'En cola.', { estado: 'esperando', codigo: null });
    mensaje(5, 'Frenado.', { estado: 'esperando', codigo: 'envio_apagado' });
    mensaje(6, 'Sin correo.');
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    const linea = (texto: string) => bitacora(page).getByRole('listitem').filter({ hasText: texto });
    await expect(linea('Falló.')).toContainText('No le ha llegado al cliente');
    await expect(linea('Llegó.')).toContainText('Lo recibió el cliente');
    await expect(linea('En cola.')).toContainText('Está por salir');
    await expect(linea('Frenado.')).toContainText('No le ha llegado al cliente');
    await expect(linea('Sin correo.')).toContainText('No salió por correo');
    await expect(bitacora(page).getByText('Lo recibió el cliente')).toHaveCount(1);
  });

  test('editar: volver al módulo que tenía muestra y conserva su submódulo; otro módulo lo quita', async ({ page }) => {
    const [t] = TICKETS();
    const m = await mockSoporte(page, [{ ...t, submodulo: { id: '00000000-0000-4000-8000-000000000032', nombre: 'Descargas' } }]);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100042`);
    const cuerpo = () => m.pedidos.filter((p) => p.ruta.endsWith('/clasificacion')).at(-1)!.cuerpo;
    const editar = page.getByRole('dialog', { name: 'Editar datos' });
    const elegido = (rotulo: string) => editar.getByLabel(rotulo, { exact: true }).locator('option:checked');
    await page.getByRole('button', { name: 'Editar' }).click();
    await editar.getByLabel('Módulo', { exact: true }).selectOption({ label: 'Pagos' });
    await expect(elegido('Submódulo')).toHaveText('Sin submódulo');
    await editar.getByLabel('Módulo', { exact: true }).selectOption({ label: 'Documentos' });
    await expect(elegido('Submódulo')).toHaveText('Descargas');
    await editar.getByLabel('Prioridad').selectOption({ label: 'Baja' });
    await editar.getByRole('button', { name: 'Guardar' }).click();
    await expect(editar).toHaveCount(0);
    expect(cuerpo()).toEqual({ version: 1, prioridad: 'baja' });

    await page.getByRole('button', { name: 'Editar' }).click();
    await editar.getByLabel('Módulo', { exact: true }).selectOption({ label: 'Pagos' });
    await editar.getByRole('button', { name: 'Guardar' }).click();
    await expect(editar).toHaveCount(0);
    expect(cuerpo()).toEqual({ version: 2, moduloId: '00000000-0000-4000-8000-000000000033' });
  });

  test('se guarda pero la recarga falla: la nota a medio escribir sigue ahí, lo dice y se puede actualizar', async ({ page }) => {
    const m = await mockSoporte(page);
    const { id } = m.tickets.find((x) => x.numero === 100045)!;
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    await expect(bitacora(page)).toBeVisible();
    const nota = page.getByLabel('Nota interna', { exact: true });
    await nota.fill('A medio escribir.');
    m.fallar.set(id, (r) => r.fulfill(jsonSoporte({ error: 'x' }, 500)));
    await page.getByTestId('adjuntar-ticket').setInputFiles({ name: 'evidencia.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await toast(page, 'Agregaste el archivo.');
    const aviso = page.getByRole('alert').filter({ hasText: 'Se guardó, pero no pudimos actualizar el ticket.' });
    await expect(aviso).toBeInViewport();
    await expect(nota).toHaveValue('A medio escribir.');

    // Otra acción con la recarga aún caída: guarda, y la siguiente no choca con la propia.
    await page.getByRole('button', { name: 'Cambiar estado' }).click();
    const estado = page.getByRole('dialog', { name: 'Cambiar estado' });
    await estado.getByLabel('¿Qué estamos esperando?').selectOption({ label: 'Una entrega de Tecnología' });
    await estado.getByRole('button', { name: 'Cambiar estado' }).click();
    await expect(estado).toHaveCount(0);
    await expect(nota).toHaveValue('A medio escribir.');
    // Sin haber podido leer el ticket, la segunda acción lleva la versión que devolvió la primera: con la vieja sería un 409.
    await page.getByRole('button', { name: 'Editar' }).click();
    const editar = page.getByRole('dialog', { name: 'Editar datos' });
    await editar.getByLabel('Prioridad').selectOption({ label: 'Alta' });
    await editar.getByRole('button', { name: 'Guardar' }).click();
    await expect(editar).toHaveCount(0);
    expect(m.pedidos.filter((p) => p.ruta.endsWith('/clasificacion')).map((p) => p.cuerpo)).toEqual([{ version: 4, prioridad: 'alta' }]);
    await expect(nota).toHaveValue('A medio escribir.');

    m.fallar.clear();
    await aviso.getByRole('button', { name: 'Actualizar' }).click();
    await expect(aviso).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Descargar evidencia.pdf' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retomar' })).toBeVisible();
    await expect(nota).toHaveValue('A medio escribir.');
    await page.getByRole('button', { name: 'Retomar' }).click();
    await toast(page, 'Retomaste el ticket 100045.');
    expect(m.pedidos.filter((p) => p.ruta.endsWith('/estado')).map((p) => p.cuerpo.version)).toEqual([3, 5]);
  });

  test('si otra persona ya lo resolvió, pedir la vista del correo lo dice y conserva lo escrito', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/100045`);
    await expect(bitacora(page)).toBeVisible();
    await page.getByRole('button', { name: 'Escribir al cliente' }).click();
    const modal = page.getByRole('dialog', { name: 'Escribirle a Laura Peña Ficticia' });
    await modal.getByRole('textbox', { name: 'El avance' }).fill('Un avance que costó escribir.');
    m.cambioAjeno(100045, { estado: 'resuelto' }, { tipo: 'resuelto', texto: 'Ya quedó.' });
    m.fallar.set('/respuestas/vista', (r) => r.fulfill(jsonSoporte({ error: 'x', codigo: 'ticket_resuelto' }, 409)));
    await modal.getByRole('button', { name: 'Ver el correo' }).click();
    await expect(modal.getByText('Julián Ejemplo cambió este ticket mientras lo tenías abierto.')).toBeInViewport();
    await expect(modal.getByText(/^Ahora está resuelto: reábrelo/)).toBeVisible();
    await expect(page.getByText(/Inténtalo de nuevo/)).toHaveCount(0);
    await expect(modal.getByRole('textbox', { name: 'El avance' })).toHaveValue('Un avance que costó escribir.');
    await expect(modal.getByRole('button', { name: 'Enviar avance a Laura' })).toBeDisabled();
  });

  test('un número más grande que cualquier ticket dice que no existe, sin pedirlo ni ofrecer reintento', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(`${FICHA}/2147483648`);
    await expect(page.getByText(/^No encontramos este ticket/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    expect(m.pedidos.some((p) => p.ruta.startsWith('/numero/'))).toBe(false);
  });
});

test.describe('Soporte — permisos', () => {
  test('quien solo ve no encuentra ninguna acción', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, agente([VER]));
    await page.goto(BANDEJA);
    await expect(fila(page, 100042)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Tomar|Crear ticket/ })).toHaveCount(0);
    await page.getByRole('button', { name: /^Filtros/ }).click();
    await expect(page.getByRole('button', { name: /responsable/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Acciones del ticket 100042' }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Ver ticket']);
    await page.getByRole('menuitem', { name: 'Ver ticket' }).click();
    await expect(page.getByRole('heading', { name: /^100042/ })).toBeVisible();
    await expect(bitacora(page)).toBeVisible();
    await expect(page.locator('main').getByRole('button', { name: /Tomar|Asignar|Escribir|Editar|Guardar|Adjuntar|Reenviar|Resolver|Reabrir/ })).toHaveCount(0);
    expect(m.pedidos.some((p) => p.ruta === '/asignables')).toBe(false);
  });

  test('operar sin resolver, y crear sin operar', async ({ page }) => {
    await mockSoporte(page);
    await loginAs(page, agente([VER, OPERAR]));
    await page.goto(`${FICHA}/100045`);
    await expect(page.getByRole('button', { name: 'Reasignar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resolver', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Cambiar estado' }).click();
    await expect(page.getByRole('dialog').getByRole('radio', { name: /Resuelto/ })).toHaveCount(0);

    await loginAs(page, agente([VER, CREAR]));
    await page.goto(BANDEJA);
    await page.getByRole('button', { name: 'Crear ticket' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Agregar más datos/ }).click();
    await expect(page.getByRole('dialog').getByLabel(/^Módulo/)).toBeVisible();
    await expect(page.getByRole('dialog').getByLabel(/^Responsable/)).toHaveCount(0);

    // Puede adjuntar aunque no pueda escribir notas.
    await page.goto(`${FICHA}/100045`);
    await expect(page.getByRole('button', { name: 'Adjuntar', exact: true })).toBeVisible();
    await expect(page.getByLabel('Nota interna', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Guardar nota interna' })).toHaveCount(0);
    await page.getByTestId('adjuntar-ticket').setInputFiles({ name: 'evidencia.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await toast(page, 'Agregaste el archivo. Solo lo ve el equipo.');
    await expect(page.getByRole('list', { name: 'Archivos que agregó el equipo' }).getByRole('button', { name: 'Descargar evidencia.pdf' })).toBeVisible();
    // En un ticket resuelto ya no se agregan archivos.
    await page.goto(`${FICHA}/100040`);
    await expect(bitacora(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adjuntar', exact: true })).toHaveCount(0);
  });

  test('sin la función no hay entrada en el menú y la dirección directa no entra', async ({ page }) => {
    const m = await mockSoporte(page);
    await loginAs(page, { ...agente(['perfil.datos.ver']), allowedPages: ['flito_tickets', 'flito_bitacora'] });
    for (const ruta of [BANDEJA, `${FICHA}/100042`]) {
      await page.goto(ruta);
      await expect(page.getByText(/no tiene.* acceso|sin acceso|no tienes acceso/i).first()).toBeVisible();
    }
    expect(m.pedidos).toHaveLength(0);
  });
});

test.describe('Soporte — campana y accesibilidad', () => {
  test('quien solo atiende tickets tiene campana y el aviso lleva al ticket', async ({ page }) => {
    await mockSoporte(page);
    const aviso = { id: '00000000-0000-4000-8000-000000000999', tipo: 'ticket_asignado', refTipo: 'ticket', refId: 'x', numero: 100045, cantidad: null, creadoEn: new Date().toISOString(), vistoEn: null };
    await page.route(/\/api\/flito\/avisos.*/, (r) => r.fulfill(jsonSoporte(/conteo/.test(r.request().url()) ? { noVistos: 1 } : { avisos: [aviso], siguiente: null, noVistos: 1 })));
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    await page.getByRole('button', { name: /^Avisos/ }).click();
    await page.getByText('Te asignaron el ticket 100045').click();
    await expect(page).toHaveURL(/\/flito\/soporte\/tickets\/100045$/);
    await expect(page.getByRole('heading', { name: /^100045/ })).toBeVisible();
  });

  test('axe sin incumplimientos graves en bandeja, ficha y modales', async ({ page }) => {
    test.skip(!process.env.QA_AXE_PATH && !process.env.QA_AXE_CDN, 'axe-core no está en el repo: se corre con QA_AXE_PATH o QA_AXE_CDN=1.');
    await mockSoporte(page);
    await loginAs(page, agente());
    await page.goto(BANDEJA);
    await expect(fila(page, 100042)).toBeVisible();
    await cargarAxe(page);
    esperarSinViolacionesGraves(await correrAxe(page), 'bandeja');
    await page.getByRole('button', { name: 'Crear ticket' }).click();
    await page.getByRole('button', { name: /Agregar más datos/ }).click();
    esperarSinViolacionesGraves(await correrAxe(page), 'crear');
    await page.goto(`${FICHA}/100046`);
    await expect(bitacora(page)).toBeVisible();
    await cargarAxe(page);
    esperarSinViolacionesGraves(await correrAxe(page), 'ficha');
    for (const [boton, ambito] of [['Reasignar', 'asignar'], ['Cambiar estado', 'estado'], ['Escribir al cliente', 'cliente'], ['Editar', 'editar']]) {
      await page.locator('main').getByRole('button', { name: boton, exact: true }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      esperarSinViolacionesGraves(await correrAxe(page), ambito);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });
});
