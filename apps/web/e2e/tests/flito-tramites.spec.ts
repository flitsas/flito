import { test, expect } from '../helpers/fixtures';
import { loginAs, funcionesDe, sobreDeMios, OPERACIONES_USER, AUDITOR_USER } from '../helpers/auth';
import { abrirFiltros, alternarMulti, botonFiltros, controlMulti, panelFiltros } from '../helpers/filtrosTramites';

// FLITO — Trámites unificado (Fase 6). Vista de despacho: una fila por trámite,
// solicitud de SOAT/impuestos/ambos y el lote para FLIT 2 (Épica #14782). Operaciones muta; Auditoría
// observa. El backend está mockeado: aquí verificamos el cableado de la UI.

const PROVEEDORES = [
  { id: '11111111-1111-1111-1111-111111111111', nombre: 'Seguros Alfa', activo: true },
  { id: '22222222-2222-2222-2222-222222222222', nombre: 'Aseguradora Beta', activo: true },
];

// Fechas relativas para que el semáforo de antigüedad sea determinista: recién ingresado,
// claramente atrasado, y sin fecha conocida.
const haceDias = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

const TRAMITES = [
  {
    fechaCreacion: haceDias(0),
    tramiteId: 'aaaaaaaa-0000-0000-0000-000000000001', idFlit: 'FLIT-1001', estado: 'Asignado', asignado: true,
    tipoTramite: 'Matricula', ciudad: 'Manizales', empresaExiste: true, empresaNit: '900111', secretariaEmparejada: true,
    transitoNombre: 'STT Manizales', facturaVentaFlitId: null,
    companiaNombre: 'Concesionario Norte', organismoNombre: 'STT Manizales',
    vehiculo: { vin: 'VIN0000000000001', placa: 'ABC123', marca: 'Chevrolet', linea: 'Onix' },
    compradorPrincipal: { nombreCompleto: 'Ana Pérez', numeroDocumento: '10101010', tipoDocumento: 'CC', correo: 'ana.perez@acme.co' },
    compradores: [{ nombreCompleto: 'Ana Pérez', numeroDocumento: '10101010' }],
    soat: { id: 's1', estado: 'pendiente', proveedorSoatNombre: null, valorPagado: null },
    excepcionesAutogestion: [],
    soatAutogestionado: false,
    impuesto: { id: 'i1', estado: 'pendiente', tieneFacturaVenta: false, valorPagado: null },
    vigenciaTramite: 'vigente', listoParaEntregar: false,
  },
  {
    fechaCreacion: haceDias(10),
    tramiteId: 'aaaaaaaa-0000-0000-0000-000000000002', idFlit: 'FLIT-1002', estado: 'Asignado', asignado: true,
    tipoTramite: 'Traspaso', ciudad: 'Pereira', empresaExiste: true, empresaNit: '900222', secretariaEmparejada: true,
    transitoNombre: 'STT Pereira', facturaVentaFlitId: 'fac-xyz',
    companiaNombre: 'Concesionario Sur', organismoNombre: 'STT Pereira',
    vehiculo: { vin: 'VIN0000000000002', placa: 'XYZ789', marca: 'Renault', linea: 'Kwid' },
    compradorPrincipal: { nombreCompleto: 'Luis Gómez', numeroDocumento: '20202020', tipoDocumento: 'CE', correo: null },
    compradores: [{ nombreCompleto: 'Luis Gómez', numeroDocumento: '20202020' }],
    soat: { id: 's2', estado: 'pagado', proveedorSoatNombre: 'Seguros Alfa', valorPagado: 450000 },
    excepcionesAutogestion: [],
    soatAutogestionado: false,
    impuesto: { id: 'i2', estado: 'pagado', tieneFacturaVenta: true, valorPagado: 120000 },
    vigenciaTramite: 'vigente', listoParaEntregar: true, lote: { elegible: true, abierto: null },
  },
  {
    fechaCreacion: null, // trámite del que no se conoce la fecha (AC5)
    tramiteId: 'aaaaaaaa-0000-0000-0000-000000000003', idFlit: 'FLIT-1003', estado: 'Asignado', asignado: true,
    tipoTramite: 'Matricula', ciudad: 'Armenia', empresaExiste: false, empresaNit: '900333', secretariaEmparejada: true,
    transitoNombre: 'STT Armenia', facturaVentaFlitId: null,
    companiaNombre: null, organismoNombre: 'STT Armenia',
    vehiculo: { vin: 'VIN0000000000003', placa: 'DEF456', marca: 'Mazda', linea: '2' },
    // HU #11947 (AC7): tipo desconocido en FLIT → el API resuelve `null` y la celda enseña solo el
    // número, sin prefijo inventado ni espacio de relleno.
    compradorPrincipal: { nombreCompleto: 'María Ruiz', numeroDocumento: '30303030', tipoDocumento: null },
    compradores: [{ nombreCompleto: 'María Ruiz', numeroDocumento: '30303030' }],
    soat: { id: 's3', estado: 'pendiente', proveedorSoatNombre: null, valorPagado: null },
    excepcionesAutogestion: [],
    soatAutogestionado: false,
    impuesto: { id: 'i3', estado: 'pendiente', tieneFacturaVenta: false, valorPagado: null },
    vigenciaTramite: 'vigente', listoParaEntregar: false,
  },
];

