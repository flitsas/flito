import { test, expect } from '../helpers/fixtures';
import { funcionesDe, loginAs, OPERACIONES_USER } from '../helpers/auth';

// FLITO — Derechos de tránsito (HU #10951). Carga de recibos, resultado clasificado por canasta y
// bandeja de los que aún no cruzan con un trámite. El backend está mockeado: lo que se verifica
// aquí es el cableado de la UI, no el OCR.

const DERECHOS = [
  {
    id: 'd1', tramiteId: 't1', idFlit: 'FLIT-1001', placa: 'QTP701', organismoCodigo: '05001',
    empresa: 'Concesionario Norte', valor: '236700.00', fechaPago: '2026-05-23',
    numeroRadicado: '1005504347', tipoTramiteRecibo: 'MATRICULA INICIAL', origen: 'manual',
    advertencias: null, soporteId: 'sop1', createdAt: '2026-05-23T10:00:00Z',
    // Carga manual: solo hay nombre de fichero, no hay barrido ni páginas.
    archivoOrigen: 'recibos-mayo.pdf', paginas: null, procesamientoId: null, procesamientoArchivo: null,
  },
  {
    id: 'd2', tramiteId: 't2', idFlit: 'FLIT-1002', placa: 'XYZ789', organismoCodigo: '05001',
    empresa: 'Concesionario Sur', valor: '198300.00', fechaPago: '2026-05-24',
    numeroRadicado: '1005504348', tipoTramiteRecibo: 'TRASPASO', origen: 'drive',
    advertencias: ['El concepto del recibo dice "TRASPASO" y el trámite es "MATRICULA INICIAL".'],
    soporteId: 'sop2', createdAt: '2026-05-24T10:00:00Z',
    // Del Drive: el consolidado, el barrido que lo leyó y las páginas de esta placa.
    archivoOrigen: 'FLIT 24-05-2026.pdf', paginas: [4, 5], procesamientoId: 12,
    procesamientoArchivo: 'FLIT 24-05-2026.pdf',
  },
];

// La bandeja es de los tres conceptos (HU #10982): un recibo de SOAT sin placa legible también se
// archiva, y es el caso en el que más caro sale perder el archivo.

const AUTOMATICO = {
  activo: false, hora: 9, activadoDesde: null, actualizadoEn: '2026-12-20T13:15:00Z',
  actualizadoPor: 'Operador Demo', corridaHoy: false, disponible: true,
};
const SIN_LOTE = {
  estado: 'sin_lote', total: 0, procesados: 0, fallidos: [] as object[], actual: null as string | null,
  motivo: null as string | null, codigo: null as string | null, iniciadoEn: null as string | null, terminadoEn: null as string | null,
};
const EN_CURSO = {
  ...SIN_LOTE, estado: 'en_curso', total: 10, procesados: 3, actual: 'FLIT 18-07-2026.pdf',
  fallidos: [{ archivo: 'FLIT 03-07-2026.pdf', detalle: 'El PDF está dañado.' }], iniciadoEn: '2026-12-29T14:00:00Z',
};
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function mockListas(page: import('@playwright/test').Page) {
  await page.route(/\/api\/flito\/derechos\/facetas/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ organismos: ['05001', '05266'], origenes: ['manual', 'drive'] }),
  }));
  await page.route(/\/api\/flito\/derechos\?/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: DERECHOS, total: DERECHOS.length, page: 1, pageSize: 50 }) }));
  // La pestaña del Drive consulta ambos al montar; sin estos, el catch-all responde `[]`.
  await page.route(/\/api\/flito\/derechos\/drive\/automatico/, (route) => route.fulfill(json(AUTOMATICO)));
  await page.route(/\/api\/flito\/derechos\/drive\/lote$/, (route) => route.fulfill(json(SIN_LOTE)));
}

