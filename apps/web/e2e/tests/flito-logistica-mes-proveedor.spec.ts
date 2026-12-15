// Épica #15055 B3 PR 2 (ADR-0065) — «Mes del proveedor»: dos POSTs, filtros, cuatro estados, Financiera solo mes.
import type { Page } from '@playwright/test';
import type { BuscarMesProveedorCuerpo, MesProveedorDto } from '@operaciones/shared-types';
import { test, expect } from '../helpers/fixtures';
import { funcionesDe, loginAs, OPERACIONES_USER, type UsuarioFixture } from '../helpers/auth';
import { enlaceEtapa, tiraEtapas } from '../helpers/consolaLogistica';
import { EMPRESAS_DEMO, DATOS_DEMO } from '../helpers/datos-demo';
import { consolaSinDatos, json, servidorRecogida } from '../helpers/recogidaHoy';

const RUTA = '/flito/logistica/cuenta/mes';
const RUTA_BUSCAR = /\/api\/flito\/logistica\/viajes\/mes\/buscar$/;
const MES = 'finanzas.reporte_costos.ver';
const VER_CUENTA = 'logistica.recogida.ver';
const BASE = funcionesDe(OPERACIONES_USER);
const PROV = { id: 'b0b0b0b0-1111-4222-8333-444455556666', nombre: 'Transportes Demo Norte', activo: true };
const PROV_SUR = { id: 'b0b0b0b0-2222-4222-8333-444455556666', nombre: 'Transportes Demo Sur', activo: false };

const FINANCIERA: UsuarioFixture = {
  id: 41, username: 'e2e_financiera', name: 'Financiera Demo', role: 'financiera', tipoEnlace: 'ninguno',
  allowedPages: ['flito_logistica', 'finanzas_reporte_costos'],
};

function dto(parcial: Partial<MesProveedorDto> & Pick<MesProveedorDto, 'gestor'>): MesProveedorDto {
  return {
    generadoEn: '2026-12-15T15:32:00.000Z',
    mes: '2026-12',
    proveedor: parcial.gestor === 'proveedor' ? { id: PROV.id, nombre: PROV.nombre } : null,
    totalCobrado: 0,
    cantidad: 0,
    lineas: [],
    pagina: 1,
    porPagina: 50,
    proveedores: [PROV, PROV_SUR],
    ...parcial,
  };
}

const LINEA_PROV = {
  viajeId: 'v-demo-1', tramiteId: '00000000-0000-4000-8000-000000000501', idFlit: 'FLIT-DEMO-501',
  placa: DATOS_DEMO.placas[0], companiaNombre: EMPRESAS_DEMO[0], motivoNombre: 'Segunda entrega', motivoDetalle: null,
  transportadora: null, valor: 45000, registradoEn: '2026-12-10T15:00:00.000Z',
};

type ResponderMes = (
  route: Parameters<Parameters<Page['route']>[1]>[0],
  cuerpo: BuscarMesProveedorCuerpo,
) => Promise<void> | null;

async function servidorMes(page: Page, o: {
  proveedor?: MesProveedorDto;
  tercero?: MesProveedorDto;
  responder?: ResponderMes;
} = {}) {
  const s = {
    cuerpos: [] as BuscarMesProveedorCuerpo[],
    responder: (o.responder ?? null) as ResponderMes | null,
  };
  await page.route(RUTA_BUSCAR, (route) => {
    const cuerpo = route.request().postDataJSON() as BuscarMesProveedorCuerpo;
    s.cuerpos.push(cuerpo);
    const propio = s.responder?.(route, cuerpo);
    if (propio) return propio;
    if (cuerpo.gestor === 'tercero') {
      return json(route, o.tercero ?? dto({
        gestor: 'tercero',
        totalCobrado: 12000,
        cantidad: 1,
        lineas: [{
          ...LINEA_PROV, viajeId: 'v-demo-t', valor: 12000, transportadora: 'Paquetería Demo',
          motivoNombre: 'Devolución',
        }],
      }));
    }
    return json(route, o.proveedor ?? dto({
      gestor: 'proveedor',
      totalCobrado: 45000, cantidad: 1, lineas: [LINEA_PROV],
    }));
  });
  return s;
}

