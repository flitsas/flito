// Épica #15021 (bloque 1, PR 1b) — pestaña «Hoy» de Logística: la recogida del día (spec UX v2.1, diseño §9.1).
// El API de la recogida está simulado con estado (`e2e/helpers/recogidaHoy.ts`): se verifica el cableado de la UI y
// el cuerpo que manda (envío con un mensajero por OT, acciones del lote, devoluciones y organismos en ruta).
import type { DocumentoHoyDto, OtRecogidaDto } from '@operaciones/shared-types';
import { test, expect } from '../helpers/fixtures';
import { funcionesDe, loginAs, OPERACIONES_USER } from '../helpers/auth';
import { consolaSinDatos, lecturaHoy, servidorRecogida, type EstadoRecogidaHoy } from '../helpers/recogidaHoy';

const HOY = '2026-12-14';
const OPERADOR = 'ANA DEMO PRUEBA';
const MANIZALES = { organismoCodigo: '17001', organismoNombre: 'Secretaría de Movilidad de Manizales' };
const BOGOTA = { organismoCodigo: '11001', organismoNombre: 'Secretaría de Movilidad de Bogotá' };
const NORTE = { id: 'prov-demo-norte', nombre: 'Transportes Demo Norte' };
const SUR = { id: 'prov-demo-sur', nombre: 'Mensajería Demo Sur' };
const CIA_NORTE = { companiaId: 901, companiaNombre: 'Concesionario Demo Norte' };
const CIA_SUR = { companiaId: 902, companiaNombre: 'Concesionario Demo Sur' };
const CIA_CENTRO = { companiaId: 903, companiaNombre: 'Concesionario Demo Centro' };
const ENVIADA_1 = `${HOY}T14:10:00.000Z`;
const FUNCIONES_RECOGIDA = ['logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.asignar'];

type Ref = { id: string; nombre: string };
type Cia = typeof CIA_NORTE;
type Org = typeof MANIZALES;

function doc(n: number, placa: string, cia: Cia, prov: Ref, org: Org, extra: Partial<DocumentoHoyDto> = {}): DocumentoHoyDto {
  return {
    tramiteId: `tr-e2e-${n}`, tipoDocumento: 'licencia_transito', documentoId: null, idFlit: `FLIT-E2E-${n}`, placa,
    tipoTramite: 'Matrícula inicial', ...cia, ...org, proveedorLogisticaId: prov.id, proveedorNombre: prov.nombre,
    tramiteCreadoEn: '2026-12-09T15:00:00.000Z', entroEn: '2026-12-11T15:00:00.000Z', dias: 1, alerta: false,
    situacion: 'por_enviar', ...extra,
  };
}

/** La recogida 1 de hoy: una OT (Bogotá · Transportes Demo Norte) con dos licencias de Concesionario Demo Centro. */
const OT_1: OtRecogidaDto = {
  id: 'ot-e2e-1', recogidaId: 'rec-e2e-1', recogidaNumero: 1, enviadaEn: ENVIADA_1, ...BOGOTA, proveedor: NORTE,
  mensajero: { id: 52, nombre: 'Andrés Demo' }, asignadoPorNombre: OPERADOR, asignadoEn: ENVIADA_1, estado: 'enviada',
  iniciadaEn: null, diasAbierta: 0, alerta: false, version: 1, cifras: { esperados: 2, recogidos: 0, noEstaba: 0, devueltos: 0 },
};
const enOt1 = (): Partial<DocumentoHoyDto> => ({
  situacion: 'en_ot',
  ot: { id: OT_1.id, recogidaId: OT_1.recogidaId, recogidaNumero: 1, enviadaEn: ENVIADA_1, estado: 'enviada', mensajeroNombre: 'Andrés Demo' },
});