test.describe('FLITO — Derechos de tránsito', () => {
  test('operaciones ve el listado con valor, origen y advertencias', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListas(page);

    await page.goto('/flito/derechos');
    await expect(page.getByRole('heading', { name: 'Derechos de tránsito' })).toBeVisible();
    await expect(page.getByText('QTP701')).toBeVisible();
    await expect(page.getByText('FLIT-1001')).toBeVisible();
    await expect(page.getByText('$ 236.700')).toBeVisible();
    // El origen distingue lo cargado a mano de lo que llegó por el Drive de la secretaría, y se
    // rotula: en la columna se veía el valor crudo de la base («drive»).
    // Sin `exact`: la celda lleva ahora también el archivo del que salió el recibo, debajo del chip.
    await expect(page.getByRole('cell', { name: /Drive de la secretaría/ })).toBeVisible();
    // Una discrepancia de concepto no bloquea el registro pero queda visible.
    // Acotado a la fila: «Con advertencia» es ahora también el nombre de un filtro inteligente, y
    // sin acotar la aserción no distinguiría el chip del trámite del preset del desplegable.
    await expect(page.getByRole('row', { name: /XYZ789/ }).getByText('Con advertencia')).toBeVisible();
    // La fecha de pago no lleva hora: formatearla con `new Date(...)` la interpretaría como
    // medianoche UTC y en hora de Colombia retrocedería un día (el recibo dice 23, se veía 22).
    await expect(page.getByRole('cell', { name: '23/5/2026', exact: true })).toBeVisible();
  });

  test('el origen dice de qué archivo salió el recibo, no solo por dónde entró', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListas(page);

    await page.goto('/flito/derechos');
    // «Drive» dice el canal; con un consolidado de trece páginas al día eso no basta para volver al
    // papel cuando alguien reclama. Hace falta el archivo, y la página dentro de él.
    await expect(page.getByText('FLIT 24-05-2026.pdf · pág. 4–5')).toBeVisible();
    // En la carga manual no hay páginas que citar: solo el fichero que se subió.
    await expect(page.getByText('recibos-mayo.pdf', { exact: true })).toBeVisible();
  });

  test('un derecho anterior al cambio lo dice, en vez de fingir que no vino de ningún sitio', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await page.route(/\/api\/flito\/derechos\/facetas/, (route) => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ organismos: [], origenes: [] }),
    }));
    await page.route(/\/api\/flito\/derechos\?/, (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        items: [{ ...DERECHOS[0], archivoOrigen: null, procesamientoArchivo: null, paginas: null }],
        total: 1, page: 1, pageSize: 50,
      }),
    }));

    await page.goto('/flito/derechos');
    // Los 56 derechos que ya existían no son atribuibles: en cualquier ventana de diez minutos hubo
    // tres barridos. Se dice, en vez de dejar el hueco en blanco.
    await expect(page.getByText('Archivo no registrado')).toBeVisible();
  });

  test('desde un derecho se ven los documentos de los tres conceptos del trámite', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListas(page);
    await page.route(/\/api\/finanzas\/tramites\/.*\/soportes/, (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify([
        { id: 's1', origen: 'soat', tipo: 'factura_soat', nombreArchivo: 'soat.pdf', url: 'https://x/soat.pdf', subidoEn: '2026-05-20T10:00:00Z' },
        { id: 's2', origen: 'impuesto', tipo: 'recibo_impuesto', nombreArchivo: 'impuesto.pdf', url: 'https://x/imp.pdf', subidoEn: '2026-05-21T10:00:00Z' },
        { id: 's3', origen: 'derecho', tipo: 'derecho_tramite', nombreArchivo: 'derecho.pdf', url: 'https://x/der.pdf', subidoEn: '2026-05-23T10:00:00Z' },
      ]),
    }));

    await page.goto('/flito/derechos');
    await page.getByRole('row', { name: /QTP701/ }).getByRole('button', { name: 'Ver todos' }).click();

    // Quien revisa un derecho quiere comprobar si el SOAT y el impuesto del mismo trámite están
    // cargados; hasta ahora tenía que irse al reporte de costos para averiguarlo.
    await expect(page.getByText('Documentos de FLIT-1001')).toBeVisible();
    await expect(page.getByText('3 documento(s)')).toBeVisible();
    // Cada documento se ancla por su concepto + archivo para no confundirlo con otro botón de la
    // pantalla o del dock que nombre SOAT o Impuesto.
    await expect(page.getByRole('button', { name: /^SOAT soat\.pdf/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Impuesto impuesto\.pdf/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Derecho de tránsito derecho\.pdf/ })).toBeVisible();
  });

  test('la carga muestra el resultado clasificado por canasta', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListas(page);
    await page.route(/\/api\/flito\/derechos\/cargar$/, (route) =>
      route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({
          registrados: [{ archivo: 'QTP701.pdf', placa: 'QTP701', idFlit: 'FLIT-1001', registroId: 'd1', valor: '236700', detalle: 'Registrado y asociado al trámite.' }],
          enRevision: [{ archivo: 'AMB222.pdf', placa: 'AMB222', idFlit: null, registroId: null, valor: '100000', detalle: 'Varios trámites con la placa AMB222: requiere que Operaciones elija.' }],
          duplicados: [], pendientes: [], omitidas: [], fallidos: [],
        }),
      }));

    await page.goto('/flito/derechos');
    await page.setInputFiles('input[type="file"]', {
      name: 'QTP701.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4'),
    });
    await page.getByRole('button', { name: /^Cargar/ }).click();

    // Cada archivo cae en su canasta con el motivo textual que devolvió el backend: eso es lo que
    // el usuario necesita leer, no un «ok» global.
    await expect(page.getByRole('heading', { name: /Resultado de la carga/ })).toBeVisible();
    await expect(page.getByText('Registrado y asociado al trámite.')).toBeVisible();
    await expect(page.getByText(/requiere que Operaciones elija/)).toBeVisible();
    await expect(page.getByRole('cell', { name: 'AMB222', exact: true })).toBeVisible();
  });

  test('un error del servidor se informa sin romper la página', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListas(page);
    await page.route(/\/api\/flito\/derechos\/cargar$/, (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Servicio de IA no configurado' }) }));

    await page.goto('/flito/derechos');
    await page.setInputFiles('input[type="file"]', {
      name: 'QTP701.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4'),
    });
    await page.getByRole('button', { name: /^Cargar/ }).click();

    await expect(page.getByText(/Servicio de IA no configurado/)).toBeVisible();
    // La página sigue viva: el listado se mantiene visible.
    await expect(page.getByText('QTP701')).toBeVisible();
  });

  test('los registrados se pueden filtrar por secretaría, origen y fecha de pago', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListas(page);
    await page.route(/\/api\/flito\/derechos\/facetas/, (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ organismos: ['05001', '05266'], origenes: ['manual', 'drive'] }),
    }));
    let ultima = '';
    await page.route(/\/api\/flito\/derechos\?/, (route) => {
      ultima = route.request().url();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], total: 0 }) });
    });

    await page.goto('/flito/derechos');
    // UI Kit 2026: los filtros viven en el panel que abre «Filtros».
    await page.getByRole('button', { name: /^Filtros/ }).click();
    // El origen se rotula: en la tabla se veía el valor crudo de la columna.
    await page.locator('summary').filter({ hasText: 'Origen' }).click();
    await page.getByRole('checkbox', { name: 'Drive de la secretaría' }).check();
    await expect.poll(() => ultima).toContain('origenes=drive');

    await page.locator('summary').filter({ hasText: 'Secretaría' }).click();
    await page.getByRole('checkbox', { name: '05001' }).check();
    await expect.poll(() => ultima).toContain('organismos=05001');

    await page.locator('summary').filter({ hasText: 'Pagado' }).click();
    await page.getByRole('button', { name: 'Hoy' }).click();
    await expect.poll(() => ultima).toContain('pagadoDesde=');
  });




});