async function entrar(page: Page, o: { funciones?: readonly string[]; user?: UsuarioFixture; ruta?: string } = {}) {
  await consolaSinDatos(page);
  await servidorRecogida(page, {
    hoy: '2026-12-15', operador: 'ANA DEMO PRUEBA', proximoEnvio: '2026-12-15T15:20:00.000Z',
    documentos: [], recogidas: [], ots: [], mensajeros: {}, festivos: [], organismos: [],
    parametros: { diasAlertaSinRecoger: 3, diasAlertaEnFlit: 5, actualizadoEn: '2026-10-01T15:00:00.000Z', actualizadoPorNombre: 'ANA DEMO PRUEBA' },
  });
  await loginAs(page, o.user ?? OPERACIONES_USER, {
    funciones: [...(o.funciones ?? [...BASE, VER_CUENTA, MES])],
  });
  await page.goto(o.ruta ?? RUTA);
}

test.describe('Épica #15055 · mes del proveedor', () => {
  test('lleno: dos grupos, Cobrado a clientes y pie de cifras', async ({ page }) => {
    const s = await servidorMes(page);
    await entrar(page);
    await expect(page.getByRole('heading', { name: 'Cuenta', level: 2 })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Qué ver en la cuenta' }).getByRole('button', { name: 'Mes del proveedor' }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: /Transportes Demo Norte · diciembre de 2026/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Hechos por terceros · diciembre de 2026/ })).toBeVisible();
    await expect(page.getByText('$ 45.000').first()).toBeVisible();
    await expect(page.getByText('1 viaje registrado').first()).toBeVisible();
    await expect(page.getByRole('table', { name: /Transportes Demo Norte/ }).getByText('Segunda entrega')).toBeVisible();
    await expect(page.getByRole('table', { name: /Hechos por terceros/ }).getByText('Paquetería Demo')).toBeVisible();
    await expect(page.getByText(/Cifras del .+ Cambian si se registra o se quita un viaje/)).toBeVisible();
    expect(s.cuerpos.some((c) => c.gestor === 'tercero')).toBe(true);
    expect(s.cuerpos.some((c) => c.gestor === 'proveedor' && c.proveedorId === PROV.id)).toBe(true);
  });

  test('cargando, error con Reintentar y vacío del proveedor', async ({ page }) => {
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((ok) => { soltar = ok; });
    const s = await servidorMes(page);
    s.responder = (route) => espera.then(() => json(route, { error: 'CRUDO' }, 500));
    await entrar(page);
    await expect(page.getByRole('status', { name: 'Cargando el mes…' })).toBeVisible();
    soltar();
    const error = page.getByRole('alert').filter({ hasText: 'No pudimos cargar el mes. Revise la conexión e intente de nuevo.' });
    await expect(error).toBeVisible();
    await expect(page.getByText('CRUDO')).toHaveCount(0);

    s.responder = (route, cuerpo) => json(route, cuerpo.gestor === 'tercero'
      ? dto({ gestor: 'tercero', totalCobrado: 0, cantidad: 0, lineas: [] })
      : dto({ gestor: 'proveedor', totalCobrado: 0, cantidad: 0, lineas: [] }));
    await error.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText(/Transportes Demo Norte no tiene viajes adicionales registrados en diciembre de 2026/)).toBeVisible();
    await expect(page.getByText(/Ningún tercero hizo viajes adicionales en diciembre de 2026/)).toBeVisible();
  });

  test('Financiera: solo el mes, sin tira ni Configuración; /cuenta redirige a /cuenta/mes', async ({ page }) => {
    await servidorMes(page);
    await entrar(page, {
      user: FINANCIERA,
      funciones: [MES],
      ruta: '/flito/logistica/cuenta',
    });
    await expect(page).toHaveURL(/\/cuenta\/mes$/);
    await expect(tiraEtapas(page)).toHaveCount(0);
    await expect(page.getByTestId('configuracion-logistica')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Mes del proveedor', level: 2 })).toBeVisible();
    await expect(page.getByText('Lo cobrado a clientes por viajes adicionales de logística.')).toBeVisible();
    await expect(enlaceEtapa(page, 'cuenta')).toHaveCount(0);
  });

  test('chip «No se cobra» sin cifra', async ({ page }) => {
    await servidorMes(page, {
      proveedor: dto({
        gestor: 'proveedor',
        totalCobrado: 0,
        cantidad: 1,
        lineas: [{ ...LINEA_PROV, valor: 45000, noSeCobra: 'tramite_anulado' }],
      }),
    });
    await entrar(page);
    const tabla = page.getByRole('table', { name: /Transportes Demo Norte/ });
    await expect(tabla.getByText('No se cobra')).toBeVisible();
    await expect(tabla.getByText('El trámite se anuló')).toBeVisible();
    await expect(tabla.getByText('$ 45.000')).toHaveCount(0);
    await expect(page.getByText('$ 0').first()).toBeVisible();
  });
});