function estadoBase(): EstadoRecogidaHoy {
  return {
    hoy: HOY,
    operador: OPERADOR,
    proximoEnvio: `${HOY}T15:20:00.000Z`,
    documentos: [
      doc(1, 'ZZA101', CIA_NORTE, NORTE, MANIZALES),
      doc(1, 'ZZA101', CIA_NORTE, NORTE, MANIZALES, { tipoDocumento: 'placa' }),
      doc(2, 'ZZB202', CIA_NORTE, NORTE, BOGOTA, { dias: 3, alerta: true }),
      doc(3, 'ZZC303', CIA_SUR, SUR, MANIZALES, { dias: 2 }),
      doc(4, 'ZZD404', CIA_SUR, SUR, MANIZALES),
      doc(5, 'ZZE505', CIA_CENTRO, NORTE, BOGOTA, enOt1()),
      doc(6, 'ZZF606', CIA_CENTRO, NORTE, BOGOTA, enOt1()),
    ],
    recogidas: [{ id: 'rec-e2e-1', numero: 1, estado: 'enviada', enviadaEn: ENVIADA_1, enviadaPorNombre: OPERADOR, documentos: 2, devueltos: 0, ots: 1 }],
    ots: [OT_1],
    mensajeros: {
      [NORTE.id]: {
        proveedor: NORTE,
        mensajeros: [{ id: 51, nombre: 'Mensajero Demo' }, { id: 52, nombre: 'Andrés Demo' }],
        ultimo: { id: 51, usadoEn: '2026-12-11T15:00:00.000Z' },
      },
      [SUR.id]: { proveedor: SUR, mensajeros: [{ id: 61, nombre: 'Laura Demo' }], ultimo: null },
    },
    parametros: {
      diasAlertaSinRecoger: 3, diasAlertaEnFlit: 5, tiposTramiteConPlaca: ['Matrícula inicial'],
      actualizadoEn: '2026-12-01T15:00:00.000Z', actualizadoPorNombre: OPERADOR,
    },
    festivos: [],
    organismos: [
      { codigo: BOGOTA.organismoCodigo, nombre: BOGOTA.organismoNombre, enRuta: true },
      { codigo: MANIZALES.organismoCodigo, nombre: MANIZALES.organismoNombre, enRuta: true },
      { codigo: '25001', nombre: null, enRuta: false },
    ],
  };
}

async function abrirHoy(page: import('@playwright/test').Page, estado = estadoBase()) {
  await consolaSinDatos(page);
  const servidor = await servidorRecogida(page, estado);
  await loginAs(page, OPERACIONES_USER, { funciones: [...funcionesDe(OPERACIONES_USER), ...FUNCIONES_RECOGIDA] });
  await page.goto('/flito/logistica');
  await expect(page.getByRole('heading', { name: 'Recogidas del lunes 14 de diciembre' })).toBeVisible();
  return servidor;
}

const llave = (n: number, tipoDocumento: 'licencia_transito' | 'placa' = 'licencia_transito') => ({ tramiteId: `tr-e2e-${n}`, tipoDocumento });