async function mockLista(page: import('@playwright/test').Page) {
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=soat/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROVEEDORES) }));
  // Facetas para los dropdowns (endpoint sin query).
  await page.route(/\/api\/flito\/tramites\/facetas/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      estados: ['Asignado'], tramites: ['Matricula', 'Traspaso'], ciudades: ['Manizales', 'Pereira', 'Armenia'],
      transitos: ['STT Manizales', 'STT Pereira', 'STT Armenia'], concesiones: [],
    }) }));
  // Listado paginado: { items, total, page, pageSize }.
  await page.route(/\/api\/flito\/tramites\?/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      items: TRAMITES, total: TRAMITES.length, page: 1, pageSize: 50,
    }) }));
}

test.describe('FLITO — Trámites unificado', () => {
  test('operaciones ve la tabla, estados y filtros', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);

    await page.goto('/flito/tramites');
    // El título real de la página es «Gestión Trámites»; la aserción anterior buscaba «Trámites» exacto.
    await expect(page.getByRole('heading', { name: 'Gestión Trámites', exact: true })).toBeVisible();
    await expect(page.getByText('FLIT-1001')).toBeVisible();
    await expect(page.getByText('FLIT-1002')).toBeVisible();
    await expect(page.getByText('ABC123')).toBeVisible();
    // Un trámite listo para entregar muestra su chip.
    await expect(page.getByText('Listo para entregar')).toBeVisible();
    // Épica #14707, bloque 4 (R11): las cabeceras van en texto plano, sin filtros; sin columna «Ver».
    await expect(page.getByRole('columnheader', { name: 'SOAT', exact: true })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Impuestos', exact: true })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Detalle' })).toHaveCount(0);
    // El ID es el enlace al detalle (botón con nombre que contiene el texto visible).
    await expect(page.getByRole('button', { name: 'Ver el detalle del trámite FLIT-1001' })).toHaveText('FLIT-1001');
    // Los filtros viven en el panel: 10 celdas (sin enlace) y SOAT/Impuestos en «Todos».
    await abrirFiltros(page);
    await expect(controlMulti(page, 'SOAT')).toHaveAccessibleName('SOAT Todos');
    await expect(controlMulti(page, 'Impuestos')).toHaveAccessibleName('Impuestos Todos');
    // Filtrar por SOAT desde el panel crea el chip y sube la cuenta de «Filtros» (UX §14.4).
    await alternarMulti(page, 'SOAT', 'Pendiente');
    await expect(panelFiltros(page).getByRole('button', { name: 'Quitar filtro SOAT: Pendiente' })).toBeVisible();
    await expect(botonFiltros(page).getByLabel('1 filtros activos')).toHaveText('1');
  });

  test('seleccionar filas abre la barra de acciones y el diálogo de proveedor', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);
    let solicitudSoat: unknown = null;
    await page.route(/\/api\/flito\/tramites\/solicitar-soat$/, async (route) => {
      solicitudSoat = route.request().postDataJSON();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enviados: 1, yaEnviados: 0, autogestionados: 0, sinRegistro: 0 }) });
    });

    await page.goto('/flito/tramites');
    await page.getByLabel('Seleccionar ABC123').check();
    await expect(page.getByText('1 seleccionado', { exact: true })).toBeVisible();

    // La barra rotula con el número de filas ACCIONABLES de lo marcado (HU #11910): «(1)» aquí, y
    // «(2 de 3)» cuando se marca algo que no lo es. El del diálogo sigue siendo «Solicitar SOAT».
    await page.getByRole('button', { name: 'Solicitar SOAT (1)', exact: true }).click();
    // Diálogo de aseguradora.
    await expect(page.getByRole('heading', { name: /Solicitar SOAT/i })).toBeVisible();
    // El botón queda deshabilitado hasta elegir aseguradora.
    const confirmar = page.getByRole('button', { name: 'Solicitar SOAT', exact: true }).last();
    await expect(confirmar).toBeDisabled();
    await page.getByRole('combobox').last().selectOption(PROVEEDORES[0].id);
    await confirmar.click();

    await expect.poll(() => solicitudSoat).not.toBeNull();
    await expect(page.getByRole('heading', { name: /Resultado de solicitar SOAT/i })).toBeVisible();
    await expect(page.getByText(/1 SOAT enviado/i)).toBeVisible();
  });

  /**
   * **Las tres «Solicitar» mandan solo las filas accionables, medido sobre el CUERPO** (HU #11910).
   *
   * El caso de arriba marca UNA fila accionable, así que no distingue `idsAccionables()` de `ids()`:
   * con una selección homogénea los dos arrays son el mismo y el mutante sobrevive en verde. Aquí se
   * marcan las tres —`FLIT-1003` no tiene empresa, así que no es accionable— y el aserto es la lista
   * exacta de ids.
   *
   * Antes de esta HU el riesgo no existía: la casilla de las filas no accionables venía `disabled`,
   * así que la interfaz impedía construir esta selección. Al abrirla (AC1), la única defensa que
   * queda es esta lista, y por eso hay que asertarla.
   *
   * Se cubren los DOS puntos de llamada distintos: el del diálogo de aseguradora —compartido por
   * «Solicitar SOAT» y «Solicitar ambos»— y el directo de «Solicitar Impuestos».
   */
  test('AC1 #11910 — con selección mixta, «Solicitar …» manda solo los accionables', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);
    const soat: unknown[] = [];
    await page.route(/\/api\/flito\/tramites\/solicitar-soat$/, (route) => {
      soat.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enviados: 2, yaEnviados: 0, autogestionados: 0, sinRegistro: 0 }) });
    });
    const impuestos: unknown[] = [];
    await page.route(/\/api\/flito\/tramites\/solicitar-impuestos$/, (route) => {
      impuestos.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enviados: 2, yaEnviados: 0, noEnviables: 0 }) });
    });

    // Los dos accionables: `TRAMITES[2]` (FLIT-1003) queda fuera por `empresaExiste: false`.
    const ACCIONABLES = [TRAMITES[0].tramiteId, TRAMITES[1].tramiteId];

    await page.goto('/flito/tramites');
    await page.getByLabel('Seleccionar las filas de esta página').check();
    await expect(page.getByText('3 seleccionados', { exact: true })).toBeVisible();
    await expect(page.getByText(/De las 3 filas marcadas, 2 admiten solicitar SOAT o impuestos./)).toBeVisible();

    // ── El camino del diálogo (lo comparte «Solicitar ambos») ─────────────────────────────────
    await page.getByRole('button', { name: 'Solicitar SOAT (2 de 3)', exact: true }).click();
    await page.getByRole('combobox').last().selectOption(PROVEEDORES[0].id);
    await page.getByRole('button', { name: 'Solicitar SOAT', exact: true }).last().click();

    await expect.poll(() => soat.length).toBe(1);
    // Con `ids()` en vez de `idsAccionables()` irían los tres, el rótulo seguiría diciendo
    // «(2 de 3)» y nada más se pondría rojo.
    expect(soat[0]).toEqual({ tramiteIds: ACCIONABLES, proveedorSoatId: PROVEEDORES[0].id });

    // Solicitar vacía la selección y refresca (`ejecutar`), así que se vuelve a marcar.
    await page.getByRole('button', { name: 'Cerrar' }).click();
    await page.getByLabel('Seleccionar las filas de esta página').check();
    await expect(page.getByText('3 seleccionados', { exact: true })).toBeVisible();

    // ── El camino directo, sin diálogo ────────────────────────────────────────────────────────
    await page.getByRole('button', { name: 'Solicitar Impuestos (2 de 3)', exact: true }).click();
    await expect.poll(() => impuestos.length).toBe(1);
    expect(impuestos[0]).toEqual({ tramiteIds: ACCIONABLES });
  });

  test('Épica #14782: «Entregar» se retiró; la primaria de la barra es «Generar lote para FLIT 2 (k de n)»', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);
    const entregas: unknown[] = [];
    await page.route(/\/api\/flito\/tramites\/entregar$/, (route) => { entregas.push(route.request().postData()); return route.fulfill({ status: 404, body: '{}' }); });

    await page.goto('/flito/tramites');
    await page.getByLabel('Seleccionar las filas de esta página').check();
    await expect(page.getByRole('button', { name: /^Entregar/ })).toHaveCount(0);
    // Solo FLIT-1002 trae `lote.elegible`: la primaria cuenta 1 de 3 y la frase de desajuste dice por qué.
    const generar = page.getByRole('button', { name: 'Generar lote para FLIT 2 (1 de 3)', exact: true });
    await expect(generar).toBeEnabled();
    await expect(page.getByText(/De las 3 filas marcadas, 1 entra al lote\. Solo entran trámites de FLIT 2 en\s+Asignado/)).toBeVisible();
    expect(entregas).toHaveLength(0);
  });

  test('operaciones crea la empresa de un trámite con empresa inexistente (NIT precargado)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);
    let body: Record<string, unknown> | null = null;
    await page.route(/\/api\/flito\/tramites\/crear-empresa$/, async (route) => {
      body = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ companiaId: 99, yaExistia: false, revinculados: 1 }) });
    });

    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-1003')).toBeVisible();
    await expect(page.getByText('Empresa no existe')).toBeVisible();

    await page.getByRole('button', { name: 'Crear empresa' }).first().click();
    await expect(page.getByRole('heading', { name: 'Crear empresa' })).toBeVisible();
    await expect(page.getByLabel('NIT', { exact: true })).toHaveValue('900333');
    await page.getByLabel(/Nombre o razón social/).fill('ACME SAS');
    await page.getByRole('button', { name: 'Crear empresa', exact: true }).last().click();

    await expect.poll(() => body).not.toBeNull();
    expect(body).toMatchObject({ nombre: 'ACME SAS', nit: '900333' });
  });

  // ── HU #10960 — fechas e indicadores de antigüedad ──────────────────────────

  test('la columna Creado muestra la fecha y el semáforo de antigüedad', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);

    await page.goto('/flito/tramites');
    await expect(page.getByRole('columnheader', { name: 'Creado', exact: true })).toBeVisible();

    // Recién ingresado (hoy) frente a claramente atrasado (10 días).
    const fila1001 = page.getByRole('row').filter({ hasText: 'FLIT-1001' });
    await expect(fila1001.getByText('Hoy', { exact: true })).toBeVisible();
    const fila1002 = page.getByRole('row').filter({ hasText: 'FLIT-1002' });
    await expect(fila1002.getByText('10 días', { exact: true })).toBeVisible();
  });

  test('un trámite sin fecha conocida no pinta indicador de antigüedad', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);

    await page.goto('/flito/tramites');
    const fila1003 = page.getByRole('row').filter({ hasText: 'FLIT-1003' });
    await expect(fila1003).toBeVisible();
    // Ni "Hoy" ni "N días": sobre un dato que no existe no se inventa un semáforo.
    await expect(fila1003.getByText(/^(Hoy|\d+ días?)$/)).toHaveCount(0);
  });

  test('el correo del responsable tiene columna propia y se puede escribir desde ella', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);

    await page.goto('/flito/tramites');
    await expect(page.getByRole('columnheader', { name: 'Correo', exact: true })).toBeVisible();

    const conCorreo = page.getByRole('row').filter({ hasText: 'FLIT-1001' });
    await expect(conCorreo.getByRole('link', { name: 'ana.perez@acme.co' }))
      .toHaveAttribute('href', 'mailto:ana.perez@acme.co');

    // En columna propia el hueco sí hay que nombrarlo: una celda vacía no se distingue de un
    // fallo de carga, al contrario que cuando el dato colgaba de la ficha del comprador.
    const sinCorreo = page.getByRole('row').filter({ hasText: 'FLIT-1002' });
    await expect(sinCorreo.getByRole('link', { name: /@/ })).toHaveCount(0);
    await expect(sinCorreo.getByText('Sin correo')).toBeVisible();
  });

  test('cambiar el orden recarga el listado desde el servidor', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);

    const urls: string[] = [];
    await page.route(/\/api\/flito\/tramites\?/, (route) => {
      urls.push(route.request().url());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        items: TRAMITES, total: TRAMITES.length, page: 1, pageSize: 50,
      }) });
    });

    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-1001')).toBeVisible();

    await page.getByLabel('Orden').selectOption('antiguos');
    await expect.poll(() => urls.some((u) => u.includes('orden=antiguos'))).toBe(true);
  });

  test('el filtro inteligente de recién llegados pone las cuatro condiciones', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const urls: string[] = [];
    await mockLista(page);
    await page.route(/\/api\/flito\/tramites\?/, (route) => {
      urls.push(route.request().url());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], total: 0, page: 1, pageSize: 50 }) });
    });

    await page.goto('/flito/tramites');
    // Épica #14707, bloque 4 (R12): la vista rápida está en la fila del encabezado de Filtros, también plegada.
    const vista = page.getByRole('group', { name: 'Vistas rápidas' }).getByRole('button', { name: 'Recién llegados sin gestionar' });
    await expect(vista).toHaveAttribute('aria-pressed', 'false');
    await vista.click();
    await expect(vista).toHaveAttribute('aria-pressed', 'true');

    // Cuatro condiciones. El orden cuenta tanto como los filtros: sin `antiguos`, lo que lleva más
    // esperando se queda en la última página, que es justo lo contrario de lo que se busca.
    const ultima = () => urls.at(-1) ?? '';
    await expect.poll(ultima).toContain('estados=Asignado');
    await expect.poll(ultima).toContain('soat=pendiente');
    await expect.poll(ultima).toContain('impuesto=pendiente');
    await expect.poll(ultima).toContain('orden=antiguos');
  });

  // Los comprobantes de los tres conceptos, desde la pantalla donde se despacha. Antes había que
  // salir al reporte de costos (rol financiera) o a la tabla de derechos para ver si el papel
  // estaba cargado, y quien entrega es justo quien tiene que comprobarlo.
  test('el visor de soportes trae SOAT, impuesto y derecho de tránsito del trámite', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);
    await page.route(/\/api\/flito\/tramites\/.*\/soportes/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
        { id: 's1', origen: 'soat', tipo: 'factura_soat', nombreArchivo: 'soat.pdf', url: '/api/files?key=a', subidoEn: '2026-07-01T00:00:00Z' },
        { id: 's2', origen: 'impuesto', tipo: 'recibo_impuesto', nombreArchivo: 'impuesto.pdf', url: '/api/files?key=b', subidoEn: '2026-07-02T00:00:00Z' },
        { id: 's3', origen: 'derecho', tipo: 'derecho_tramite', nombreArchivo: 'recibo.pdf', url: '/api/files?key=c', subidoEn: '2026-07-03T00:00:00Z' },
      ]) }));

    await page.goto('/flito/tramites');
    await page.getByRole('row').filter({ hasText: 'FLIT-1002' }).getByRole('button', { name: 'Ver soportes' }).click();

    await expect(page.getByText('Documentos de FLIT-1002')).toBeVisible();
    await expect(page.getByRole('button').filter({ hasText: 'SOAT' }).filter({ hasText: 'soat.pdf' })).toBeVisible();
    await expect(page.getByRole('button').filter({ hasText: 'Impuesto' }).filter({ hasText: 'impuesto.pdf' })).toBeVisible();
    await expect(page.getByRole('button').filter({ hasText: 'Derecho de tránsito' }).filter({ hasText: 'recibo.pdf' })).toBeVisible();
  });

  test('un trámite sin ningún documento lo dice en vez de abrir un visor vacío', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);
    await page.route(/\/api\/flito\/tramites\/.*\/soportes/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));

    await page.goto('/flito/tramites');
    await page.getByRole('row').filter({ hasText: 'FLIT-1001' }).getByRole('button', { name: 'Ver soportes' }).click();

    await expect(page.getByText(/no tiene ningún documento cargado todavía/)).toBeVisible();
  });

  // HU #11947 (AC7) + Épica #14707, bloque 4 (UX §5.3, F6): el documento del titular ya NO va en la lista,
  // va al detalle. La fila conserva el nombre; ningún documento (con o sin código) asoma en ella.
  for (const caso of [
    { titular: 'Ana Pérez', esperado: '10101010' },
    { titular: 'Luis Gómez', esperado: '20202020' },
    { titular: 'María Ruiz', esperado: '30303030' },
  ]) {
    test(`AC7 — la fila de ${caso.titular} enseña el nombre y deja el documento para el detalle`, async ({ page }) => {
      await loginAs(page, OPERACIONES_USER);
      await mockLista(page);
      await page.goto('/flito/tramites');

      const fila = page.getByRole('row').filter({ hasText: caso.titular });
      await expect(fila).toHaveCount(1);
      await expect(fila.getByText(caso.esperado)).toHaveCount(0);
    });
  }

  test('auditor entra en solo lectura: sin checkboxes ni barra de acciones', async ({ page }) => {
    await loginAs(page, AUDITOR_USER);
    await mockLista(page);

    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-1001')).toBeVisible();
    await expect(page.getByLabel('Seleccionar las filas de esta página')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Solicitar SOAT/ })).toHaveCount(0);
    // AC7 de la HU #11910: la acción nueva tampoco se le pinta, ni siquiera deshabilitada.
    await expect(page.getByRole('button', { name: /Descargar soportes/ })).toHaveCount(0);
  });
});

