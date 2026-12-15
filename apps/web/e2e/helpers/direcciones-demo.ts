// Épica #15021 (B4) — libreta de direcciones de entrega en los E2E: fixtures demo y un mock CON ESTADO de
// `/api/flito/logistica/direcciones` (`page.route`), con la forma de `flito-logistica-direcciones.routes.ts`
// (errores `{ error, codigo? }`). Datos ficticios (`datos-demo.ts`): compañía de `EMPRESAS_DEMO`, contactos de
// `NOMBRES_DEMO`, teléfonos `3000000xxx`, municipios inventados. Lo usa la ficha de Clientes (fase 1a); la consola y el
// selector de los modales (fase 2) pueden reutilizarlo.
import type { Page, Route } from '@playwright/test';
import { DATOS_DEMO, EMPRESAS_DEMO, NOMBRES_DEMO } from './datos-demo';

export const CIA_DIRECCIONES = { id: 41, nombre: EMPRESAS_DEMO[0] } as const;
/** La dirección de la ficha de la compañía demo (`clients.address` + `clients.city`). */
export const FICHA_DEMO = { direccion: 'Calle 1 # 2-3', municipio: 'Loma Verde' } as const;

export interface DireccionDemo {
  id: string; companiaId: number; alias: string; direccion: string; municipio: string; indicaciones: string | null;
  contactoNombre: string | null; contactoTelefono: string | null; predeterminada: boolean; activa: boolean; actualizadoEn: string;
}

const uuid = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export function direccionDemo(n: number, alias: string, extra: Partial<DireccionDemo> = {}): DireccionDemo {
  return {
    id: uuid(n), companiaId: CIA_DIRECCIONES.id, alias, direccion: `Calle ${n} # 10-20`, municipio: 'Loma Verde',
    indicaciones: null, contactoNombre: null, contactoTelefono: null, predeterminada: false, activa: true,
    actualizadoEn: '2026-12-13T15:00:00.000Z', ...extra,
  };
}

/** Contactos de la libreta: datos personales demo. Ninguno puede salir en un toast. */
export const CONTACTOS_DEMO = {
  sede: { nombre: NOMBRES_DEMO[2], telefono: DATOS_DEMO.telefonos[0] },
  bodega: { nombre: NOMBRES_DEMO[3], telefono: DATOS_DEMO.telefonos[1] },
  nuevo: { nombre: NOMBRES_DEMO[4], telefono: DATOS_DEMO.telefonos[2] },
} as const;

export const SEDE = direccionDemo(1, 'Sede principal', {
  direccion: 'Calle 10 # 43-20, oficina 501', indicaciones: 'Recepción del piso 5, preguntar por Contabilidad',
  contactoNombre: CONTACTOS_DEMO.sede.nombre, contactoTelefono: CONTACTOS_DEMO.sede.telefono, predeterminada: true,
});
export const BODEGA = direccionDemo(2, 'Bodega Norte', {
  direccion: 'Carrera 7 # 120-15', municipio: 'Valle Alto',
  contactoNombre: CONTACTOS_DEMO.bodega.nombre, contactoTelefono: CONTACTOS_DEMO.bodega.telefono,
});
export const AREA = direccionDemo(3, 'Área de carga', { direccion: 'Avenida 3 # 5-60', contactoNombre: CONTACTOS_DEMO.bodega.nombre });
export const ARCHIVO = direccionDemo(4, 'Archivo central', { direccion: 'Diagonal 8 # 2-14', municipio: 'Valle Alto' });

/** Desordenada a propósito: la UI ordena (predeterminada primero, luego el alias con `localeCompare('es')`). */
export const LIBRETA_DEMO: readonly DireccionDemo[] = [BODEGA, AREA, SEDE, ARCHIVO];

/** El tope: 50 activas. */
export const libretaLlena = (): DireccionDemo[] =>
  Array.from({ length: 50 }, (_, i) => direccionDemo(100 + i, `Punto ${String(i + 1).padStart(2, '0')}`, { predeterminada: i === 0 }));

export type AccionLibreta = 'crear' | 'editar' | 'predeterminada' | 'desactivar';
/** Falla de una escritura. Con 404 la dirección deja de estar en la libreta (otra persona la desactivó). */
export interface FallaLibreta { status: number; codigo?: string; error: string }

export const FALLAS_LIBRETA = {
  aliasRepetido: { status: 409, codigo: 'DIRECCION_ALIAS_REPETIDO', error: 'Ya existe una dirección activa con ese alias' },
  tope: { status: 409, codigo: 'DIRECCIONES_TOPE', error: 'La compañía llegó al máximo de direcciones activas' },
  noEncontrada: { status: 404, codigo: 'DIRECCION_NO_ENCONTRADA', error: 'Dirección no encontrada' },
  /** ADR-0065, R41: apagaron la logística de la compañía con la pantalla abierta. */
  soloLectura: { status: 403, codigo: 'LIBRETA_SOLO_LECTURA', error: 'La libreta es de solo lectura' },
  caida: { status: 500, error: 'Error interno del servidor' },
} as const satisfies Record<string, FallaLibreta>;

