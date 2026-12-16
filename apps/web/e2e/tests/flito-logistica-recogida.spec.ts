// Épica #15021 (bloque 1, PR 1b) — pestaña «Hoy» de Logística: la recogida del día (spec UX v2.1, diseño §9.1).
// El API de la recogida está simulado con estado (`e2e/helpers/recogidaHoy.ts`): se verifica el cableado de la UI y
// el cuerpo que manda (envío con un mensajero por OT, acciones del lote, devoluciones, cambio de mensajero, «Liberar
// OT», parámetros, festivos y organismos en ruta), quién ve la pestaña, y que «Hoy» vuelva a leer cuando cambia lo que
// cuenta sus días (festivos).
// Bloque 5: los parámetros, organismos y festivos salieron de «Hoy» a «Configuración › Parámetros y festivos»; al
// volver, «Hoy» lee de nuevo (cada etapa carga lo suyo al entrar).
import type { Page } from '@playwright/test';
import type { DocumentoHoyDto, EnvioCuerpo, ItemOtDto, NovedadRecogidaDto, OtRecogidaDto, TipoEnlace } from '@operaciones/shared-types';
import { test, expect } from '../helpers/fixtures';
import { funcionesDe, loginAs, OPERACIONES_USER } from '../helpers/auth';
import { consolaSinDatos, json, lecturaHoy, servidorRecogida, type EstadoRecogidaHoy } from '../helpers/recogidaHoy';
import { abrirConfiguracion, enlaceEtapa, tiraEtapas } from '../helpers/consolaLogistica';

const HOY = '2026-12-14';
const OPERADOR = 'ANA DEMO PRUEBA';
const MANIZALES = { organismoCodigo: '17001', organismoNombre: 'Secretaría de Movilidad de Manizales' };
const BOGOTA = { organismoCodigo: '11001', organismoNombre: 'Secretaría de Movilidad de Bogotá' };
const NORTE = { id: 'prov-demo-norte', nombre: 'Transportes Demo Norte' };
const SUR = { id: 'prov-demo-sur', nombre: 'Mensajería Demo Sur' };
const CIA_NORTE = { companiaId: 901, companiaNombre: 'Concesionario Demo Norte' };
const CIA_SUR = { companiaId: 902, companiaNombre: 'Concesionario Demo Sur' };
const CIA_CENTRO = { companiaId: 903, companiaNombre: 'Concesionario Demo Centro' };
const CIA_OESTE = { companiaId: 904, companiaNombre: 'Concesionario Demo Oeste' };
const ENVIADA_1 = `${HOY}T14:10:00.000Z`;
const FUNCIONES_RECOGIDA = ['logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.asignar'];

type Ref = { id: string; nombre: string };
type Cia = typeof CIA_NORTE;
type Org = typeof MANIZALES;

function doc(n: number, placa: string, cia: Cia, prov: Ref, org: Org, extra: Partial<DocumentoHoyDto> = {}): DocumentoHoyDto {
  const esPlaca = extra.tipoDocumento === 'placa';
  return {
    tramiteId: `tr-e2e-${n}`, tipoDocumento: 'licencia_transito',
    nombreDocumento: esPlaca ? 'Placa' : 'Licencia de tránsito', ordenDocumento: esPlaca ? 20 : 10, documentoId: null, idFlit: `FLIT-E2E-${n}`, placa,
    tipoTramite: 'Matrícula inicial', ...cia, ...org, proveedorLogisticaId: prov.id, proveedorNombre: prov.nombre,
    tramiteCreadoEn: '2026-12-09T15:00:00.000Z', entroEn: '2026-12-11T15:00:00.000Z', dias: 1, alerta: false,
    situacion: 'por_enviar', clavesTramite: [esPlaca ? 'placa' : 'licencia_transito'], ...extra,
  };
}

/** B1b (ADR-0063): `clavesTramite` = todas las claves de las filas del mismo trámite (igual en todas ellas). */
function conClaves(docs: DocumentoHoyDto[]): DocumentoHoyDto[] {
  const claves = new Map<string, string[]>();
  for (const d of docs) claves.set(d.tramiteId, [...new Set([...(claves.get(d.tramiteId) ?? []), ...d.clavesTramite])]);
  return docs.map((d) => ({ ...d, clavesTramite: claves.get(d.tramiteId) ?? d.clavesTramite }));
}

/** La recogida 1 de hoy: una OT (Bogotá · Transportes Demo Norte) con dos licencias de Concesionario Demo Centro. */
const OT_1: OtRecogidaDto = {
  id: 'ot-e2e-1', recogidaId: 'rec-e2e-1', recogidaNumero: 1, enviadaEn: ENVIADA_1, ...BOGOTA, proveedor: NORTE,
  mensajero: { id: 52, nombre: 'Andrés Demo' }, asignadoPorNombre: OPERADOR, asignadoEn: ENVIADA_1, estado: 'enviada',
  iniciadaEn: null, cerradaEn: null, diasAbierta: 0, alerta: false, version: 1, cifras: { esperados: 2, recogidos: 0, noEstaba: 0, devueltos: 0 },
};
/** Bloque 2 [P11]: un documento de una OT empezada, como lo da `GET /ots/:otId/items`. */
const item = (n: number, placa: string, estado: ItemOtDto['estado'], origen: ItemOtDto['origen']): ItemOtDto => ({
  itemId: `item-e2e-${n}`, tramiteId: `tr-e2e-${n}`, tipoDocumento: 'licencia_transito', nombreDocumento: 'Licencia de tránsito', placa, companiaNombre: CIA_CENTRO.companiaNombre,
  estado, origen, marcadoEn: estado === 'esperado' ? null : `${HOY}T14:50:00.000Z`,
});
const enOt1 = (): Partial<DocumentoHoyDto> => ({
  situacion: 'en_ot',
  ot: { id: OT_1.id, recogidaId: OT_1.recogidaId, recogidaNumero: 1, enviadaEn: ENVIADA_1, estado: 'enviada', mensajeroNombre: 'Andrés Demo' },
});