// HU #12635 (AC3): el enlace «Ver trámite» de Comprobantes llega con `?placa=`; la pantalla lo lee al
// montar y alimenta la misma búsqueda que `?buscar=`. `?buscar=` y `?alerta=` siguen como estaban.
test.describe('HU #12635 · ?placa= al montar (aditivo)', () => {
  async function espiarLista(page: import('@playwright/test').Page) {
    const gets: string[] = [];
    await mockLista(page);
    await page.route(/\/api\/flito\/tramites\?/, (route) => {
      gets.push(new URL(route.request().url()).search);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: TRAMITES, total: TRAMITES.length, page: 1, pageSize: 50 }) });
    });
    return gets;
  }

  /** Mutante: ignorar `placa` (cero filtros) o mandarla como otro parámetro que el API no conoce. */
  test('?placa=ABC123 → el primer GET lleva buscar=ABC123 y el buscador muestra la placa', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const gets = await espiarLista(page);
    await page.goto('/flito/tramites?placa=ABC123');
    await expect(page.getByPlaceholder('Buscar placa, VIN, id o propietario…')).toHaveValue('ABC123');
    await expect.poll(() => gets.length).toBeGreaterThan(0);
    expect(gets[0]).toContain('buscar=ABC123');
    expect(gets[0]).not.toContain('placa=');
  });

  test('regresión: ?buscar= y ?alerta= siguen aplicándose al montar; sin parámetros, cero filtros', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const gets = await espiarLista(page);
    await page.goto('/flito/tramites?buscar=XYZ789');
    await expect(page.getByPlaceholder('Buscar placa, VIN, id o propietario…')).toHaveValue('XYZ789');
    await expect.poll(() => gets.length).toBeGreaterThan(0);
    expect(gets[0]).toContain('buscar=XYZ789');

    await page.goto('/flito/tramites?alerta=soat_sin_gestion');
    // La alerta cuenta en «Filtros» y es un chip más del pie (UX §5.4).
    await expect(botonFiltros(page).getByLabel('1 filtros activos')).toBeVisible();
    await abrirFiltros(page);
    await expect(page.getByRole('button', { name: /^Quitar la alerta/ })).toBeVisible();
    await expect.poll(() => gets.at(-1)).toContain('alerta=soat_sin_gestion');
    expect(gets.at(-1)).not.toContain('buscar=');

    await page.goto('/flito/tramites');
    await expect(page.getByPlaceholder('Buscar placa, VIN, id o propietario…')).toHaveValue('');
    await expect.poll(() => gets.at(-1)).not.toContain('buscar=');
    expect(gets.at(-1)).not.toContain('alerta=');
  });
});