export interface OpcionesLibreta {
  direcciones?: readonly DireccionDemo[];
  /** Las cargas responden 500 hasta `repararCarga()`. (Con `React.StrictMode` en dev, el montaje pide dos veces.) */
  cargaRota?: boolean;
  /** Retiene las cargas hasta `soltarCarga()` (estado «cargando»). */
  retenerCarga?: boolean;
  fallas?: Partial<Record<AccionLibreta, FallaLibreta>>;
  /** La compañía del proveedor tiene la logística apagada: la libreta se ve y no se cambia. */
  soloLectura?: boolean;
  /** La dirección de la ficha que trae el GET (`null` = la ficha no tiene dirección). Por defecto, una demo. */
  ficha?: { direccion: string; municipio: string | null } | null;
  /** `GET /companias` (consola): la lista, o el `status` con que falla (403 quita la pestaña). */
  companias?: ReadonlyArray<{ id: number; nombre: string }>;
  companiasFalla?: number;
  /** El GET de la libreta responde 403 (sin alcance). */
  cargaSinAcceso?: boolean;
}

export interface PedidoLibreta { metodo: string; ruta: string; cuerpo: unknown }

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

export async function mockLibreta(page: Page, o: OpcionesLibreta = {}) {
  const lista: DireccionDemo[] = (o.direcciones ?? []).map((d) => ({ ...d }));
  const pedidos: PedidoLibreta[] = [];
  let cargas = 0;
  let creadas = 0;
  let rota = !!o.cargaRota;
  let soltar: () => void = () => {};
  const retenida = o.retenerCarga ? new Promise<void>((r) => { soltar = r; }) : Promise.resolve();
  const soloEsta = (id: string) => { for (const d of lista) d.predeterminada = d.id === id; };

  await page.route(/\/api\/flito\/logistica\/direcciones\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const ruta = url.pathname.replace(/^\/api\/flito\/logistica\/direcciones/, '') + url.search;
    const metodo = req.method();
    const cuerpo = metodo === 'GET' ? null : (req.postDataJSON() as Record<string, unknown> | null);
    pedidos.push({ metodo, ruta, cuerpo });

    const deCompania = `/companias/${CIA_DIRECCIONES.id}`;
    if (metodo === 'GET' && ruta === '/companias') {
      if (o.companiasFalla) return json(route, o.companiasFalla, { error: 'Sin acceso' });
      return json(route, 200, o.companias ?? [CIA_DIRECCIONES]);
    }
    if (metodo === 'GET' && ruta === deCompania) {
      cargas += 1;
      await retenida;
      if (o.cargaSinAcceso) return json(route, 403, { error: 'Sin acceso' });
      if (rota) return json(route, 500, { error: 'Error interno del servidor' });
      const ficha = o.ficha === undefined ? FICHA_DEMO : o.ficha;
      return json(route, 200, { direcciones: lista, ficha, soloLectura: !!o.soloLectura });
    }
    const m = /^\/([0-9a-f-]{36})(\/predeterminada|\/desactivar)?$/.exec(ruta);
    const accion: AccionLibreta | null = metodo === 'POST' && ruta === deCompania ? 'crear'
      : m && metodo === 'PATCH' && !m[2] ? 'editar'
        : m && metodo === 'POST' && m[2] === '/predeterminada' ? 'predeterminada'
          : m && metodo === 'POST' && m[2] === '/desactivar' ? 'desactivar' : null;
    if (!accion) return json(route, 404, { error: 'Ruta no mockeada' });
    const id = m?.[1] ?? null;
    const falla = o.fallas?.[accion];
    if (falla) {
      const i = id ? lista.findIndex((d) => d.id === id) : -1;
      if (falla.status === 404 && i >= 0) lista.splice(i, 1);
      return json(route, falla.status, { error: falla.error, ...(falla.codigo ? { codigo: falla.codigo } : {}) });
    }
    const c = cuerpo ?? {};
    if (accion === 'crear') {
      creadas += 1;
      const pred = typeof c.predeterminada === 'boolean' ? c.predeterminada : !lista.some((d) => d.predeterminada);
      const nueva = direccionDemo(900 + creadas, String(c.alias), {
        direccion: String(c.direccion), municipio: String(c.municipio), indicaciones: (c.indicaciones as string) ?? null,
        contactoNombre: (c.contactoNombre as string) ?? null, contactoTelefono: (c.contactoTelefono as string) ?? null,
      });
      lista.push(nueva);
      if (pred) soloEsta(nueva.id);
      return json(route, 201, nueva);
    }
    const d = lista.find((x) => x.id === id);
    if (!d) return json(route, 404, { error: 'Dirección no encontrada', codigo: 'DIRECCION_NO_ENCONTRADA' });
    if (accion === 'editar') {
      const { predeterminada, ...resto } = c as Partial<DireccionDemo>;
      Object.assign(d, resto);
      if (predeterminada === true) soloEsta(d.id);
      return json(route, 200, d);
    }
    if (accion === 'predeterminada') { soloEsta(d.id); return json(route, 200, d); }
    lista.splice(lista.indexOf(d), 1);
    return json(route, 200, { ...d, activa: false, predeterminada: false, contactoNombre: null, contactoTelefono: null });
  });

  return { pedidos, cargas: () => cargas, soltarCarga: () => soltar(), repararCarga: () => { rota = false; }, lista };
}

/**
 * Registra el texto de cada toast del kit (`.kit-aviso__texto`) que aparece en la página, para comprobar al final que
 * ninguno lleva un dato personal. Va antes de `page.goto`.
 */
export async function registrarToasts(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as { __toastsVistos: string[] };
    w.__toastsVistos = [];
    new MutationObserver(() => {
      document.querySelectorAll('.kit-aviso__texto').forEach((n) => {
        const t = n.textContent ?? '';
        if (t && !w.__toastsVistos.includes(t)) w.__toastsVistos.push(t);
      });
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  return () => page.evaluate(() => (window as unknown as { __toastsVistos: string[] }).__toastsVistos);
}