test.describe('FLITO — Logística · Hoy: la recogida del día (Épica #15021)', () => {
  test('filtra, agrupa por OT, marca el grupo y lo pasa a «Llegan por correo a FLIT»', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    await expect(page.getByRole('tab', { name: 'Hoy' })).toHaveAttribute('aria-selected', 'true');
    const filtros = page.getByRole('group', { name: 'Filtros de pendientes' });

    await filtros.getByRole('button', { name: /^Compañía / }).click();
    await page.getByRole('checkbox', { name: 'Concesionario Demo Norte (3)' }).check();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Se ven 3 de 5 documentos pendientes.')).toBeVisible();

    await filtros.getByRole('button', { name: 'Agrupar por: Compañía' }).click();
    await page.getByRole('radio', { name: 'OT', exact: true }).click();
    const grupo = 'Secretaría de Movilidad de Manizales · Transportes Demo Norte';
    await expect(page.getByTestId('grupo-ot:17001|prov-demo-norte')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('grupo-ot:11001|prov-demo-norte')).toBeVisible();
    const tabla = page.getByRole('table', { name: `Pendientes de ${grupo}` });
    await expect(tabla.getByRole('row')).toHaveCount(3);

    await tabla.getByRole('checkbox', { name: 'Seleccionar todas las filas' }).check();
    const barra = page.getByTestId('barra-lote');
    await expect(barra).toContainText('2 seleccionados');
    await expect(barra.getByRole('button', { name: 'Mandar a recoger (2)' })).toBeEnabled();
    await barra.getByRole('button', { name: 'Llega por correo a FLIT (2)' }).click();

    const dialogo = page.getByRole('dialog', { name: 'Llega por correo a FLIT' });
    const confirmar = dialogo.getByRole('button', { name: 'Marcar como correo a FLIT (2)' });
    await expect(confirmar).toBeDisabled();
    await dialogo.getByLabel('Motivo (obligatorio)').fill('  El organismo los envía por correo certificado ');
    await confirmar.click();
    await expect(dialogo).toBeHidden();
    await expect(page.getByText('2 documentos pasaron a «Llegan por correo a FLIT».')).toBeVisible();

    expect(peticiones.acciones).toHaveLength(1);
    expect(peticiones.acciones[0]).toEqual({
      accion: 'por_correo', motivo: 'El organismo los envía por correo certificado',
      documentos: expect.arrayContaining([llave(1), llave(1, 'placa')]),
    });
    expect(peticiones.acciones[0].documentos).toHaveLength(2);
    await expect(page.getByTestId('grupo-ot:17001|prov-demo-norte')).toHaveCount(0);
    await expect(page.getByTestId('bloque-correo')).toContainText('Llegan por correo a FLIT');
    await expect(page.getByTestId('bloque-correo')).toContainText('2');
    await expect(barra).toHaveCount(0);
  });

  test('marca de dos proveedores, resuelve el conflicto con un mensajero del otro proveedor y manda', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    await page.getByRole('checkbox', { name: 'Seleccionar la licencia de ZZA 101' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar la licencia de ZZC 303' }).check();
    await page.getByTestId('barra-lote').getByRole('button', { name: 'Mandar a recoger (2)' }).click();

    const modal = page.getByRole('dialog', { name: 'Mandar a recoger' });
    const principal = modal.getByLabel('Mensajero para toda la recogida');
    await expect(principal).toHaveValue('51');
    await expect(modal.getByText('Es el último que usó.')).toBeVisible();
    const conflicto = modal.getByTestId('conflicto-prov-demo-sur');
    await expect(conflicto).toContainText(
      '1 documento es de una compañía que trabaja con Mensajería Demo Sur. Mensajero Demo (Transportes Demo Norte) no puede recogerlo.');
    const pie = modal.getByTestId('pie-envio');
    await expect(pie).toHaveText('Falta 1 OT por resolver: elija un mensajero de su proveedor o desmarque su documento.');
    const mandar = modal.getByRole('button', { name: 'Mandar a recoger (2)' });
    await expect(mandar).toBeDisabled();

    await conflicto.getByLabel('Elegir mensajero de Mensajería Demo Sur para el marcado').selectOption({ label: 'Laura Demo' });
    await expect(conflicto).toContainText('Listo: va con Laura Demo.');
    await expect(pie).toHaveText('Salen 2 mensajeros: Laura Demo con 1 documento y Mensajero Demo con 1.');
    await expect(mandar).toBeEnabled();
    await mandar.click();

    await expect(modal).toBeHidden();
    await expect(page.getByText('Recogida 2 enviada: 2 documentos con 2 mensajeros.')).toBeVisible();
    expect(peticiones.envios).toHaveLength(1);
    expect(peticiones.envios[0].idempotencia).toBeTruthy();
    expect(peticiones.envios[0].cuerpo.documentos).toEqual(expect.arrayContaining([llave(1), llave(3)]));
    expect(peticiones.envios[0].cuerpo.documentos).toHaveLength(2);
    expect(peticiones.envios[0].cuerpo.asignaciones).toEqual(expect.arrayContaining([
      { organismoCodigo: '17001', proveedorLogisticaId: NORTE.id, mensajeroId: 51 },
      { organismoCodigo: '17001', proveedorLogisticaId: SUR.id, mensajeroId: 61 },
    ]));
    expect(peticiones.envios[0].cuerpo.asignaciones).toHaveLength(2);

    const enviadas = page.getByTestId('recogidas-enviadas');
    await expect(enviadas.getByRole('heading', { name: 'Recogida 2 · 10:20 a. m.' })).toBeFocused();
    await expect(enviadas.getByRole('list', { name: 'Mensajeros de la recogida 2' })).toContainText('Laura Demo · Mensajería Demo Sur');
    const pendientes = page.getByRole('region', { name: 'Pendientes' });
    await expect(pendientes.getByRole('row', { name: /ZZC 303/ })).toHaveCount(0);
    await expect(pendientes.getByRole('row', { name: /ZZD 404/ })).toHaveCount(1);
  });

  test('desmarca los registros en conflicto: la recogida sale sin ellos y siguen en pendientes', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    for (const placa of ['ZZA 101', 'ZZC 303', 'ZZD 404']) {
      await page.getByRole('checkbox', { name: `Seleccionar la licencia de ${placa}` }).check();
    }
    await page.getByTestId('barra-lote').getByRole('button', { name: 'Mandar a recoger (3)' }).click();

    const modal = page.getByRole('dialog', { name: 'Mandar a recoger' });
    const conflicto = modal.getByTestId('conflicto-prov-demo-sur');
    await expect(conflicto).toContainText('2 documentos son de compañías que trabajan con Mensajería Demo Sur.');
    await expect(modal.getByRole('button', { name: 'Mandar a recoger (3)' })).toBeDisabled();

    await conflicto.getByRole('checkbox', { name: 'Seleccionar todas las filas' }).uncheck();
    await expect(conflicto).toContainText('Desmarcados: los 2 siguen en pendientes y no van en esta recogida.');
    await expect(modal.getByTestId('pie-envio')).toHaveText('Sale Mensajero Demo con 1 documento.');
    await modal.getByRole('button', { name: 'Mandar a recoger (1)' }).click();

    await expect(modal).toBeHidden();
    await expect(page.getByText('Recogida 2 enviada: 1 documento con Mensajero Demo (Transportes Demo Norte).')).toBeVisible();
    expect(peticiones.envios.map((e) => e.cuerpo)).toEqual([{
      documentos: [llave(1)],
      asignaciones: [{ organismoCodigo: '17001', proveedorLogisticaId: NORTE.id, mensajeroId: 51 }],
    }]);

    const pendientes = page.getByRole('region', { name: 'Pendientes' });
    for (const placa of ['ZZC 303', 'ZZD 404']) {
      const fila = pendientes.getByRole('row', { name: new RegExp(placa) });
      await expect(fila).toBeVisible();
      await expect(fila.getByRole('checkbox')).not.toBeChecked();
    }
    await expect(page.getByTestId('barra-lote')).toHaveCount(0);
  });

  test('«Ver documentos»: devuelve uno a pendientes y, al devolver el último, la recogida queda anulada', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    const enviadas = page.getByTestId('recogidas-enviadas');
    await expect(enviadas.getByRole('heading', { name: 'Recogida 1 · 9:10 a. m.' })).toBeVisible();
    await expect(enviadas.getByText('Enviada', { exact: true })).toBeVisible();
    await enviadas.getByRole('button', { name: 'Ver los documentos de la recogida 1' }).click();

    const panel = page.getByRole('dialog', { name: 'Recogida 1 · 9:10 a. m.' });
    await expect(panel.getByRole('button', { name: /^Liberar la OT Secretaría de Movilidad de Bogotá/ })).toBeVisible();
    await panel.getByRole('button', { name: 'Devolver a pendientes la licencia de ZZE 505' }).click();
    await expect(page.getByText('Licencia de ZZE 505 salió de la recogida 1 y volvió a pendientes.')).toBeVisible();
    const vecino = panel.getByRole('button', { name: 'Devolver a pendientes la licencia de ZZF 606' });
    await expect(vecino).toBeFocused();
    await expect(panel.getByRole('button', { name: 'Devolver a pendientes la licencia de ZZE 505' })).toHaveCount(0);
    const pendientes = page.getByRole('region', { name: 'Pendientes' });
    await expect(pendientes.getByRole('row', { name: /ZZE 505/ })).toBeVisible();

    await vecino.click();
    await expect(page.getByText(
      'Licencia de ZZF 606 salió de la recogida 1 y volvió a pendientes. La recogida 1 quedó sin documentos y se anuló.')).toBeVisible();
    await expect(panel).toBeHidden();
    await expect(enviadas.getByRole('heading', { name: 'Recogida 1 · 9:10 a. m.' })).toBeFocused();
    await expect(enviadas.getByText('Anulada', { exact: true })).toBeVisible();
    await expect(enviadas.getByText(/Se devolvieron todos sus documentos/)).toBeVisible();
    await expect(enviadas.getByRole('button', { name: 'Ver los documentos de la recogida 1' })).toHaveCount(0);
    await expect(pendientes.getByRole('row', { name: /ZZF 606/ })).toBeVisible();
    expect(peticiones.devoluciones).toEqual([{ documentos: [llave(5)] }, { documentos: [llave(6)] }]);
  });

  test('estados: error con «Reintentar» y, sin nada que recoger ni organismos activos, los vacíos', async ({ page }) => {
    await consolaSinDatos(page);
    // Parámetros, festivos y organismos del servidor simulado; la lectura de «Hoy» la manda la ruta de abajo (gana la última).
    await servidorRecogida(page, { ...estadoBase(), documentos: [], recogidas: [], ots: [], organismos: [] });
    let falla = true;
    await page.route(/\/api\/flito\/logistica\/recogida\/hoy$/, (route) => (falla
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom', codigo: 'ERROR' }) })
      : route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify(lecturaHoy({ ...estadoBase(), documentos: [], recogidas: [], ots: [] })),
      })));
    await loginAs(page, OPERACIONES_USER, { funciones: [...funcionesDe(OPERACIONES_USER), ...FUNCIONES_RECOGIDA] });
    await page.goto('/flito/logistica');

    await expect(page.getByText('No pudimos cargar las recogidas.')).toBeVisible();
    await expect(page.getByText('boom')).toHaveCount(0);
    falla = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('No hay documentos por recoger.')).toBeVisible();
    await expect(page.getByTestId('config-recogida')).toBeVisible();
    await page.getByTestId('config-recogida').click();
    await expect(page.getByRole('region', { name: 'Organismos en ruta' }).getByText('No hay organismos de tránsito activos.')).toBeVisible();
  });

  // Bloque 1b: «Organismos en ruta», en los parámetros de la recogida. Un PUT por cambio; si falla, el interruptor vuelve.
  // (El chip «Sin recogida» y los rótulos de la línea de tiempo los cubre `flito-logistica-linea-tiempo.spec.ts`, del 1a.)
  test('organismos en ruta: quien solo consulta la recogida los ve sin interruptor, y si no cargan se reintenta', async ({ page }) => {
    await consolaSinDatos(page);
    await servidorRecogida(page, estadoBase());
    let falla = true;
    await page.route(/\/api\/flito\/logistica\/recogida\/organismos$/, (route) => (falla
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom', codigo: 'ERROR' }) })
      : route.fallback()));
    const sinRecogida = funcionesDe(OPERACIONES_USER).filter((f) => !f.startsWith('logistica.recogida.'));
    await loginAs(page, OPERACIONES_USER, { funciones: [...sinRecogida, 'logistica.recogida.ver'] });
    await page.goto('/flito/logistica');
    await expect(page.getByRole('heading', { name: 'Recogidas del lunes 14 de diciembre' })).toBeVisible();

    await page.getByTestId('config-recogida').click();
    const seccion = page.getByRole('region', { name: 'Organismos en ruta' });
    await expect(seccion.getByText('No pudimos cargar los organismos.')).toBeVisible();
    await expect(seccion.getByText('boom')).toHaveCount(0);
    falla = false;
    await seccion.getByRole('button', { name: 'Reintentar' }).click();

    await expect(seccion.getByText('2 organismos en ruta · 1 fuera de ruta')).toBeVisible();
    await expect(seccion.getByRole('switch')).toHaveCount(0);
    await expect(seccion.getByTestId('organismo-17001')).toContainText('Secretaría de Movilidad de Manizales');
    await expect(seccion.getByTestId('organismo-17001')).toContainText('En ruta');
    // Sin alias, el organismo se nombra por su código.
    await expect(seccion.getByTestId('organismo-25001')).toContainText('Organismo 25001');
    await expect(seccion.getByTestId('organismo-25001')).toContainText('Fuera de ruta');
  });

  test('organismos en ruta: sacar uno de la ruta manda un solo PUT, avisa y lo suyo pasa a «Llegan por correo a FLIT»', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    await page.getByTestId('config-recogida').click();
    const seccion = page.getByRole('region', { name: 'Organismos en ruta' });
    const manizales = seccion.getByRole('switch', { name: 'Secretaría de Movilidad de Manizales en ruta' });
    await expect(manizales).toHaveAttribute('aria-checked', 'true');

    await manizales.click();
    await expect(page.getByText(
      'Secretaría de Movilidad de Manizales quedó fuera de ruta: lo pendiente de ese organismo llega por correo a FLIT.',
    )).toBeVisible();
    await expect(manizales).toHaveAttribute('aria-checked', 'false');
    await expect(seccion.getByTestId('organismo-17001')).toContainText('Fuera de ruta');
    await expect(seccion.getByText('1 organismo en ruta · 2 fuera de ruta')).toBeVisible();
    expect(peticiones.organismos).toEqual([{ codigo: '17001', cuerpo: { enRuta: false } }]);

    // «Hoy» vuelve a leer: lo pendiente de Manizales (ZZA101 con su placa, ZZC303 y ZZD404) llega por correo, sin marca.
    const correo = page.getByTestId('bloque-correo');
    await expect(correo).toContainText('(4)');
    await correo.click();
    const tabla = page.getByRole('table', { name: 'Documentos que llegan por correo a FLIT' });
    await expect(tabla.getByText('Organismo fuera de ruta')).toHaveCount(4);
    expect(peticiones.organismos).toHaveLength(1);
  });

  test('organismos en ruta: si el cambio falla, el interruptor vuelve a como estaba y queda el aviso', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    let intentos = 0;
    await page.route(/\/api\/flito\/logistica\/recogida\/organismos\/11001\/en-ruta$/, (route) => {
      intentos += 1;
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom', codigo: 'ERROR' }) });
    });
    await page.getByTestId('config-recogida').click();
    const seccion = page.getByRole('region', { name: 'Organismos en ruta' });
    const bogota = seccion.getByRole('switch', { name: 'Secretaría de Movilidad de Bogotá en ruta' });

    await bogota.click();
    await expect(seccion.getByRole('alert')).toContainText(
      'No pudimos cambiar Secretaría de Movilidad de Bogotá: sigue en ruta. Inténtelo de nuevo.',
    );
    await expect(bogota).toHaveAttribute('aria-checked', 'true');
    await expect(seccion.getByTestId('organismo-11001')).toContainText('En ruta');
    await expect(seccion.getByText('2 organismos en ruta · 1 fuera de ruta')).toBeVisible();
    await expect(page.getByText('boom')).toHaveCount(0);
    await expect(page.getByText(/quedó fuera de ruta/)).toHaveCount(0);
    expect(intentos).toBe(1);
    expect(peticiones.organismos).toHaveLength(0);
  });
});
