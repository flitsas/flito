// Épica #14548, bloque C2 — Fixtures de red del visor de consumo de IA para los specs de contenido y exportación.
// Todo `/api/ia-consumo/**` se responde aquí y cada petición queda registrada (ruta, método y cuerpo).
import type { Page, Route } from '@playwright/test';
import type { IaCapacidades, IaCatalogos, IaRegistroDetalle, IaRegistroLista } from '@operaciones/shared-types';

export const RUTA_VISOR = '/admin/consumo-ia';

const hoyCo = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const sumarDias = (iso: string, n: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
export const HOY = hoyCo();

export const catalogosIa = (capacidades: IaCapacidades, maxFilas = 2000): IaCatalogos => ({
  origenes: ['usuario', 'job'],
  resultados: ['exito', 'error_proveedor'],
  tiposTarea: ['ocr'],
  proveedores: ['anthropic'],
  procesos: [{ proceso: 'ocr_factura_soat', modulo: 'soat' }, { proceso: 'validar_identidad', modulo: 'tramites' }],
  modulos: ['soat', 'tramites'],
  ventana: { desde: sumarDias(HOY, -91), hasta: HOY, meses: 3 },
  exportacion: { maxFilas },
  capacidades,
});

export function filaIa(i: number, extra: Partial<IaRegistroLista> = {}): IaRegistroLista {
  return {
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    correlacionId: 'corr-e2e', intento: 1, pasada: 1,
    fechaInicio: `${HOY}T15:42:15.000Z`, fechaFin: `${HOY}T15:42:17.100Z`, latenciaMs: 2100,
    aplicativo: 'flito', servicio: 'api', ambiente: 'dev', tenantId: null,
    usuarioId: '7', usuarioLogin: 'operador.demo', origen: 'usuario', modulo: 'soat', proceso: 'ocr_factura_soat', tipoTarea: 'ocr',
    placa: null, entidadTipo: null, entidadId: null, archivoMime: null, archivoBytes: null, archivoPaginas: null, archivoSha256: null,
    proveedor: 'anthropic', modeloSolicitado: 'claude-haiku-4-5-20251001', modeloRespondido: 'claude-haiku-4-5-20251001',
    idRespuestaProveedor: null, maxTokens: 1024, promptCodigo: null, promptVersion: null, promptHash: null,
    httpStatus: 200, resultado: 'exito', stopReason: 'end_turn', errorCodigo: null,
    tokensEntrada: 3412, tokensSalida: 288, tokensCacheLectura: 0, tokensCacheEscritura: 0, costoUsdEstimado: '0.0049',
    ...extra,
  };
}

export function detalleIa(extra: Partial<IaRegistroDetalle> = {}): IaRegistroDetalle {
  return {
    ...filaIa(1), errorMensaje: null, metadatos: null, metadatosBytes: null, tieneContenido: true,
    bytesPrompt: 12_700, bytesRespuesta: 3_200, posiblementeRecortado: false, relacionados: [], ...extra,
  };
}

export interface PeticionIa { metodo: string; ruta: string; cuerpo: unknown }
export type RespuestaIa =
  | { status: number; cuerpo: unknown }
  | { status: number; csv: string; nombre?: string };

export interface OpcionesMockIa {
  capacidades?: IaCapacidades;
  maxFilas?: number;
  detalle?: Partial<IaRegistroDetalle>;
  /** n-ésima petición a `…/contenido` (1, 2, …). Por defecto, 200 con un texto de ejemplo. */
  contenido?: (n: number) => RespuestaIa;
  /** n-ésima petición a `…/exportar`. */
  exportar?: (n: number) => RespuestaIa;
}

const TODAS: IaCapacidades = { verContenido: true, exportar: true };

async function responder(route: Route, r: RespuestaIa) {
  if ('csv' in r) {
    return route.fulfill({
      status: r.status, contentType: 'text/csv; charset=utf-8', body: r.csv,
      headers: r.nombre ? { 'content-disposition': `attachment; filename="${r.nombre}"` } : {},
    });
  }
  return route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.cuerpo) });
}

export async function mockVisorIa(page: Page, o: OpcionesMockIa = {}): Promise<PeticionIa[]> {
  const peticiones: PeticionIa[] = [];
  let nContenido = 0;
  let nExportar = 0;
  await page.route(/\/api\/ia-consumo\//, async (route) => {
    const req = route.request();
    const ruta = new URL(req.url()).pathname;
    peticiones.push({ metodo: req.method(), ruta, cuerpo: req.postDataJSON?.() ?? null });
    if (ruta.endsWith('/catalogos')) return responder(route, { status: 200, cuerpo: catalogosIa(o.capacidades ?? TODAS, o.maxFilas) });
    if (ruta.endsWith('/registros/buscar')) {
      return responder(route, { status: 200, cuerpo: { items: [filaIa(1, o.detalle?.proceso ? { proceso: o.detalle.proceso } : {})], siguienteCursor: null } });
    }
    if (ruta.endsWith('/registros/exportar')) {
      nExportar += 1;
      return responder(route, o.exportar ? o.exportar(nExportar) : { status: 200, csv: 'id;proceso\r\n1;x\r\n', nombre: 'consumo-ia_20261130-1042.csv' });
    }
    if (ruta.endsWith('/contenido')) {
      nContenido += 1;
      return responder(route, o.contenido
        ? o.contenido(nContenido)
        : { status: 200, cuerpo: { promptTexto: 'Texto del prompt', respuestaTexto: 'Texto de la respuesta' } });
    }
    if (/\/registros\/[0-9a-f-]+$/.test(ruta)) return responder(route, { status: 200, cuerpo: detalleIa(o.detalle) });
    return responder(route, { status: 404, cuerpo: { error: 'x', codigo: 'no_encontrado' } });
  });
  return peticiones;
}

export const peticionesA = (p: PeticionIa[], sufijo: string) => p.filter((x) => x.ruta.endsWith(sufijo));