// ─────────────────── Drive de la secretaría (HU #11010) ─────────────────────
//
// Antes esto vivía en Administración → Google Drive, un explorador genérico. Ahora se procesa
// desde el propio módulo, que es donde se ve el resultado.

const ARCHIVOS_DRIVE = [
  { fileId: 'f1', nombre: 'FLIT 18-07-2026.pdf', tamanoBytes: 1_782_000, modificadoEn: '2026-07-18T10:00:00Z', modificadoPor: 'carteraitsmedellin', omitidoEn: null, procesadoEn: null },
  { fileId: 'f2', nombre: 'FLIT 17-07-2026.pdf', tamanoBytes: 900_000, modificadoEn: '2026-07-17T10:00:00Z', modificadoPor: 'carteraitsmedellin', omitidoEn: null, procesadoEn: '2026-07-17T18:00:00Z' },
];

const CON_PROCESAR = { ...OPERACIONES_USER, funciones: [...funcionesDe(OPERACIONES_USER), 'derechos.drive.procesar'] };

async function mockDrive(page: import('@playwright/test').Page) {
  await mockListas(page);
  await page.route(/\/api\/flito\/derechos\/drive\/archivos/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ARCHIVOS_DRIVE) }));
  await page.route(/\/api\/flito\/derechos\/drive\/registro/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify([
      { id: 1, fileId: 'f2', nombreArchivo: 'FLIT 17-07-2026.pdf', estado: 'completado', modificadoPor: 'carteraitsmedellin', modificadoEn: '2026-07-17T10:00:00Z', totalPaginas: 13, cuentasDetectadas: 12, placasUnicas: 11, valorTotal: '4180000', error: null, procesadoEn: '2026-07-17T18:00:00Z', sigueEnDrive: true },
      { id: 2, fileId: 'f9', nombreArchivo: 'FLIT 01-06-2026.pdf', estado: 'completado', modificadoPor: 'carteraitsmedellin', modificadoEn: '2026-06-01T10:00:00Z', totalPaginas: 9, cuentasDetectadas: 8, placasUnicas: 8, valorTotal: '2900000', error: null, procesadoEn: '2026-06-01T18:00:00Z', sigueEnDrive: false },
    ]),
  }));
}