function estadoBase(): EstadoRecogidaHoy {
  return {
    hoy: HOY,
    operador: OPERADOR,
    proximoEnvio: `${HOY}T15:20:00.000Z`,
    documentos: conClaves([
      doc(1, 'ZZA101', CIA_NORTE, NORTE, MANIZALES),
      doc(1, 'ZZA101', CIA_NORTE, NORTE, MANIZALES, { tipoDocumento: 'placa' }),
      doc(2, 'ZZB202', CIA_NORTE, NORTE, BOGOTA, { dias: 3, alerta: true }),
      doc(3, 'ZZC303', CIA_SUR, SUR, MANIZALES, { dias: 2 }),
      doc(4, 'ZZD404', CIA_SUR, SUR, MANIZALES),
      doc(5, 'ZZE505', CIA_CENTRO, NORTE, BOGOTA, enOt1()),
      doc(6, 'ZZF606', CIA_CENTRO, NORTE, BOGOTA, enOt1()),
    ]),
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
      diasAlertaSinRecoger: 3, diasAlertaEnFlit: 5,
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

async function abrirHoy(page: Page, estado = estadoBase(), otrasFunciones: string[] = [], user = OPERACIONES_USER) {
  await consolaSinDatos(page);
  const servidor = await servidorRecogida(page, estado);
  await loginAs(page, user, { funciones: [...funcionesDe(user), ...FUNCIONES_RECOGIDA, ...otrasFunciones] });
  await page.goto('/flito/logistica');
  await expect(page.getByRole('heading', { name: 'Recogidas del lunes 14 de diciembre' })).toBeVisible();
  return servidor;
}

/** Entra a Logística con un enlace (compañía, proveedor…) y las tres funciones de la recogida. */
async function entrarConEnlace(page: Page, tipoEnlace: TipoEnlace) {
  await consolaSinDatos(page);
  const servidor = await servidorRecogida(page, estadoBase());
  await loginAs(page, { ...OPERACIONES_USER, tipoEnlace }, { funciones: [...funcionesDe(OPERACIONES_USER), ...FUNCIONES_RECOGIDA] });
  await page.goto('/flito/logistica');
  return servidor;
}

const llave = (n: number, tipoDocumento: 'licencia_transito' | 'placa' = 'licencia_transito') => ({ tramiteId: `tr-e2e-${n}`, tipoDocumento });

/** El documento `n` de un estado del servidor simulado (el vivo, para cambiarlo «por detrás» de la pantalla). */
function docDe(estado: EstadoRecogidaHoy, n: number, tipoDocumento: 'licencia_transito' | 'placa' = 'licencia_transito') {
  const d = estado.documentos.find((x) => x.tramiteId === `tr-e2e-${n}` && x.tipoDocumento === tipoDocumento);
  if (!d) throw new Error(`El servidor simulado no tiene el documento ${n} (${tipoDocumento})`);
  return d;
}

const avisoSinProveedor = (page: Page) => page.getByRole('alert').filter({ hasText: 'proveedor de logística' });

/** La métrica «Con alerta» de la cabecera de «Hoy» y su cifra. */
const kpiAlerta = (page: Page) => page.locator('[data-kit="metrica"]').filter({ hasText: 'Con alerta' });
const cifraAlerta = (page: Page) => kpiAlerta(page).locator('.metrica__cifra');

test.describe('FLITO — Logística · Hoy: la recogida del día (Épica #15021)', () => {
  test('filtra, agrupa por OT, marca el grupo y lo pasa a «Llegan por correo a FLIT»', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    await expect(enlaceEtapa(page, 'hoy')).toHaveAttribute('aria-current', 'page');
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
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZA 101' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZC 303' }).check();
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

  test('B1b: «Documentos de cada trámite» va bajo el mensajero; quitar uno, sumar otro del catálogo y mandar las llaves finales', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZA 101' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZB 202' }).check();
    await page.getByTestId('barra-lote').getByRole('button', { name: 'Mandar a recoger (2)' }).click();

    const modal = page.getByRole('dialog', { name: 'Mandar a recoger' });
    const principal = modal.getByLabel('Mensajero para toda la recogida');
    await expect(principal).toHaveValue('51');
    // El mensajero va arriba de todo; la sección de documentos, plegada y debajo.
    const seccion = modal.getByTestId('documentos-del-envio');
    const boton = modal.getByTestId('documentos-tramite');
    await expect(boton).toHaveAttribute('aria-expanded', 'false');
    await expect(seccion).toContainText('Licencia de tránsito en los 2. Puede sumar o quitar documentos en cada trámite.');
    const [yMensajero, ySeccion] = await Promise.all([principal.boundingBox(), seccion.boundingBox()]);
    expect(yMensajero && ySeccion && yMensajero.y < ySeccion.y).toBe(true);
    await boton.click();
    await expect(boton).toHaveAttribute('aria-expanded', 'true');

    // ZZA 101 ya tiene la placa (pendiente, sin marcar en la página): no se ofrece. ZZB 202 no la tiene: se puede sumar.
    const tr1 = seccion.getByTestId('tramite-FLIT-E2E-1');
    const tr2 = seccion.getByTestId('tramite-FLIT-E2E-2');
    await expect(tr1.getByRole('checkbox', { name: 'Licencia de tránsito' })).toBeChecked();
    await expect(tr1.getByRole('checkbox', { name: /Placa/ })).toHaveCount(0);
    await expect(tr1.getByRole('checkbox', { name: 'Sumar Tarjeta de operación' })).not.toBeChecked();
    await expect(tr2.getByRole('checkbox', { name: 'Sumar Placa' })).not.toBeChecked();

    // Vaciar ZZA 101 no bloquea: no va y sigue en pendientes.
    await tr1.getByRole('checkbox', { name: 'Licencia de tránsito' }).uncheck();
    await expect(tr1).toContainText('Sin documentos: no va en esta recogida y sigue en pendientes.');
    const pie = modal.getByTestId('pie-envio');
    await expect(pie).toHaveText('Sale Mensajero Demo con 1 documento.');
    await expect(modal.getByRole('button', { name: 'Mandar a recoger (1)' })).toBeEnabled();

    // Sumar la placa a ZZB 202: cuenta en el pie y en el botón.
    await tr2.getByRole('checkbox', { name: 'Sumar Placa' }).check();
    await expect(tr2.getByRole('checkbox', { name: 'Placa' })).toBeChecked();
    await expect(pie).toHaveText('Sale Mensajero Demo con 2 documentos.');
    await expect(seccion).toContainText('Licencia de tránsito en 1 · Placa en 1 · 1 trámite sin documentos.');

    // Sin ningún documento, el envío se deshabilita con su motivo; volver a marcar lo habilita.
    await tr2.getByRole('checkbox', { name: 'Licencia de tránsito' }).uncheck();
    await tr2.getByRole('checkbox', { name: 'Placa' }).uncheck();
    await expect(tr2.getByRole('checkbox', { name: 'Sumar Placa' })).not.toBeChecked();
    await expect(pie).toHaveText('No queda nada marcado: marque al menos un documento.');
    await expect(modal.getByRole('button', { name: 'Mandar a recoger (0)' })).toBeDisabled();
    await tr2.getByRole('checkbox', { name: 'Licencia de tránsito' }).check();
    await tr2.getByRole('checkbox', { name: 'Sumar Placa' }).check();
    await modal.getByRole('button', { name: 'Mandar a recoger (2)' }).click();

    await expect(modal).toBeHidden();
    expect(peticiones.envios.map((e) => e.cuerpo)).toEqual([{
      documentos: [llave(2), llave(2, 'placa')],
      asignaciones: [{ organismoCodigo: '11001', proveedorLogisticaId: NORTE.id, mensajeroId: 51 }],
    }]);
    // Lo desmarcado sigue en pendientes.
    await expect(page.getByRole('region', { name: 'Pendientes' }).getByRole('row', { name: /ZZA 101/ }).first()).toBeVisible();
  });

  test('B1b: el 409 de un documento sumado que el trámite ya tiene se explica en lenguaje de negocio, no el error crudo', async ({ page }) => {
    await abrirHoy(page);
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZB 202' }).check();
    await page.getByTestId('barra-lote').getByRole('button', { name: 'Mandar a recoger (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Mandar a recoger' });
    const seccion = modal.getByTestId('documentos-del-envio');
    await modal.getByTestId('documentos-tramite').click();
    await seccion.getByTestId('tramite-FLIT-E2E-2').getByRole('checkbox', { name: 'Sumar Placa' }).check();
    await page.route(/\/api\/flito\/logistica\/recogida\/envios$/, (route) => json(route, {
      error: 'Hay documentos que no se pueden enviar', codigo: 'DOCUMENTOS_NO_ENVIABLES',
      detalle: { documentos: [{ ...llave(2, 'placa'), motivo: 'no_pendiente' }] },
    }, 409));
    await modal.getByRole('button', { name: 'Mandar a recoger (2)' }).click();

    await expect(modal).toBeHidden();
    await expect(page.getByText(
      'No se pudo sumar un documento porque el trámite ya lo tiene en otro estado: placa de ZZB 202. El otro sigue pendiente.')).toBeVisible();
    await expect(page.getByText('Hay documentos que no se pueden enviar')).toHaveCount(0);
  });

  test('desmarca los registros en conflicto: la recogida sale sin ellos y siguen en pendientes', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    for (const placa of ['ZZA 101', 'ZZC 303', 'ZZD 404']) {
      await page.getByRole('checkbox', { name: `Seleccionar licencia de tránsito de ${placa}` }).check();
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
    await panel.getByRole('button', { name: 'Devolver a pendientes licencia de tránsito de ZZE 505' }).click();
    await expect(page.getByText('Licencia de tránsito de ZZE 505 salió de la recogida 1 y volvió a pendientes.')).toBeVisible();
    const vecino = panel.getByRole('button', { name: 'Devolver a pendientes licencia de tránsito de ZZF 606' });
    await expect(vecino).toBeFocused();
    await expect(panel.getByRole('button', { name: 'Devolver a pendientes licencia de tránsito de ZZE 505' })).toHaveCount(0);
    const pendientes = page.getByRole('region', { name: 'Pendientes' });
    await expect(pendientes.getByRole('row', { name: /ZZE 505/ })).toBeVisible();

    await vecino.click();
    await expect(page.getByText(
      'Licencia de tránsito de ZZF 606 salió de la recogida 1 y volvió a pendientes. La recogida 1 quedó sin documentos y se anuló.')).toBeVisible();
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
    await expect(page.getByTestId('config-recogida')).toHaveCount(0);
    await abrirConfiguracion(page, 'parametros');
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

    await abrirConfiguracion(page, 'parametros');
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

  test('organismos en ruta: sacar uno de la ruta manda un solo PUT, avisa y, al volver, lo suyo llega por correo a FLIT', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    await abrirConfiguracion(page, 'parametros');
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

    // Al volver, «Hoy» lee de nuevo: lo pendiente de Manizales (ZZA101 con su placa, ZZC303 y ZZD404) llega por correo.
    await page.getByRole('link', { name: 'Volver a Hoy' }).click();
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
    await abrirConfiguracion(page, 'parametros');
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

// Quién ve la pestaña: el API sirve la recogida a usuarios sin enlace y al proveedor (`soloSinEnlaceOProveedor`);
// marcar y operar es solo de quien no tiene enlace, y el proveedor asigna mensajero.
test.describe('FLITO — Logística · Hoy: quién la ve (Épica #15021)', () => {
  test('un usuario con enlace a una compañía no ve «Hoy» ni pide la recogida, aunque tenga las funciones', async ({ page }) => {
    const pedidas: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/flito/logistica/recogida/')) pedidas.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    await entrarConEnlace(page, 'compania');
    await expect(tiraEtapas(page)).toBeVisible();
    await expect(enlaceEtapa(page, 'hoy')).toHaveCount(0);
    await expect(page.getByTestId('etapa-hoy')).toHaveCount(0);
    expect(pedidas).toEqual([]);
  });

  test('el proveedor ve «Hoy» y cambia el mensajero, pero no marca documentos aunque tenga «operar»', async ({ page }) => {
    await entrarConEnlace(page, 'proveedor');
    await expect(page.getByRole('heading', { name: 'Recogidas del lunes 14 de diciembre' })).toBeVisible();
    await expect(enlaceEtapa(page, 'hoy')).toHaveAttribute('aria-current', 'page');
    const pendientes = page.getByRole('region', { name: 'Pendientes' });
    await expect(pendientes.getByRole('row', { name: /ZZA 101/ })).toHaveCount(2);
    await expect(pendientes.getByRole('checkbox', { name: /^Seleccionar/ })).toHaveCount(0);
    await expect(page.getByTestId('recogidas-enviadas').getByRole('button', { name: 'Cambiar el mensajero de la recogida 1' })).toBeVisible();
  });
});

test.describe('FLITO — Logística · Hoy: carga, filtros y cifras (Épica #15021)', () => {
  test('mientras la lectura no responde se ve el esqueleto «Cargando las recogidas»', async ({ page }) => {
    await consolaSinDatos(page);
    await servidorRecogida(page, estadoBase());
    let soltar = (): void => undefined;
    const respondida = new Promise<void>((resolve) => { soltar = () => resolve(); });
    // Retiene la lectura de «Hoy» hasta `soltar()`; luego responde el servidor simulado (registrado antes).
    await page.route(/\/api\/flito\/logistica\/recogida\/hoy$/, async (route) => { await respondida; await route.fallback(); });
    await loginAs(page, OPERACIONES_USER, { funciones: [...funcionesDe(OPERACIONES_USER), ...FUNCIONES_RECOGIDA] });
    await page.goto('/flito/logistica');

    const cargando = page.getByRole('status', { name: 'Cargando las recogidas' });
    await expect(cargando).toBeVisible();
    soltar();
    await expect(page.getByRole('heading', { name: 'Recogidas del lunes 14 de diciembre' })).toBeVisible();
    await expect(cargando).toHaveCount(0);
  });

  test('B1a: «Documento» ofrece los nombres del catálogo en su orden (no el alfabético) y filtra por la clave', async ({ page }) => {
    const estado = estadoBase();
    // La placa va antes en el catálogo: el filtro sigue `ordenDocumento`, no el nombre.
    docDe(estado, 1, 'placa').ordenDocumento = 5;
    await abrirHoy(page, estado);
    const filtros = page.getByRole('group', { name: 'Filtros de pendientes' });
    await filtros.getByRole('button', { name: /^Documento / }).click();
    const opciones = page.getByRole('radio');
    await expect(opciones).toHaveCount(3);
    await expect(opciones.nth(0)).toHaveAccessibleName('Todos');
    await expect(opciones.nth(1)).toHaveAccessibleName('Placa (1)');
    await expect(opciones.nth(2)).toHaveAccessibleName(/^Licencia de tránsito \(\d+\)$/);
    await opciones.nth(1).click();
    await expect(page.getByText('Se ven 1 de 5 documentos pendientes.')).toBeVisible();
  });

  test('filtra por OT y por fecha de creación del trámite, y agrupa por «Ninguno»', async ({ page }) => {
    const estado = estadoBase();
    docDe(estado, 3).tramiteCreadoEn = '2026-12-01T15:00:00.000Z';
    await abrirHoy(page, estado);
    const filtros = page.getByRole('group', { name: 'Filtros de pendientes' });
    const pendientes = page.getByRole('region', { name: 'Pendientes' });

    await filtros.getByRole('button', { name: /^OT / }).click();
    await page.getByRole('checkbox', { name: 'Secretaría de Movilidad de Bogotá · Transportes Demo Norte (1)' }).check();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Se ven 1 de 5 documentos pendientes.')).toBeVisible();
    await filtros.getByRole('button', { name: 'Limpiar filtros' }).click();
    await expect(page.getByText(/^5 documentos pendientes/)).toBeVisible();

    // ZZC 303 se creó el 1 de diciembre: queda fuera del rango del 5 al 31.
    await filtros.getByRole('button', { name: /^Creación del trámite / }).click();
    const rango = page.getByRole('dialog', { name: 'Rango de fechas: Creación del trámite' });
    await rango.getByRole('button', { name: '2026-12-05' }).click();
    await rango.getByRole('button', { name: '2026-12-31' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Se ven 4 de 5 documentos pendientes.')).toBeVisible();
    await expect(pendientes.getByRole('row', { name: /ZZC 303/ })).toHaveCount(0);
    await filtros.getByRole('button', { name: 'Limpiar filtros' }).click();

    await filtros.getByRole('button', { name: 'Agrupar por: Compañía' }).click();
    await page.getByRole('radio', { name: 'Ninguno', exact: true }).click();
    // Sin grupos: una sola tabla con los 5 pendientes y su encabezado.
    await expect(page.getByRole('table', { name: 'Documentos pendientes' }).getByRole('row')).toHaveCount(6);
  });

  test('«Situación: Los gestiona el cliente» busca en el servidor con el filtro en el cuerpo, nunca en la URL', async ({ page }) => {
    const estado = estadoBase();
    estado.documentos.push(doc(9, 'ZZJ909', CIA_SUR, SUR, MANIZALES, {
      situacion: 'in_house',
      exclusion: { tipo: 'in_house', motivo: 'Lo recoge el cliente', creadaEn: '2026-10-01T15:00:00.000Z', creadaPorNombre: OPERADOR },
    }));
    const lecturas: string[] = [];
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.pathname.includes('/recogida/hoy')) lecturas.push(`${r.method()} ${url.pathname}${url.search}`);
    });
    const { peticiones } = await abrirHoy(page, estado);

    const filtros = page.getByRole('group', { name: 'Filtros de pendientes' });
    await filtros.getByRole('button', { name: /^Situación / }).click();
    await page.getByRole('radio', { name: 'Los gestiona el cliente', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Documentos que gestiona el cliente' })).toBeVisible();
    await expect(page.getByText('Se ven 1 documento que gestiona el cliente.')).toBeVisible();
    await expect(page.getByRole('table', { name: /^Pendientes de / })).toHaveCount(0);
    expect(peticiones.busquedas).toEqual([{ situaciones: ['in_house'] }]);
    expect(lecturas.filter((l) => l.startsWith('POST'))).toEqual(['POST /api/flito/logistica/recogida/hoy/buscar']);
    expect(lecturas.filter((l) => l.includes('?'))).toEqual([]);
  });

  test('lo que llega por correo, aunque traiga alerta, no cuenta en «Con alerta» ni sale con ese filtro', async ({ page }) => {
    const estado = estadoBase();
    estado.documentos.push(doc(7, 'ZZG707', CIA_SUR, SUR, MANIZALES, {
      dias: 4, alerta: true, situacion: 'por_correo',
      exclusion: { tipo: 'por_correo', motivo: 'Correo certificado', creadaEn: `${HOY}T13:00:00.000Z`, creadaPorNombre: OPERADOR },
    }));
    await abrirHoy(page, estado);
    // Solo cuenta ZZB 202 (pendiente, 3 días hábiles con el umbral en 3): ZZG 707 llega por correo.
    await expect(cifraAlerta(page)).toHaveText('1');
    await expect(kpiAlerta(page)).toContainText('lleva 3 días hábiles o más esperando');
    await expect(page.getByTestId('bloque-correo')).toBeVisible();

    await kpiAlerta(page).getByRole('button', { name: 'Ver cuáles' }).click();
    await expect(page.getByText('Se ven 1 de 5 documentos pendientes.')).toBeVisible();
    await expect(page.getByTestId('bloque-correo')).toHaveCount(0);
  });

  test('«Bloqueado · sin proveedor» se avisa, cuenta en «Con alerta» y no se puede mandar a recoger', async ({ page }) => {
    const estado = estadoBase();
    estado.documentos.push(doc(8, 'ZZH808', CIA_OESTE, NORTE, MANIZALES, {
      proveedorLogisticaId: null, proveedorNombre: null, situacion: 'bloqueado', bloqueo: 'sin_proveedor',
    }));
    await abrirHoy(page, estado);
    await expect(avisoSinProveedor(page).getByRole('paragraph')).toHaveText([
      '1 documento bloqueado: su compañía no tiene proveedor de logística',
      'Ningún mensajero puede recoger el documento de Concesionario Demo Oeste. Asígnele un proveedor en «Clientes y proveedores» y podrá mandarlo a recoger, con sus días contados.',
    ]);
    const pendientes = page.getByRole('region', { name: 'Pendientes' });
    await expect(pendientes.getByRole('row', { name: /ZZH 808/ })).toContainText('Bloqueado · sin proveedor');
    await expect(cifraAlerta(page)).toHaveText('2');
    await expect(kpiAlerta(page)).toContainText('1 por días hábiles · 1 sin proveedor');

    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZH 808' }).check();
    const barra = page.getByTestId('barra-lote');
    await expect(barra.getByRole('button', { name: 'Lo gestiona el cliente (1)' })).toBeVisible();
    await expect(barra.getByRole('button', { name: 'Llega por correo a FLIT (1)' })).toBeVisible();
    await expect(barra.getByRole('button', { name: /^Mandar a recoger/ })).toHaveCount(0);
    await expect(barra).toContainText(
      'El marcado está bloqueado: no se puede mandar a recoger hasta que su compañía tenga proveedor de logística.');
  });

  // Épica #15055 (B2): lo agregado desde el muro puede ser de una compañía con la logística apagada. El aviso no la da por encendida.
  test('agregado a la cuenta y sin proveedor: el aviso es cierto también con la logística apagada', async ({ page }) => {
    const estado = estadoBase();
    const bloqueado = { proveedorLogisticaId: null, proveedorNombre: null, situacion: 'bloqueado', bloqueo: 'sin_proveedor' } as const;
    estado.documentos.push(
      doc(8, 'ZZH808', CIA_OESTE, NORTE, MANIZALES, { ...bloqueado, estadoFlit: 'entregado', agregadaACuenta: true }),
      doc(9, 'ZZJ909', CIA_CENTRO, NORTE, MANIZALES, { ...bloqueado, estadoFlit: 'aprobado' }),
    );
    // Sin la página de clientes no se le manda a asignarlo: se le dice a quién pedírselo.
    const { allowedPages } = OPERACIONES_USER;
    await abrirHoy(page, estado, [], { ...OPERACIONES_USER, allowedPages: allowedPages.filter((p) => p !== 'clients') });
    const aviso = avisoSinProveedor(page);
    await expect(aviso.getByRole('paragraph')).toHaveText([
      '2 documentos bloqueados: sus compañías no tienen proveedor de logística',
      'Ningún mensajero puede recoger los documentos de Concesionario Demo Centro y Concesionario Demo Oeste. Pídale a quien administra «Clientes y proveedores» que les asigne un proveedor.',
    ]);
    await expect(aviso).not.toContainText(/encendida|prendida|activa/i);
    await expect(aviso.getByRole('button')).toHaveCount(0);
  });

  test('bajo el trámite, «Entregado» y «Agregada» salen solo en el documento que lo es', async ({ page }) => {
    const estado = estadoBase();
    docDe(estado, 1).estadoFlit = 'entregado';
    docDe(estado, 2).estadoFlit = 'aprobado';
    Object.assign(docDe(estado, 3), { estadoFlit: 'entregado', agregadaACuenta: true });
    await abrirHoy(page, estado);
    const pendientes = page.getByRole('region', { name: 'Pendientes' });
    // La celda entera: «Aprobado», lo habitual, no se dice.
    const tramite = (placa: RegExp) => pendientes.getByRole('row', { name: placa }).first().getByRole('cell').filter({ hasText: 'FLIT-E2E-' });
    await expect(tramite(/ZZA 101.*Licencia de tránsito/)).toHaveText('Matrícula inicialFLIT-E2E-1 · creado el 9 dic.Entregado');
    await expect(tramite(/ZZB 202/)).toHaveText('Matrícula inicialFLIT-E2E-2 · creado el 9 dic.');
    await expect(tramite(/ZZC 303/)).toHaveText('Matrícula inicialFLIT-E2E-3 · creado el 9 dic.EntregadoAgregada');
  });
});

test.describe('FLITO — Logística · Hoy: acciones del lote (Épica #15021)', () => {
  test('«Lo gestiona el cliente» pide motivo, va por documento (la placa sola) y «Volver a pendientes» lo deshace', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    await page.getByRole('checkbox', { name: 'Seleccionar placa de ZZA 101' }).check();
    const barra = page.getByTestId('barra-lote');
    await expect(barra).toContainText('1 seleccionado');
    // No existe «Quitar de hoy»: lo que no se recoge hoy se marca, con su motivo, como correo o como gestión del cliente.
    await expect(page.getByRole('button', { name: /Quitar/ })).toHaveCount(0);
    await barra.getByRole('button', { name: 'Lo gestiona el cliente (1)' }).click();

    const dialogo = page.getByRole('dialog', { name: 'Lo gestiona el cliente' });
    const confirmar = dialogo.getByRole('button', { name: /^Marcar como gestión del cliente/ });
    const motivo = dialogo.getByLabel('Motivo (obligatorio)');
    await expect(confirmar).toBeDisabled();
    await motivo.fill('   ');
    await expect(confirmar).toBeDisabled();
    await motivo.fill(' El cliente la recoge con su propio mensajero ');
    await confirmar.click();
    await expect(dialogo).toBeHidden();
    await expect(page.getByText('Placa de ZZA 101: ahora la gestiona el cliente.')).toBeVisible();
    expect(peticiones.acciones).toEqual([
      { accion: 'in_house', motivo: 'El cliente la recoge con su propio mensajero', documentos: [llave(1, 'placa')] },
    ]);
    // La licencia del mismo trámite sigue pendiente.
    const pendientes = page.getByRole('region', { name: 'Pendientes' });
    await expect(pendientes.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZA 101' })).toBeVisible();

    await page.getByTestId('bloque-cliente').click();
    const tablaCliente = page.getByRole('table', { name: 'Documentos que gestiona el cliente' });
    await expect(tablaCliente.getByRole('row')).toHaveCount(2);
    await tablaCliente.getByRole('checkbox', { name: 'Seleccionar placa de ZZA 101' }).check();
    await expect(barra.getByRole('button', { name: /^Mandar a recoger/ })).toHaveCount(0);
    await barra.getByRole('button', { name: 'Volver a pendientes (1)' }).click();
    await expect(page.getByText('Placa de ZZA 101 volvió a pendientes.')).toBeVisible();
    expect(peticiones.acciones[1]).toEqual({ accion: 'volver_a_pendientes', documentos: [llave(1, 'placa')] });
    await expect(page.getByTestId('bloque-cliente')).toHaveCount(0);
    await expect(pendientes.getByRole('checkbox', { name: 'Seleccionar placa de ZZA 101' })).toBeVisible();
  });

  test('los documentos que el servidor omite se ven con su motivo', async ({ page }) => {
    const { estado, peticiones } = await abrirHoy(page);
    for (const placa of ['ZZC 303', 'ZZD 404']) await page.getByRole('checkbox', { name: `Seleccionar licencia de tránsito de ${placa}` }).check();
    // Mientras tanto, otra persona pasó ZZC 303 a «Lo gestiona el cliente»: el servidor lo omite (`no_pendiente`).
    const zzc = docDe(estado, 3);
    zzc.situacion = 'in_house';
    zzc.exclusion = { tipo: 'in_house', motivo: 'Lo recoge el cliente', creadaEn: `${HOY}T15:00:00.000Z`, creadaPorNombre: OPERADOR };

    await page.getByTestId('barra-lote').getByRole('button', { name: 'Llega por correo a FLIT (2)' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Llega por correo a FLIT' });
    await dialogo.getByLabel('Motivo (obligatorio)').fill('Llegan por correo certificado');
    await dialogo.getByRole('button', { name: 'Marcar como correo a FLIT (2)' }).click();
    await expect(page.getByText(
      '1 documento pasó a «Llegan por correo a FLIT». No se aplicó a 1: licencia de tránsito de ZZC 303 ya no está pendiente.')).toBeVisible();
    expect(peticiones.acciones).toEqual([
      { accion: 'por_correo', motivo: 'Llegan por correo certificado', documentos: expect.arrayContaining([llave(3), llave(4)]) },
    ]);
  });
});

test.describe('FLITO — Logística · Hoy: el envío y las recogidas enviadas (Épica #15021)', () => {
  test('un mensajero distinto para una OT del mismo proveedor: viaja una asignación por OT', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZA 101' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZB 202' }).check();
    await page.getByTestId('barra-lote').getByRole('button', { name: 'Mandar a recoger (2)' }).click();

    const modal = page.getByRole('dialog', { name: 'Mandar a recoger' });
    await expect(modal.getByLabel('Mensajero para toda la recogida')).toHaveValue('51');
    await modal.getByTestId('excepciones-ot').click();
    await modal.getByLabel('Mensajero de la OT Secretaría de Movilidad de Bogotá · Transportes Demo Norte').selectOption('52');
    await modal.getByRole('button', { name: 'Mandar a recoger (2)' }).click();

    await expect(modal).toBeHidden();
    await expect(page.getByText('Recogida 2 enviada: 2 documentos con 2 mensajeros.')).toBeVisible();
    expect(peticiones.envios).toHaveLength(1);
    const { cuerpo } = peticiones.envios[0];
    expect(cuerpo.documentos).toEqual(expect.arrayContaining([llave(1), llave(2)]));
    expect(cuerpo.documentos).toHaveLength(2);
    expect(cuerpo.asignaciones).toEqual(expect.arrayContaining([
      { organismoCodigo: '17001', proveedorLogisticaId: NORTE.id, mensajeroId: 51 },
      { organismoCodigo: '11001', proveedorLogisticaId: NORTE.id, mensajeroId: 52 },
    ]));
    expect(cuerpo.asignaciones).toHaveLength(2);
  });

  test('el 422 «mensajero de otro proveedor» deja el modal abierto con el aviso y solo ofrece mensajeros del proveedor nuevo', async ({ page }) => {
    const { estado, peticiones } = await abrirHoy(page);
    // Mientras se elegía, la compañía de lo marcado pasó a trabajar con Mensajería Demo Sur: el servidor responde 422.
    await page.route(/\/api\/flito\/logistica\/recogida\/envios$/, (route) => {
      peticiones.envios.push({ cuerpo: route.request().postDataJSON() as EnvioCuerpo, idempotencia: route.request().headers()['idempotency-key'] });
      for (const d of estado.documentos) {
        if (d.companiaId === CIA_NORTE.companiaId && d.situacion === 'por_enviar') { d.proveedorLogisticaId = SUR.id; d.proveedorNombre = SUR.nombre; }
      }
      return json(route, { error: 'El mensajero no es del proveedor de la compañía', codigo: 'MENSAJERO_DE_OTRO_PROVEEDOR' }, 422);
    });
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZA 101' }).check();
    await page.getByTestId('barra-lote').getByRole('button', { name: 'Mandar a recoger (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Mandar a recoger' });
    const principal = modal.getByLabel('Mensajero para toda la recogida');
    await expect(principal).toHaveValue('51');
    await modal.getByRole('button', { name: 'Mandar a recoger (1)' }).click();

    await expect(modal.getByText(
      'El proveedor de logística de alguna compañía cambió mientras elegía. Revise el mensajero de cada OT y vuelva a mandar.')).toBeVisible();
    await expect(modal).toBeVisible();
    // Releído: lo marcado es de Mensajería Demo Sur. La lista sale de `GET /proveedores/:id/mensajeros` (solo los de
    // ese proveedor, nunca los propios de FLIT): exactamente Laura Demo, y hay que volver a elegir.
    await expect(principal).toHaveValue('');
    await expect(principal.locator('option')).toHaveText(['Elija un mensajero', 'Laura Demo · Mensajería Demo Sur']);
    await expect(modal.getByRole('button', { name: 'Mandar a recoger (1)' })).toBeDisabled();
    await expect(page.getByText(/Recogida 2 enviada/)).toHaveCount(0);
    expect(peticiones.envios).toHaveLength(1);
  });

  test('sin mensajeros del proveedor, el modal dice quiénes salen en la lista y a quién pedirle que los revise (Épica #15055, B5)', async ({ page }) => {
    const estado = estadoBase();
    estado.mensajeros[NORTE.id] = { proveedor: NORTE, mensajeros: [], ultimo: null };
    await abrirHoy(page, estado);
    await page.getByRole('checkbox', { name: 'Seleccionar licencia de tránsito de ZZA 101' }).check();
    await page.getByTestId('barra-lote').getByRole('button', { name: 'Mandar a recoger (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Mandar a recoger' });
    await expect(modal.getByText('Ningún mensajero disponible para estos documentos.')).toBeVisible();
    await expect(modal.getByText(/Tener entregas pendientes no los quita de la lista\. Pida a un administrador que revise esos usuarios\./)).toBeVisible();
    await expect(modal.getByText('No hay mensajeros activos.')).toHaveCount(0);
    await expect(modal.getByRole('button', { name: 'Mandar a recoger (1)' })).toBeDisabled();
  });

  test('cambia el mensajero de una recogida enviada sin iniciar: un PUT con la versión de la OT', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    const enviadas = page.getByTestId('recogidas-enviadas');
    await enviadas.getByRole('button', { name: 'Cambiar el mensajero de la recogida 1' }).click();
    const modal = page.getByRole('dialog', { name: 'Cambiar mensajero' });
    const principal = modal.getByLabel('Mensajero para toda la recogida');
    await expect(principal).toHaveValue('52');
    await principal.selectOption('51');
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();

    await expect(modal).toBeHidden();
    await expect(page.getByText(/Recogida 1.*cambios guardados\./)).toBeVisible();
    expect(peticiones.cambiosMensajero).toEqual([{ metodo: 'PUT', otId: OT_1.id, cuerpo: { mensajeroId: 51, version: 1 } }]);
    const mensajeros = enviadas.getByRole('list', { name: 'Mensajeros de la recogida 1' });
    await expect(mensajeros).toContainText('Mensajero Demo');
    await expect(mensajeros).not.toContainText('Andrés Demo');
  });

  test('con la OT ya iniciada no hay «Cambiar mensajero», «Devolver» ni «Liberar»; cada documento dice en qué va', async ({ page }) => {
    const estado = estadoBase();
    // Bloque 2 [P11]: ZZE505 ya se recogió (sale del pool de «Hoy») y el mensajero agregó ZZG707 en la parada.
    estado.ots = [{ ...OT_1, estado: 'iniciada', iniciadaEn: `${HOY}T14:40:00.000Z`, cifras: { esperados: 1, recogidos: 2, noEstaba: 0, devueltos: 0 } }];
    estado.documentos = estado.documentos.filter((d) => d.tramiteId !== 'tr-e2e-5');
    for (const d of estado.documentos) {
      if (d.ot) d.ot = { ...d.ot, estado: 'iniciada' };
    }
    estado.itemsOt = { [OT_1.id]: [item(5, 'ZZE505', 'recogido', 'envio'), item(6, 'ZZF606', 'esperado', 'envio'), item(7, 'ZZG707', 'recogido', 'extra')] };
    const { peticiones } = await abrirHoy(page, estado);
    const enviadas = page.getByTestId('recogidas-enviadas');
    await expect(enviadas.getByTestId(`avance-ot-${OT_1.id}`)).toContainText('En curso · 2 de 3');
    const ver = enviadas.getByRole('button', { name: 'Ver los documentos de la recogida 1' });
    await expect(ver).toBeVisible();
    await expect(enviadas.getByRole('button', { name: 'Cambiar el mensajero de la recogida 1' })).toHaveCount(0);

    await ver.click();
    const panel = page.getByRole('dialog', { name: /^Recogida 1/ });
    await expect(panel.getByText('El mensajero empezó a las 9:40 a. m.: ya no se puede devolver ni liberar.')).toBeVisible();
    const lista = panel.getByLabel(/^Documentos de la OT/);
    await expect(lista).toBeVisible();
    await expect(lista.getByRole('listitem').filter({ hasText: 'ZZE 505' })).toContainText('Recogido');
    await expect(lista.getByRole('listitem').filter({ hasText: 'ZZF 606' })).toContainText('Por marcar');
    await expect(lista.getByRole('listitem').filter({ hasText: 'ZZG 707' })).toContainText('Agregado por el mensajero');
    await expect(panel.getByRole('button', { name: /^Devolver a pendientes/ })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /^Liberar la OT/ })).toHaveCount(0);
    expect(peticiones.lecturasItems).toContain(OT_1.id);
  });

  test('«Liberar OT» exige motivo, lo manda recortado y la recogida que se queda vacía pasa a «Anulada»', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    const enviadas = page.getByTestId('recogidas-enviadas');
    await enviadas.getByRole('button', { name: 'Ver los documentos de la recogida 1' }).click();
    const panel = page.getByRole('dialog', { name: 'Recogida 1 · 9:10 a. m.' });
    await panel.getByRole('button', { name: /^Liberar la OT Secretaría de Movilidad de Bogotá/ }).click();

    const dialogo = page.getByRole('dialog', { name: 'Liberar OT' });
    const liberar = dialogo.getByRole('button', { name: 'Liberar OT' });
    const motivo = dialogo.getByLabel('Motivo (obligatorio)');
    await expect(liberar).toBeDisabled();
    await motivo.fill('   ');
    await expect(liberar).toBeDisabled();
    await motivo.fill('  Nadie pudo ir al organismo ');
    await liberar.click();

    await expect(page.getByText(/liberada: 2 documentos volvieron a pendientes\. La recogida 1.* quedó sin documentos y se anuló\./)).toBeVisible();
    expect(peticiones.liberaciones).toEqual([{ otId: OT_1.id, cuerpo: { motivo: 'Nadie pudo ir al organismo' } }]);
    await expect(enviadas.getByText('Anulada', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Pendientes' }).getByRole('row', { name: /ZZE 505/ })).toBeVisible();
  });
});

// Parámetros y festivos («Configuración»): lo que cambia el conteo de días hábiles se ve en «Hoy» al volver, que lee de nuevo.
test.describe('FLITO — Logística · Hoy: parámetros y festivos (Épica #15021)', () => {
  test('el umbral de alerta se parametriza entre 1 y 30 días hábiles y se guarda con un PUT', async ({ page }) => {
    const { peticiones } = await abrirHoy(page);
    await abrirConfiguracion(page, 'parametros');
    const campo = page.getByLabel('Días hábiles para la alerta de lo pendiente');
    const guardar = page.getByRole('button', { name: 'Guardar parámetros' });
    await expect(campo).toHaveValue('3');
    await expect(guardar).toBeDisabled();
    for (const fuera of ['0', '31']) {
      await campo.fill(fuera);
      await expect(guardar).toBeDisabled();
    }
    for (const dentro of ['1', '30', '4']) {
      await campo.fill(dentro);
      await expect(guardar).toBeEnabled();
    }
    await guardar.click();
    await expect(page.getByText('Parámetros de la recogida guardados.')).toBeVisible();
    // B1b (ADR-0063): «Tipos de trámite que también llevan placa» salió de Parámetros y el PUT ya no lo envía.
    expect(peticiones.parametros).toEqual([{ diasAlertaSinRecoger: 4, diasAlertaEnFlit: 5 }]);
    await expect(page.getByText('Tipos de trámite que también llevan placa')).toHaveCount(0);
    // El resumen «Alerta desde N días…» se fue con el acordeón de «Hoy» (spec §6.3): lo guardado queda en el campo.
    await expect(campo).toHaveValue('4');
    await expect(guardar).toBeDisabled();
  });

  test('agregar y eliminar un festivo: al volver, «Hoy» lee de nuevo y «Día N · alerta» y «Con alerta» se corrigen', async ({ page }) => {
    const { estado, peticiones } = await abrirHoy(page);
    const pendientes = page.getByRole('region', { name: 'Pendientes' });
    const zzb = pendientes.getByRole('row', { name: /ZZB 202/ });
    // El contador va en días hábiles y la alerta llega con el umbral (3): ZZB 202 lleva «Día 3 · alerta».
    await expect(zzb).toContainText('Día 3 · alerta');
    await expect(pendientes.getByRole('row', { name: /ZZC 303/ })).toContainText('Día 2');
    await expect(cifraAlerta(page)).toHaveText('1');

    // El servidor recalcula los días hábiles: el festivo cae dentro de la espera de ZZB 202 (de 3 a 2 días, sin alerta).
    const zzbServidor = docDe(estado, 2);
    await page.route(/\/api\/flito\/logistica\/recogida\/festivos(\/[^/?]+)?$/, (route) => {
      const metodo = route.request().method();
      if (metodo === 'POST') { zzbServidor.dias = 2; zzbServidor.alerta = false; }
      if (metodo === 'DELETE') { zzbServidor.dias = 3; zzbServidor.alerta = true; }
      return route.fallback();
    });
    await abrirConfiguracion(page, 'parametros');
    const festivos = page.getByRole('region', { name: 'Festivos' });
    await expect(festivos.getByText('No hay festivos marcados en 2026.')).toBeVisible();

    await festivos.getByLabel('Fecha', { exact: true }).fill('2026-12-11');
    await festivos.getByLabel('Nombre', { exact: true }).fill('Día cívico demo');
    await festivos.getByRole('button', { name: 'Agregar festivo' }).click();
    await expect(page.getByText('Festivo del viernes 11 de diciembre agregado: ese día no cuenta como hábil.')).toBeVisible();
    expect(peticiones.altasFestivo).toEqual([{ fecha: '2026-12-11', nombre: 'Día cívico demo' }]);
    const lista = festivos.getByRole('list', { name: 'Festivos de 2026' });
    await expect(lista).toContainText('viernes 11 de diciembre');
    await expect(lista).toContainText('Día cívico demo · lo marcó ANA DEMO PRUEBA');
    // Al volver, «Hoy» lee de nuevo y la fila y la cifra se corrigen sin recargar la página.
    let lecturas = peticiones.lecturasHoy;
    await page.getByRole('link', { name: 'Volver a Hoy' }).click();
    await expect.poll(() => peticiones.lecturasHoy).toBeGreaterThan(lecturas);
    await expect(zzb).toContainText('Día 2');
    await expect(zzb).not.toContainText('alerta');
    await expect(cifraAlerta(page)).toHaveText('0');

    await abrirConfiguracion(page, 'parametros');
    await lista.getByRole('button', { name: 'Eliminar el festivo del viernes 11 de diciembre' }).click();
    await expect(page.getByText('Festivo del viernes 11 de diciembre eliminado: ese día vuelve a contar como hábil.')).toBeVisible();
    expect(peticiones.bajasFestivo).toEqual(['2026-12-11']);
    await expect(festivos.getByText('No hay festivos marcados en 2026.')).toBeVisible();
    lecturas = peticiones.lecturasHoy;
    await page.getByRole('link', { name: 'Volver a Hoy' }).click();
    await expect.poll(() => peticiones.lecturasHoy).toBeGreaterThan(lecturas);
    await expect(zzb).toContainText('Día 3 · alerta');
    await expect(cifraAlerta(page)).toHaveText('1');
  });

  test('un festivo repetido (409) avisa; si ya se había eliminado (404), se relee la lista y, al volver, «Hoy»', async ({ page }) => {
    const inicial = estadoBase();
    inicial.festivos = [
      { fecha: '2026-12-08', nombre: 'Día de la Inmaculada Concepción', creadoEn: '2026-12-01T15:00:00.000Z', creadoPorNombre: OPERADOR },
    ];
    const { estado, peticiones } = await abrirHoy(page, inicial);
    await abrirConfiguracion(page, 'parametros');
    const festivos = page.getByRole('region', { name: 'Festivos' });
    const lista = festivos.getByRole('list', { name: 'Festivos de 2026' });
    await expect(lista).toContainText('martes 8 de diciembre');

    await festivos.getByLabel('Fecha', { exact: true }).fill('2026-12-08');
    await festivos.getByLabel('Nombre', { exact: true }).fill('Día de la Inmaculada Concepción');
    await festivos.getByRole('button', { name: 'Agregar festivo' }).click();
    await expect(festivos.getByText('Ese día ya está marcado como festivo.')).toBeVisible();

    // Otra persona lo eliminó mientras tanto: el DELETE responde 404.
    estado.festivos = [];
    await lista.getByRole('button', { name: 'Eliminar el festivo del martes 8 de diciembre' }).click();
    await expect(page.getByText('El festivo del martes 8 de diciembre ya se había eliminado.')).toBeVisible();
    // La lista se relee y, al volver, «Hoy» lee de nuevo con el calendario al día.
    await expect(festivos.getByText('No hay festivos marcados en 2026.')).toBeVisible();
    const lecturas = peticiones.lecturasHoy;
    await page.getByRole('link', { name: 'Volver a Hoy' }).click();
    await expect.poll(() => peticiones.lecturasHoy).toBeGreaterThan(lecturas);
    expect(peticiones.altasFestivo).toEqual([{ fecha: '2026-12-08', nombre: 'Día de la Inmaculada Concepción' }]);
    expect(peticiones.bajasFestivo).toEqual(['2026-12-08']);
  });
});

// ── Bloque 2 (Épica #15021): «Novedades de la ruta» y el avance de cada OT (spec UX §5.1–§5.3) ──────────────────────

const DONDE = { organismo: { codigo: BOGOTA.organismoCodigo, nombre: BOGOTA.organismoNombre }, recogida: { id: 'rec-e2e-1', numero: 1, enviadaEn: ENVIADA_1 }, mensajero: { id: 52, nombre: 'Andrés Demo' } };
const TRAMITE = { tipoDocumento: 'licencia_transito' as const, nombreDocumento: 'Licencia de tránsito', compania: { id: 903, nombre: CIA_CENTRO.companiaNombre } };
/** Las cuatro clases de novedad. La más vieja es de un día anterior (P10). */
const NOVEDADES: NovedadRecogidaDto[] = [
  { ...DONDE, ...TRAMITE, id: 'nov-e2e-1', tipo: 'duplicado', creadaEn: '2026-12-11T15:41:00.000Z', placa: 'ZZC290',
    tramite: { id: 'tr-n-1', numero: '48186', tipo: 'Traspaso' },
    contexto: { tipo: 'recogida_anterior', fecha: '2026-12-11', recogidaNumero: 2, mensajeroNombre: 'Mensajero Demo' } },
  { ...DONDE, ...TRAMITE, id: 'nov-e2e-2', tipo: 'recogido_excluido', creadaEn: `${HOY}T15:05:00.000Z`, placa: 'ZZC340',
    tramite: { id: 'tr-n-2', numero: '48190', tipo: 'Matrícula inicial' },
    contexto: { tipo: 'exclusion_revertida', exclusion: 'in_house', creadaPorNombre: OPERADOR, creadaEn: '2026-12-11T16:00:00.000Z' } },
  { ...DONDE, id: 'nov-e2e-3', tipo: 'extra_sin_tramite', creadaEn: `${HOY}T15:10:00.000Z`, placa: 'ZZK901', tipoDocumento: null, nombreDocumento: null,
    tramite: null, compania: null, contexto: null },
  { ...DONDE, ...TRAMITE, id: 'nov-e2e-4', tipo: 'extra_reubicado', creadaEn: `${HOY}T15:20:00.000Z`, placa: 'ZZC305',
    tramite: { id: 'tr-n-4', numero: '48195', tipo: 'Traspaso' },
    contexto: { tipo: 'ot_origen', recogidaNumero: 2, mensajeroNombre: 'Mensajero Demo' } },
];

/** «Hoy» con las novedades abiertas (desordenadas: la pantalla pone la más vieja primero). */
/** Con «LT pendientes» (`logistica.documento.resolver_tramite`): la novedad «Sin trámite» lleva allá. */
async function abrirConNovedades(page: Page, novedades: NovedadRecogidaDto[] = [NOVEDADES[2], NOVEDADES[0], NOVEDADES[3], NOVEDADES[1]]) {
  const estado = estadoBase();
  estado.novedades = structuredClone(novedades);
  return abrirHoy(page, estado, ['logistica.documento.resolver_tramite']);
}

const seccionNovedades = (page: Page) => page.getByTestId('novedades-ruta');

test.describe('FLITO — Logística · Hoy: novedades de la ruta (Épica #15021, bloque 2)', () => {
  test('van terceras, la más vieja primero, cada una dice qué pasó; «Entendido» la resuelve y el foco sigue', async ({ page }) => {
    const { peticiones } = await abrirConNovedades(page);
    const seccion = seccionNovedades(page);
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta · 4' })).toBeVisible();
    await expect(seccion.getByText('Lo que el mensajero encontró distinto a su lista. Cada una dice qué pasó y, si le toca algo, qué.')).toBeVisible();
    // Tercera: después de la cabecera y antes de las recogidas enviadas.
    const yNovedades = (await seccion.boundingBox())!.y;
    expect(yNovedades).toBeGreaterThan((await page.getByRole('heading', { name: 'Recogidas del lunes 14 de diciembre' }).boundingBox())!.y);
    expect(yNovedades).toBeLessThan((await page.getByTestId('recogidas-enviadas').boundingBox())!.y);

    const filas = seccion.getByRole('row');
    await expect(filas).toHaveCount(5); // encabezado + 4
    await expect(filas.nth(1)).toContainText('Duplicado');
    await expect(filas.nth(1)).toContainText('Ya se había recogido el 11 dic. (recogida 2, Mensajero Demo). No entró a la OT: revise si es un papel repetido.');
    await expect(filas.nth(1)).toContainText('Andrés Demo · 11 dic., 10:41 a. m.'); // de otro día: con la fecha
    await expect(filas.nth(1)).toContainText('Licencia de tránsito · Traspaso 48186');
    await expect(filas.nth(2)).toContainText('Estaba excluido');
    await expect(filas.nth(2)).toContainText(`Estaba en «Lo gestiona el cliente» (${OPERADOR}, 11 dic.). Como el mensajero la recogió, salió de ahí y va en su OT.`);
    await expect(filas.nth(2)).toContainText('Andrés Demo · 10:05 a. m.'); // de hoy: solo la hora
    await expect(filas.nth(3)).toContainText('Sin trámite aprobado');
    await expect(filas.nth(3)).toContainText('No tiene un trámite aprobado. Quedó en «Licencias pendientes de trámite» para asignarle uno.');
    await expect(filas.nth(4)).toContainText('Cambió de OT');
    await expect(filas.nth(4)).toContainText('Estaba en la OT de Mensajero Demo (recogida 2). Andrés Demo la recogió primero y pasó a su OT.');

    await seccion.getByRole('button', { name: 'Entendido: Estaba excluido de ZZC 340' }).click();
    await expect(page.getByText('Novedad resuelta.')).toBeVisible();
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta · 3' })).toBeVisible();
    expect(peticiones.resoluciones).toEqual([{ id: 'nov-e2e-2', cuerpo: { resolucion: 'sin_accion' } }]);
    await expect(seccion.getByRole('button', { name: 'Ir a licencias pendientes: Sin trámite de ZZK 901' })).toBeFocused();

    // La última: el foco pasa al título de la sección que sigue y la sección se va.
    await seccion.getByRole('button', { name: 'Entendido: Cambió de OT de ZZC 305' }).click();
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta · 2' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Recogidas enviadas hoy/ })).toBeFocused();

    // «Ir a licencias pendientes» lleva a la sub-vista de «Hoy» (B5U, spec §7.1).
    await seccion.getByRole('button', { name: 'Ir a licencias pendientes: Sin trámite de ZZK 901' }).click();
    await expect(page).toHaveURL(/\/flito\/logistica\/hoy\/licencias-pendientes$/);
  });

  test('«Resolver…» de un duplicado pide qué pasó con el papel, manda la nota recortada y quita la fila', async ({ page }) => {
    const { peticiones } = await abrirConNovedades(page, [NOVEDADES[0], NOVEDADES[1]]);
    const seccion = seccionNovedades(page);
    const resolver = seccion.getByRole('button', { name: 'Resolver: Duplicado de ZZC 290' });
    await resolver.click();
    let dialogo = page.getByRole('dialog', { name: 'Resolver la novedad' });
    await expect(dialogo.getByText('Duplicado · ZZC 290')).toBeVisible();
    await expect(dialogo.getByText('Andrés Demo registró en Secretaría de Movilidad de Bogotá el documento «licencia de tránsito» que ya se había recogido el 11 dic. ¿Qué pasó con ese papel?')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeHidden();
    await expect(resolver).toBeFocused();

    await resolver.click();
    dialogo = page.getByRole('dialog', { name: 'Resolver la novedad' });
    await dialogo.getByRole('button', { name: 'Marcar como resuelta' }).click();
    await expect(dialogo.getByRole('alert').filter({ hasText: 'Elija qué pasó con el papel.' })).toBeVisible();
    await expect(dialogo.getByRole('radio', { name: 'Era la misma licencia, registrada dos veces: no hay nada que hacer' })).toBeFocused();
    expect(peticiones.resoluciones).toHaveLength(0);

    await dialogo.getByRole('radio', { name: 'Era un papel repetido: se descartó' }).check();
    await dialogo.getByLabel('Nota (opcional)').fill('  Se rompió al llegar  ');
    await dialogo.getByRole('button', { name: 'Marcar como resuelta' }).click();
    await expect(dialogo).toBeHidden();
    await expect(page.getByText('Novedad resuelta.')).toBeVisible();
    expect(peticiones.resoluciones).toEqual([{ id: 'nov-e2e-1', cuerpo: { resolucion: 'descartado', nota: 'Se rompió al llegar' } }]);
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta · 1' })).toBeVisible();
    await expect(seccion.getByRole('button', { name: 'Entendido: Estaba excluido de ZZC 340' })).toBeFocused();
  });

  test('si otra persona ya la resolvió (409) se cierra con su aviso; otro error se queda en el diálogo', async ({ page }) => {
    const { estado } = await abrirConNovedades(page, [NOVEDADES[0], NOVEDADES[1]]);
    const seccion = seccionNovedades(page);

    let fallar = true;
    await page.route(/\/api\/flito\/logistica\/recogida\/novedades\/[^/]+\/resolver$/, (route) =>
      (fallar ? json(route, { error: 'detalle interno de prueba' }, 500) : route.fallback()));
    await seccion.getByRole('button', { name: 'Resolver: Duplicado de ZZC 290' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Resolver la novedad' });
    await dialogo.getByRole('radio', { name: 'El papel se devolvió al organismo o a la compañía' }).check();
    await dialogo.getByRole('button', { name: 'Marcar como resuelta' }).click();
    await expect(dialogo.getByText('No se pudo guardar. Inténtelo de nuevo.')).toBeVisible();
    await expect(page.getByText('detalle interno de prueba')).toHaveCount(0);

    // Mientras tanto, otra persona la resuelve: el servidor simulado ya no la tiene abierta.
    fallar = false;
    estado.novedades = (estado.novedades ?? []).filter((n) => n.id !== 'nov-e2e-1');
    await dialogo.getByRole('button', { name: 'Marcar como resuelta' }).click();
    await expect(dialogo).toBeHidden();
    await expect(page.getByText('Otra persona ya resolvió esta novedad.')).toBeVisible();
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta · 1' })).toBeVisible();
  });

  test('en solo consulta no hay columna de acción; sin abiertas la sección no se pinta', async ({ page }) => {
    const estado = estadoBase();
    estado.novedades = structuredClone(NOVEDADES);
    await consolaSinDatos(page);
    const { estado: vivo } = await servidorRecogida(page, estado);
    await loginAs(page, OPERACIONES_USER, { funciones: [...funcionesDe(OPERACIONES_USER), 'logistica.recogida.ver'] });
    await page.goto('/flito/logistica');
    const seccion = seccionNovedades(page);
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta · 4' })).toBeVisible();
    await expect(seccion.getByRole('button')).toHaveCount(0);
    await expect(seccion.getByRole('columnheader')).toHaveCount(4);

    vivo.novedades = [];
    const leida = page.waitForResponse(/\/recogida\/novedades$/);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Recogidas del lunes 14 de diciembre' })).toBeVisible();
    await leida;
    await expect(seccionNovedades(page)).toHaveCount(0);
  });

  test('si no cargan se ve el error con «Reintentar» y luego la tabla', async ({ page }) => {
    const estado = estadoBase();
    estado.novedades = [structuredClone(NOVEDADES[1])];
    await consolaSinDatos(page);
    await servidorRecogida(page, estado);
    // Registrada después del servidor simulado: responde primero (Playwright prueba las rutas al revés). Cae hasta que
    // se ve el error (en desarrollo React puede leer dos veces al montar).
    let caida = true;
    await page.route(/\/api\/flito\/logistica\/recogida\/novedades$/, (route) =>
      (caida ? json(route, { error: 'detalle interno de prueba' }, 500) : route.fallback()));
    await loginAs(page, OPERACIONES_USER, { funciones: [...funcionesDe(OPERACIONES_USER), ...FUNCIONES_RECOGIDA] });
    await page.goto('/flito/logistica');
    const seccion = seccionNovedades(page);
    await expect(seccion.getByText('No pudimos cargar las novedades.')).toBeVisible();
    await expect(page.getByText('detalle interno de prueba')).toHaveCount(0);
    caida = false;
    await seccion.getByRole('button', { name: 'Reintentar' }).click();
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta · 1' })).toBeVisible();
    await expect(seccion.getByRole('button', { name: 'Entendido: Estaba excluido de ZZC 340' })).toBeVisible();
  });

  test('mientras las novedades no responden, su sección dice «Cargando…» y luego pinta la tabla', async ({ page }) => {
    const estado = estadoBase();
    estado.novedades = [structuredClone(NOVEDADES[1])];
    await consolaSinDatos(page);
    await servidorRecogida(page, estado);
    let soltar = (): void => undefined;
    const respondida = new Promise<void>((resolve) => { soltar = () => resolve(); });
    // Registrada después del servidor simulado: la retiene hasta `soltar()` y luego responde él.
    await page.route(/\/api\/flito\/logistica\/recogida\/novedades$/, async (route) => { await respondida; await route.fallback(); });
    await loginAs(page, OPERACIONES_USER, { funciones: [...funcionesDe(OPERACIONES_USER), ...FUNCIONES_RECOGIDA] });
    await page.goto('/flito/logistica');
    await expect(page.getByRole('heading', { name: 'Recogidas del lunes 14 de diciembre' })).toBeVisible();

    const seccion = seccionNovedades(page);
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta', exact: true })).toBeVisible(); // sin cifra mientras carga
    const cargando = seccion.getByRole('status').filter({ hasText: 'Cargando…' });
    await expect(cargando).toBeVisible();
    soltar();
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta · 1' })).toBeVisible();
    await expect(cargando).toHaveCount(0);
    await expect(seccion.getByRole('button', { name: 'Entendido: Estaba excluido de ZZC 340' })).toBeVisible();
  });

  test('mientras se guarda la resolución, «Guardando…» queda deshabilitado y el diálogo no se cierra', async ({ page }) => {
    const { peticiones } = await abrirConNovedades(page, [NOVEDADES[0], NOVEDADES[1]]);
    const seccion = seccionNovedades(page);
    let soltar = (): void => undefined;
    const respondida = new Promise<void>((resolve) => { soltar = () => resolve(); });
    await page.route(/\/api\/flito\/logistica\/recogida\/novedades\/[^/]+\/resolver$/, async (route) => { await respondida; await route.fallback(); });

    await seccion.getByRole('button', { name: 'Resolver: Duplicado de ZZC 290' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Resolver la novedad' });
    await dialogo.getByRole('radio', { name: 'Era un papel repetido: se descartó' }).check();
    await dialogo.getByRole('button', { name: 'Marcar como resuelta' }).click();
    const guardando = dialogo.getByRole('button', { name: 'Guardando…' });
    await expect(guardando).toBeDisabled();
    await expect(guardando).toHaveAttribute('aria-busy', 'true');
    await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    await expect(dialogo.getByRole('radio', { name: 'Era un papel repetido: se descartó' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeVisible();

    soltar();
    await expect(dialogo).toBeHidden();
    await expect(page.getByText('Novedad resuelta.')).toBeVisible();
    expect(peticiones.resoluciones).toMatchObject([{ id: 'nov-e2e-1', cuerpo: { resolucion: 'descartado' } }]);
    await expect(seccion.getByRole('heading', { name: 'Novedades de la ruta · 1' })).toBeVisible();
  });
});

test.describe('FLITO — Logística · Hoy: en qué va cada OT (Épica #15021, bloque 2, P11)', () => {
  test('cada OT de la recogida dice si está por empezar, en curso o cerrada', async ({ page }) => {
    const estado = estadoBase();
    const ot = (id: string, org: Org, estadoOt: OtRecogidaDto['estado'], cifras: OtRecogidaDto['cifras'], extra: Partial<OtRecogidaDto> = {}): OtRecogidaDto => ({
      ...OT_1, ...org, id, estado: estadoOt, cifras, ...extra,
    });
    estado.ots = [
      OT_1,
      ot('ot-e2e-2', MANIZALES, 'iniciada', { esperados: 1, recogidos: 3, noEstaba: 1, devueltos: 0 }, { iniciadaEn: `${HOY}T15:05:00.000Z` }),
      ot('ot-e2e-3', { organismoCodigo: '05001', organismoNombre: 'Secretaría de Movilidad de Medellín' }, 'cerrada',
        { esperados: 0, recogidos: 5, noEstaba: 2, devueltos: 0 }, { iniciadaEn: `${HOY}T14:30:00.000Z`, cerradaEn: `${HOY}T15:30:00.000Z` }),
      ot('ot-e2e-4', { organismoCodigo: '76001', organismoNombre: 'Secretaría de Movilidad de Cali' }, 'cerrada',
        { esperados: 0, recogidos: 1, noEstaba: 0, devueltos: 0 }, { iniciadaEn: `${HOY}T14:30:00.000Z`, cerradaEn: `${HOY}T15:40:00.000Z` }),
    ];
    estado.recogidas[0] = { ...estado.recogidas[0], documentos: 15, ots: 4 };
    await abrirHoy(page, estado);
    const enviadas = page.getByTestId('recogidas-enviadas');
    await expect(enviadas.getByTestId('avance-ot-ot-e2e-1')).toContainText('Secretaría de Movilidad de Bogotá');
    await expect(enviadas.getByTestId('avance-ot-ot-e2e-1')).toContainText('Por empezar · 2');
    await expect(enviadas.getByTestId('avance-ot-ot-e2e-2')).toContainText('En curso · 4 de 5');
    await expect(enviadas.getByTestId('avance-ot-ot-e2e-3')).toContainText('Cerrada · 5 recogidos, 2 no estaban');
    await expect(enviadas.getByTestId('avance-ot-ot-e2e-4')).toContainText('Cerrada · 1 recogido');
    await expect(enviadas.getByTestId('avance-ot-ot-e2e-4')).not.toContainText('no estaba');
    // Queda una OT sin empezar: se puede cambiar su mensajero.
    await expect(enviadas.getByRole('button', { name: 'Cambiar el mensajero de la recogida 1' })).toBeVisible();
  });
});