// HU #13452: las listas de parametrización están cerradas a todo enlace desde #12875 (403). Con
// enlace la pantalla no las pide, oculta el filtro de empresa gestora (el listado ya viene acotado)
// y las acciones que eligen proveedor; sin enlace queda como antes.
test.describe('FLITO — Trámites: listas de apoyo por enlace (HU #13452)', () => {
  // Mismas funciones que Operaciones, pero con enlace de compañía (`sobreDeMios` lo deriva del rol):
  // así lo único que cambia entre los dos casos es el enlace.
  const CON_ENLACE = { ...OPERACIONES_USER, id: 71, username: 'e2e_enlace', role: 'cliente', funciones: funcionesDe(OPERACIONES_USER) };

  test('con enlace no pide parametrización, ni pinta el filtro de empresa ni las acciones con proveedor', async ({ page }) => {
    await loginAs(page, CON_ENLACE);
    await mockLista(page);
    const pedidas: string[] = [];
    // Registrada después de `mockLista`: Playwright evalúa las rutas en orden inverso, así que esta manda.
    await page.route(/\/api\/flito\/parametrizacion\//, (route) => { pedidas.push(route.request().url()); return route.abort(); });

    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-1001')).toBeVisible({ timeout: 15_000 });
    // La secretaría sigue saliendo de las facetas del módulo.
    await expect(page.getByRole('columnheader', { name: 'Empresa gestora', exact: true })).toBeVisible();
    // Con enlace la celda Empresa gestora no se pinta en el panel; las demás conservan su orden (9 celdas).
    await abrirFiltros(page);
    await expect(controlMulti(page, 'Empresa gestora')).toHaveCount(0);
    await expect(controlMulti(page, 'Tránsito')).toBeVisible();
    await expect(page.getByRole('button', { name: '+ Trámite demo' })).toHaveCount(0);

    await page.getByLabel('Seleccionar ABC123').check();
    await expect(page.getByRole('button', { name: /^Solicitar Impuestos/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Solicitar SOAT/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Solicitar ambos/ })).toHaveCount(0);
    // Épica #14782 (R8): el montaje de lotes está cerrado a todo enlace, aunque tenga `tramites.lotes.*`
    // (CON_ENLACE hereda las funciones de Operaciones). Mutante: quitar `sinEnlace` de FlitoTramites.
    expect(funcionesDe(CON_ENLACE)).toEqual(expect.arrayContaining(['tramites.lotes.generar', 'tramites.lotes.ver']));
    await expect(page.getByRole('link', { name: 'Lotes enviados' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Generar lote con el filtro' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Generar lote/ })).toHaveCount(0);
    // Ningún error por permisos en pantalla.
    await expect(page.getByText(/permis|403/i)).toHaveCount(0);
    expect(pedidas).toEqual([]);
  });

  // TC-05: `/mios` puede responder `tipoEnlace: null` («aún no se sabe»; `AuthProvider` también arranca
  // así). Hasta saberlo no se pide parametrización: tratar `null` como «sin enlace» dispararía el 403.
  test('TC-05: con tipoEnlace null en /mios no pide parametrización', async ({ page }) => {
    // `funciones: null`: el spec trae su propio `/mios` (si no, el de `loginAs` lo taparía).
    await loginAs(page, OPERACIONES_USER, { funciones: null });
    await page.route(/\/api\/permisos\/mios$/, (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ...sobreDeMios(OPERACIONES_USER), tipoEnlace: null }),
    }));
    await mockLista(page);
    const pedidas: string[] = [];
    await page.route(/\/api\/flito\/parametrizacion\//, (route) => { pedidas.push(route.request().url()); return route.abort(); });

    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-1001')).toBeVisible();
    // Margen para que los efectos que piden listas tras pintar la cola hayan tenido ocasión de dispararse.
    await page.waitForTimeout(500);
    expect(pedidas).toEqual([]);
  });

  test('sin enlace pide las listas y pinta el filtro de empresa y las acciones, como antes', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLista(page);
    const pedidas: string[] = [];
    await page.route(/\/api\/flito\/parametrizacion\/companias/, (route) => {
      pedidas.push('companias');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 1, nit: '900111', nombre: 'Concesionario Norte' }]) });
    });

    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-1001')).toBeVisible();
    await abrirFiltros(page);
    await expect(controlMulti(page, 'Empresa gestora')).toHaveAccessibleName('Empresa gestora Todas');
    await expect(page.getByRole('button', { name: '+ Trámite demo' })).toBeVisible();
    await page.getByLabel('Seleccionar ABC123').check();
    await expect(page.getByRole('button', { name: 'Solicitar SOAT (1)', exact: true })).toBeVisible();
    // Puede pedirse más de una vez (la sesión remonta la página al cargar): basta con que se pida.
    expect(pedidas).toContain('companias');
  });
});