test.describe('FLITO — Derechos · Drive de la secretaría', () => {
  test('lista los consolidados y distingue el ya procesado', async ({ page }) => {
    await loginAs(page, CON_PROCESAR);
    await mockDrive(page);

    await page.goto('/flito/derechos');
    await page.getByRole('tab', { name: /Drive · Medellín/ }).click();

    await expect(page.getByRole('cell', { name: 'FLIT 18-07-2026.pdf' })).toBeVisible();
    // El ya procesado se marca, pero se puede reprocesar: el organismo puede reemplazar el archivo.
    await expect(page.getByRole('row').filter({ hasText: 'FLIT 18-07-2026.pdf' }).getByRole('button', { name: 'Procesar' })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'FLIT 17-07-2026.pdf' }).getByRole('button', { name: 'Reprocesar' })).toBeVisible();
  });

  test('la tabla dice quién modificó el archivo, no solo cuándo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockDrive(page);

    await page.goto('/flito/derechos');
    await page.getByRole('tab', { name: /Drive · Medellín/ }).click();
    // En una carpeta compartida la fecha sola no es accionable: hay que saber a quién preguntar.
    await expect(page.getByText('por carteraitsmedellin').first()).toBeVisible();
  });

  test('el registro conserva los archivos que ya no están en el Drive', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockDrive(page);

    await page.goto('/flito/derechos');
    await page.getByRole('tab', { name: /Drive · Medellín/ }).click();
    await page.getByRole('button', { name: /Ver el registro/ }).click();

    // Es el motivo de que el registro exista: si el organismo borra un consolidado, queda constancia
    // de que existió, de qué se extrajo y de quién lo había subido.
    const desaparecido = page.getByRole('row').filter({ hasText: 'FLIT 01-06-2026.pdf' });
    await expect(desaparecido.getByText('Ya no está en el Drive')).toBeVisible();
    await expect(desaparecido.getByText('8 cuenta(s) · 8 placa(s)')).toBeVisible();
    // El que sigue en la carpeta no lleva ese aviso.
    const vigente = page.getByRole('row').filter({ hasText: 'FLIT 17-07-2026.pdf' });
    await expect(vigente.getByText('Ya no está en el Drive')).toHaveCount(0);
  });

  test('procesar el día asocia y muestra el resultado por canasta', async ({ page }) => {
    await loginAs(page, CON_PROCESAR);
    await mockDrive(page);
    let pedido = '';
    await page.route(/\/api\/flito\/derechos\/drive\/procesar/, (route) => {
      pedido = route.request().postData() ?? '';
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        archivo: 'FLIT 18-07-2026.pdf', totalPaginas: 13, cuentasDetectadas: 12, placasUnicas: 12,
        registrados: [{ archivo: 'QYS441.pdf', placa: 'QYS441', idFlit: 'FLIT-0125621', registroId: 'd1', valor: '236700', detalle: 'Registrado.' }],
        enRevision: [], duplicados: [],
        pendientes: [{ archivo: 'QYS999.pdf', placa: 'QYS999', idFlit: null, registroId: null, valor: null, detalle: 'Sin trámite todavía.' }],
        omitidas: [], fallidos: [],
      }) });
    });

    await page.goto('/flito/derechos');
    await page.getByRole('tab', { name: /Drive · Medellín/ }).click();
    await page.getByRole('row').filter({ hasText: 'FLIT 18-07-2026.pdf' }).getByRole('button', { name: 'Procesar' }).click();

    await expect.poll(() => pedido).toContain('f1');
    // El panel de resultados vive por encima de las pestañas: se ve sin cambiar de sitio.
    await expect(page.getByText(/Resultado de la carga/)).toBeVisible();
    await expect(page.getByRole('cell', { name: 'QYS441', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'FLIT-0125621' })).toBeVisible();
  });

  test('si el Drive no responde se dice, sin romper las otras pestañas', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListas(page);
    await page.route(/\/api\/flito\/derechos\/drive\/archivos/, (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'El Drive no está disponible' }) }));

    await page.goto('/flito/derechos');
    await page.getByRole('tab', { name: /Drive · Medellín/ }).click();
    await expect(page.getByText(/no está disponible/)).toBeVisible();

    // La otra pestaña sigue funcionando: un Drive caído no puede tumbar el listado de registrados.
    await page.getByRole('tab', { name: /Registrados/ }).click();
    await expect(page.getByRole('cell', { name: 'QTP701' })).toBeVisible();
  });
});

