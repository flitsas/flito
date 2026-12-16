// Épica #15055, B2 (ADR-0064) — servidor simulado del muro de la cuenta (`/recogida/muro/buscar|agregar|quitar`) con la
// forma del contrato: filtra, aplica la ventana y pagina como el API, y agregar o quitar cambian lo que se lee después.
// Cada petición queda registrada con su cuerpo. Un test puede responder distinto con `s.buscar`, `s.agregar` o `s.quitar`.
import type { Page, Route } from '@playwright/test';
import type {
  AgregarACuentaCuerpo, BuscarMuroCuentaCuerpo, FilaMuroCuentaDto, FiltroMuroCuenta, MotivoNoEntra, MuroCuentaDto, QuitarDeCuentaCuerpo,
} from '@operaciones/shared-types';
import { MURO_CUENTA_DEMO, NOMBRES_DEMO } from './datos-demo';
import { json } from './recogidaHoy';

type Responder<C> = (route: Route, cuerpo: C) => Promise<void> | null;
const AHORA = MURO_CUENTA_DEMO.generadoEn;
const DIA_MS = 24 * 60 * 60 * 1000;

const PASA: Record<FiltroMuroCuenta, (f: FilaMuroCuentaDto) => boolean> = {
  todos: () => true,
  entregados: (f) => f.estadoFlit === 'entregado',
  aprobados: (f) => f.estadoFlit === 'aprobado',
  no_entran: (f) => !f.enCuenta.entra,
  ya_entran: (f) => f.enCuenta.entra,
};
const noAgregable = (m: MotivoNoEntra) => m === 'sin_compania' || m === 'cerrado_por_depuracion';
export const errorMuro = (route: Route, status: number, codigo: string, detalle?: unknown) =>
  // El texto del servidor va marcado: la pantalla nunca lo debe mostrar.
  json(route, { error: `CRUDO ${codigo}`, codigo, ...(detalle ? { detalle } : {}) }, status);

export async function servidorMuro(page: Page, o: { filas?: FilaMuroCuentaDto[]; porPagina?: number; sinProveedor?: boolean; liquidado?: boolean } = {}) {
  const s = {
    filas: structuredClone(o.filas ?? MURO_CUENTA_DEMO.filas),
    buscar: null as Responder<BuscarMuroCuentaCuerpo> | null,
    agregar: null as Responder<AgregarACuentaCuerpo> | null,
    quitar: null as Responder<QuitarDeCuentaCuerpo> | null,
    busquedas: [] as BuscarMuroCuentaCuerpo[],
    altas: [] as AgregarACuentaCuerpo[],
    bajas: [] as QuitarDeCuentaCuerpo[],
  };
  const porPagina = o.porPagina ?? 50;
  const motivoPrevio = new Map<string, MotivoNoEntra>();

  const leer = (c: BuscarMuroCuentaCuerpo): MuroCuentaDto => {
    const desde = Date.parse(AHORA) - (c.ventanaDias ?? 30) * DIA_MS;
    const enVentana = s.filas.filter((f) => Date.parse(f.fechaEstado) >= desde)
      .sort((a, b) => b.fechaEstado.localeCompare(a.fechaEstado));
    const cuantas = (f: FiltroMuroCuenta) => enVentana.filter(PASA[f]).length;
    const filtradas = enVentana.filter(PASA[c.filtro ?? 'todos']);
    const pagina = c.pagina ?? 1;
    return {
      generadoEn: AHORA, ventana: { desde: new Date(desde).toISOString().slice(0, 10), hasta: AHORA.slice(0, 10) },
      cifras: { todos: cuantas('todos'), entregados: cuantas('entregados'), aprobados: cuantas('aprobados'), noEntran: cuantas('no_entran'), yaEntran: cuantas('ya_entran') },
      filas: filtradas.slice((pagina - 1) * porPagina, pagina * porPagina), total: filtradas.length, pagina, porPagina,
    };
  };

  await page.route(/\/api\/flito\/logistica\/recogida\/muro\/buscar$/, (route) => {
    const cuerpo = route.request().postDataJSON() as BuscarMuroCuentaCuerpo;
    s.busquedas.push(cuerpo);
    return s.buscar?.(route, cuerpo) ?? json(route, leer(cuerpo));
  });
  await page.route(/\/api\/flito\/logistica\/recogida\/muro\/agregar$/, (route) => {
    const cuerpo = route.request().postDataJSON() as AgregarACuentaCuerpo;
    s.altas.push(cuerpo);
    const propio = s.agregar?.(route, cuerpo);
    if (propio) return propio;
    const dePlaca = s.filas.filter((f) => f.placa === cuerpo.placa && (!cuerpo.tramiteId || f.tramiteId === cuerpo.tramiteId));
    if (dePlaca.length === 0) return errorMuro(route, 404, 'SIN_TRAMITE');
    const fuera = dePlaca.filter((f) => !f.enCuenta.entra);
    if (fuera.length === 0) return json(route, { resultado: 'ya_entra', fila: dePlaca[0] });
    const agregables = fuera.filter((f) => !f.enCuenta.entra && !noAgregable(f.enCuenta.motivo));
    const primera = fuera[0].enCuenta;
    if (agregables.length === 0) return errorMuro(route, 422, 'NO_AGREGABLE', { motivo: primera.entra ? undefined : primera.motivo });
    if (agregables.length > 1) return errorMuro(route, 409, 'VARIOS_TRAMITES', { candidatos: agregables });
    const [f] = agregables;
    if (!f.enCuenta.entra) motivoPrevio.set(f.tramiteId, f.enCuenta.motivo);
    f.enCuenta = { entra: true, via: 'agregada', agregadaEn: AHORA, agregadaPorNombre: NOMBRES_DEMO[3] };
    return json(route, { resultado: 'agregada', fila: f, ...(o.sinProveedor ? { avisoSinProveedor: true } : {}), ...(o.liquidado ? { avisoLiquidado: true } : {}) }, 201);
  });
  await page.route(/\/api\/flito\/logistica\/recogida\/muro\/quitar$/, (route) => {
    const cuerpo = route.request().postDataJSON() as QuitarDeCuentaCuerpo;
    s.bajas.push(cuerpo);
    const propio = s.quitar?.(route, cuerpo);
    if (propio) return propio;
    const f = s.filas.find((x) => x.tramiteId === cuerpo.tramiteId);
    if (!f || !f.enCuenta.entra || f.enCuenta.via !== 'agregada') return errorMuro(route, 404, 'NO_AGREGADA');
    f.enCuenta = { entra: false, motivo: motivoPrevio.get(f.tramiteId) ?? 'logistica_apagada' };
    return json(route, { fila: f, ...(o.liquidado ? { avisoLiquidado: true } : {}) });
  });
  return s;
}