test.describe('FLITO — Derechos · automático y «Procesar todo»', () => {
  type Pagina = import('@playwright/test').Page;
  const DRIVE = /\/api\/flito\/derechos\/drive/.source;
  const ruta = (sufijo: string) => new RegExp(DRIVE + sufijo);

  async function abrirDrive(page: Pagina) {
    await page.goto('/flito/derechos');
    await page.getByRole('tab', { name: /Drive · Medellín/ }).click();
  }
  const interruptor = (page: Pagina) => page.getByRole('switch', { name: 'Procesamiento automático diario' });
  const procesarTodo = (page: Pagina) => page.getByRole('button', { name: 'Procesar todo' });

  test('enciende y cambia la hora guardando en el servidor', async ({ page }) => {
    await loginAs(page, CON_PROCESAR);
    await mockDrive(page);
    let actual = { ...AUTOMATICO };
    const pedidos: unknown[] = [];
    await page.route(ruta('/automatico'), (route) => {
      if (route.request().method() === 'PUT') {
        const cuerpo = route.request().postDataJSON() as { activo: boolean; hora: number };
        pedidos.push(cuerpo);
        actual = { ...actual, ...cuerpo };
      }
      return route.fulfill(json(actual));
    });
    await abrirDrive(page);

    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
    await interruptor(page).click();
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('no se procesan solos')).toBeVisible();
    await page.getByLabel('Hora diaria (Colombia)').selectOption('18');
    await expect(page.getByText(/Próxima corrida: (hoy|mañana) a las 6:00 p\. m\./)).toBeVisible();
    expect(pedidos).toEqual([{ activo: true, hora: 9 }, { activo: true, hora: 18 }]);
  });

  // Reloj fijo a las 10:30 en Colombia.
  for (const { caso, hora, corridaHoy, dia } of [
    { caso: 'ya corrió hoy y la hora es posterior', hora: 18, corridaHoy: true, dia: 'mañana' },
    { caso: 'la hora es la actual y no ha corrido', hora: 10, corridaHoy: false, dia: 'hoy' },
    { caso: 'la hora ya pasó', hora: 9, corridaHoy: false, dia: 'mañana' },
  ]) {
    test(`próxima corrida: ${caso} → ${dia}`, async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-12-29T15:30:00Z'));
      await loginAs(page, CON_PROCESAR);
      await mockDrive(page);
      await page.route(ruta('/automatico'), (route) => route.fulfill(json({ ...AUTOMATICO, activo: true, hora, corridaHoy })));
      await abrirDrive(page);

      await expect(page.getByText(new RegExp(`Próxima corrida: ${dia} a las`))).toBeVisible();
    });
  }

  test('si falla al guardar, el interruptor conserva el valor anterior', async ({ page }) => {
    await loginAs(page, CON_PROCESAR);
    await mockDrive(page);
    await page.route(ruta('/automatico'), (route) =>
      route.fulfill(route.request().method() === 'PUT' ? json({ error: 'x' }, 500) : json(AUTOMATICO)));
    await abrirDrive(page);

    await interruptor(page).click();
    await expect(page.getByText('No se pudo guardar el cambio. Inténtalo de nuevo.')).toBeVisible();
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
  });

  test('si no se puede consultar no inventa el estado y deja reintentar', async ({ page }) => {
    await loginAs(page, CON_PROCESAR);
    await mockDrive(page);
    let falla = true;
    await page.route(ruta('/automatico'), (route) => route.fulfill(falla ? json({ error: 'x' }, 500) : json(AUTOMATICO)));
    await abrirDrive(page);

    await expect(page.getByText('No pudimos consultar el automático.')).toBeVisible();
    await expect(interruptor(page)).toHaveCount(0);
    falla = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(interruptor(page)).toBeVisible();
  });

  test('sin permiso de procesar solo se lee: sin interruptor, sin botones y sin avance', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockDrive(page);
    await page.route(ruta('/automatico'), (route) => route.fulfill(json({ ...AUTOMATICO, activo: true })));
    await abrirDrive(page);

    await expect(page.getByText('Todos los días a las 9:00 a. m. (hora Colombia)')).toBeVisible();
    await expect(page.getByText('1 pendiente de 2 consolidados')).toBeVisible();
    await expect(interruptor(page)).toHaveCount(0);
    await expect(procesarTodo(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^(Re)?[Pp]rocesar$/ })).toHaveCount(0);
  });

  test('procesar desde una fecha: cuenta, confirma, muestra el avance y detiene', async ({ page }) => {
    await loginAs(page, CON_PROCESAR);
    await mockDrive(page);
    let lote: object = SIN_LOTE;
    let inicio: unknown;
    await page.route(ruta('/lote$'), (route) => {
      if (route.request().method() === 'POST') {
        inicio = route.request().postDataJSON();
        lote = EN_CURSO;
        return route.fulfill(json(lote, 202));
      }
      return route.fulfill(json(lote));
    });
    await page.route(ruta('/lote/previa'), (route) =>
      route.fulfill(json({ total: route.request().url().includes('desde=2026-07-01') ? 1 : 8 })));
    await page.route(ruta('/lote/detener'), (route) => {
      lote = { ...EN_CURSO, estado: 'detenido', motivo: 'Detenido por el usuario', codigo: 'DetenidoPorUsuario', actual: null, terminadoEn: '2026-12-29T14:05:00Z' };
      return route.fulfill(json(lote));
    });
    await abrirDrive(page);

    await procesarTodo(page).click();
    const modal = page.getByRole('dialog', { name: 'Procesar todo' });
    await expect(modal.getByRole('button', { name: 'Procesar 8 archivos' })).toBeEnabled();
    // La confirmación no habla de IA ni de costo (decisión al aprobar la maqueta).
    await expect(modal).not.toContainText(/IA|costo/);
    await modal.getByRole('radio', { name: 'Desde una fecha' }).check();
    await expect(modal.getByText('Elige una fecha para ver cuántos archivos son.')).toBeVisible();
    await modal.getByLabel('Consolidados desde').fill('2026-07-01');
    await expect(modal.getByText('Se va a procesar 1 archivo.')).toBeVisible();
    await modal.getByRole('button', { name: 'Procesar 1 archivo' }).click();
    expect(inicio).toEqual({ desde: '2026-07-01' });

    await expect(page.getByRole('progressbar', { name: 'Avance del proceso' })).toHaveAttribute('aria-valuetext', '4 de 10 archivos, 1 con error');
    await expect(procesarTodo(page)).toBeDisabled();
    await page.getByRole('button', { name: 'Ver el error' }).click();
    await expect(page.getByText('FLIT 03-07-2026.pdf: El PDF está dañado.')).toBeVisible();

    await page.getByRole('button', { name: 'Detener' }).click();
    await expect(page.getByText('Proceso detenido.')).toBeVisible();
    await expect(page.getByText('Van 4 de 10 (1 con error). Faltan 6.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Renovar acceso' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Continuar con 6' })).toBeVisible();
    await page.getByRole('button', { name: 'Descartar aviso' }).click();
    await expect(page.getByText('Proceso detenido.')).toHaveCount(0);
    await expect(procesarTodo(page)).toBeFocused();
  });

  test('un lote detenido por sesión caducada ofrece renovar y continuar', async ({ page }) => {
    await loginAs(page, CON_PROCESAR);
    await mockDrive(page);
    await page.route(ruta('/lote$'), (route) => route.fulfill(json({
      ...EN_CURSO, estado: 'detenido', motivo: 'La sesión de OneDrive SITTI caducó.', codigo: 'SessionExpiredError',
      actual: null, terminadoEn: '2026-12-29T14:05:00Z',
    })));
    await page.route(ruta('/lote/previa'), (route) => route.fulfill(json({ total: 6 })));
    await abrirDrive(page);

    await expect(page.getByText('Proceso detenido: La sesión de OneDrive SITTI caducó.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Renovar acceso' })).toBeVisible();
    await page.getByRole('button', { name: 'Continuar con 6' }).click();
    await expect(page.getByRole('dialog', { name: 'Procesar todo' }).getByRole('button', { name: 'Procesar 6 archivos' })).toBeVisible();
  });

  test('el avance se consulta solo hasta que termina', async ({ page }) => {
    await loginAs(page, CON_PROCESAR);
    await mockDrive(page);
    let consultas = 0;
    await page.route(ruta('/lote$'), (route) => {
      consultas += 1;
      return route.fulfill(json(consultas < 3 ? EN_CURSO
        : { ...EN_CURSO, estado: 'terminado', procesados: 10, fallidos: [], actual: null, terminadoEn: '2026-12-29T14:05:00Z' }));
    });
    await abrirDrive(page);

    await expect(page.getByText('Procesando todo')).toBeVisible();
    await expect(page.getByText('Proceso terminado: 10 procesados.')).toBeVisible({ timeout: 15_000 });
  });

  test('cero pendientes desde la fecha, y 409 al iniciar muestra el avance', async ({ page }) => {
    await loginAs(page, CON_PROCESAR);
    await mockDrive(page);
    let ocupado = false;
    await page.route(ruta('/lote$'), (route) => {
      if (route.request().method() === 'POST') {
        ocupado = true;
        return route.fulfill(json({ error: 'Ya hay un «Procesar todo» en curso' }, 409));
      }
      return route.fulfill(json(ocupado ? EN_CURSO : SIN_LOTE));
    });
    await page.route(ruta('/lote/previa'), (route) =>
      route.fulfill(json({ total: route.request().url().includes('desde=') ? 0 : 1 })));
    await abrirDrive(page);

    await procesarTodo(page).click();
    const modal = page.getByRole('dialog', { name: 'Procesar todo' });
    await modal.getByRole('radio', { name: 'Desde una fecha' }).check();
    await modal.getByLabel('Consolidados desde').fill('2026-12-01');
    await expect(modal.getByText('No hay pendientes desde esa fecha. Elige una anterior.')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Procesar', exact: true })).toBeDisabled();
    await modal.getByRole('radio', { name: 'Todos los pendientes' }).check();
    await modal.getByRole('button', { name: 'Procesar 1 archivo' }).click();

    await expect(modal).toHaveCount(0);
    await expect(page.getByText('Procesando todo')).toBeVisible();
  });
});

test.describe('FLITO — Derechos · cuenta sin permiso sobre la carpeta', () => {
  test('dice que falta permiso, no que la sesión caducó, y deja renovar', async ({ page }) => {
    await loginAs(page, { ...OPERACIONES_USER, funciones: [...funcionesDe(OPERACIONES_USER), 'derechos.drive.procesar'] });
    await mockListas(page);
    await page.route(/\/api\/flito\/derechos\/drive\/archivos/, (route) => route.fulfill({
      status: 503, contentType: 'application/json',
      body: JSON.stringify({ error: 'La cuenta no tiene permiso.', code: 'SittiNoAccessError' }),
    }));

    await page.goto('/flito/derechos');
    await page.getByRole('tab', { name: /Drive · Medellín/ }).click();

    await expect(page.getByText('La cuenta no tiene permiso sobre la carpeta de OneDrive SITTI.')).toBeVisible();
    await expect(page.getByText(/caducó/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Renovar acceso' })).toBeVisible();
  });
});

test.describe('FLITO — Derechos · Renovar acceso con otra renovación en curso', () => {
  // `cancelar` = respuesta del POST cancelar; `iniciar` queda ocupado hasta que alguien descarta.
  async function abrirModalOcupado(page: import('@playwright/test').Page, cancelar: { status: number; body: object }) {
    const pedidos: string[] = [];
    await loginAs(page, { ...OPERACIONES_USER, funciones: [...funcionesDe(OPERACIONES_USER), 'derechos.drive.procesar'] });
    await mockListas(page);
    await page.route(/\/api\/flito\/derechos\/drive\/archivos/, (route) => route.fulfill({
      status: 503, contentType: 'application/json',
      body: JSON.stringify({ error: 'La sesión de OneDrive SITTI caducó.', code: 'SessionExpiredError' }),
    }));
    await page.route(/\/api\/flito\/derechos\/drive\/sesion\/iniciar/, (route) => {
      pedidos.push('iniciar');
      if (pedidos.includes('cancelar {}') && cancelar.status === 200) {
        return route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({
          jobId: 'j2', status: 'starting', expiresAt: '2030-01-01T00:00:00Z',
          novncPath: '/api/flito/derechos/drive/sesion/vnc/vnc.html?autoconnect=1',
        }) });
      }
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({
        error: 'Ya hay una renovación de acceso en curso. Espere o cancele la actual.', code: 'SittiSesionBusy',
      }) });
    });
    await page.route(/\/api\/flito\/derechos\/drive\/sesion\/cancelar/, (route) => {
      pedidos.push(`cancelar ${route.request().postData()}`);
      return route.fulfill({ status: cancelar.status, contentType: 'application/json', body: JSON.stringify(cancelar.body) });
    });
    await page.route(/\/api\/flito\/derechos\/drive\/sesion\/(estado|vnc)/, (route) => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'awaiting_login' }),
    }));

    await page.goto('/flito/derechos');
    await page.getByRole('tab', { name: /Drive · Medellín/ }).click();
    await page.getByRole('button', { name: 'Renovar acceso' }).click();
    const modal = page.getByRole('dialog', { name: 'Renovar acceso a OneDrive' });
    await expect(modal.getByText('Ya hay una renovación de acceso en curso')).toBeVisible();
    return { modal, pedidos };
  }

  test('descartar la sesión anterior abre una nueva', async ({ page }) => {
    const { modal, pedidos } = await abrirModalOcupado(page, { status: 200, body: { status: 'cancelled' } });
    await expect(modal.getByText(/se le cerrará/)).toBeVisible();
    // En desarrollo StrictMode monta dos veces: se compara contra lo pedido antes del clic.
    const antes = pedidos.length;
    await modal.getByRole('button', { name: 'Descartar y abrir una nueva' }).click();

    await expect(modal.locator('iframe')).toHaveAttribute('src', '/api/flito/derechos/drive/sesion/vnc/vnc.html?autoconnect=1');
    expect(pedidos.slice(antes)).toEqual(['cancelar {}', 'iniciar']);
  });

  test('si no se puede descartar lo dice y deja volver a intentarlo', async ({ page }) => {
    const { modal } = await abrirModalOcupado(page, { status: 429, body: { error: 'Demasiadas solicitudes' } });
    await modal.getByRole('button', { name: 'Descartar y abrir una nueva' }).click();

    await expect(modal.getByText(/No se pudo descartar la sesión anterior\. Demasiadas solicitudes/)).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Descartar y abrir una nueva' })).toBeEnabled();
  });

  test('si ya no hay nada que descartar (404) ofrece reintentar', async ({ page }) => {
    const { modal, pedidos } = await abrirModalOcupado(page, { status: 404, body: { error: 'No hay renovación en curso' } });
    await modal.getByRole('button', { name: 'Descartar y abrir una nueva' }).click();

    await expect(modal.getByText(/No había ninguna sesión que descartar/)).toBeVisible();
    const antes = pedidos.length;
    await modal.getByRole('button', { name: 'Reintentar' }).click();
    await expect.poll(() => pedidos.slice(antes)).toEqual(['iniciar']);
  });
});
