// Épica #15021, bloque 5 (delta §9.2, R13): la consola de Logística dejó las pestañas («Secciones de Logística») por
// ETAPAS con URL propia (`/flito/logistica/<etapa>`) y el menú «Configuración». Los specs que entraban por pestaña
// entran con estos helpers, así el día que cambie la navegación se toca un archivo y no quince.
//
// Equivalencias con las pestañas de antes (spec §4.1):
//   Recogida → `hoy` · LT pendientes → `hoy/licencias-pendientes` · Viajes → `en-camino` («Recogido, sin viaje»)
//   Actas → `entregas` (o `entregas/cerradas` para las entregadas o devueltas) · Entregas → `entregas` + «Todos los viajes»
//   Trámites → `historial` + «Todos los trámites aprobados» · Motivos / Viajes adicionales → `abrirConfiguracion`.
import { expect, type Page } from '@playwright/test';

export type EtapaConsola = 'hoy' | 'en-camino' | 'en-flit' | 'entregas' | 'historial' | 'cuenta';
/** Sub-vistas con URL propia dentro de una etapa. */
export type SubvistaConsola = 'hoy/licencias-pendientes' | 'entregas/cerradas';
export type EntradaConfiguracion = 'parametros' | 'documentos-recogida' | 'motivos' | 'viajes-adicionales' | 'direcciones';

export const RUTA_CONSOLA = '/flito/logistica';

const ETIQUETA_ETAPA: Record<EtapaConsola, string> = {
  hoy: 'Hoy',
  'en-camino': 'En camino',
  'en-flit': 'En FLIT',
  entregas: 'Entregas',
  historial: 'Historial',
  cuenta: 'Cuenta',
};

const NOMBRE_ENTRADA: Record<EntradaConfiguracion, string> = {
  parametros: 'Parámetros y festivos',
  'documentos-recogida': 'Documentos que se recogen',
  motivos: 'Motivos de llegada',
  'viajes-adicionales': 'Viajes adicionales',
  direcciones: 'Direcciones de entrega',
};

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** La tira «Etapas de Logística» (solo se pinta con más de una etapa visible). */
export const tiraEtapas = (page: Page) => page.getByRole('navigation', { name: 'Etapas de Logística' });

/** El enlace de una etapa en la tira. */
export const enlaceEtapa = (page: Page, etapa: EtapaConsola) =>
  tiraEtapas(page).getByRole('link', { name: ETIQUETA_ETAPA[etapa], exact: true });

/** En la consola, espera a que la página esté lista (título y permisos cargados) antes de decidir cómo navegar. */
async function enConsolaLista(page: Page): Promise<boolean> {
  if (!new URL(page.url(), 'http://x').pathname.startsWith(RUTA_CONSOLA)) return false;
  await expect(page.getByRole('heading', { name: 'Logística', level: 1 })).toBeVisible();
  return true;
}

/**
 * Lleva la consola a una etapa o sub-vista. Si la página ya está en la consola y la tira ofrece la etapa, entra con un
 * clic, como el usuario; si no (primera entrada, una sola etapa visible, sub-vistas), navega a su URL. Sale con la URL
 * ya en la ruta pedida.
 */
export async function abrirEtapa(page: Page, etapa: EtapaConsola | SubvistaConsola) {
  const ruta = `${RUTA_CONSOLA}/${etapa}`;
  const raiz = etapa.split('/')[0] as EtapaConsola;
  const directa = etapa === raiz;
  if (directa && await enConsolaLista(page) && await enlaceEtapa(page, raiz).isVisible()) {
    await enlaceEtapa(page, raiz).click();
  } else {
    await page.goto(ruta);
  }
  await expect(page).toHaveURL(new RegExp(`${escapar(ruta)}(?:[?#]|$)`));
}

/**
 * Abre una entrada de «Configuración». Desde la consola abre el menú de la cabecera y elige la entrada; si el usuario no
 * está en la consola, navega a su URL.
 */
export async function abrirConfiguracion(page: Page, entrada: EntradaConfiguracion) {
  const ruta = `${RUTA_CONSOLA}/configuracion/${entrada}`;
  const boton = page.getByTestId('configuracion-logistica');
  if (await enConsolaLista(page) && await boton.isVisible()) {
    await boton.click();
    await page.getByRole('menu', { name: 'Configuración de Logística' })
      .getByRole('menuitem', { name: NOMBRE_ENTRADA[entrada], exact: true }).click();
  } else {
    await page.goto(ruta);
  }
  await expect(page).toHaveURL(new RegExp(`${escapar(ruta)}(?:[?#]|$)`));
}

/**
 * «Historial › Todos los trámites aprobados» (antes la pestaña Trámites): entra a la etapa y despliega la tabla. La
 * compañía no busca placas (P-B5-5): su «Historial» ya es la tabla, abierta, y no hay acordeón que desplegar.
 */
export async function abrirTramites(page: Page) {
  await abrirEtapa(page, 'historial');
  const buscador = page.getByRole('search', { name: 'Historial por placa' });
  const soloTabla = page.getByText('Todos los trámites aprobados de su compañía, con su estado en la logística.');
  await expect(buscador.or(soloTabla)).toBeVisible();
  if (!(await buscador.isVisible())) return;
  // `testId` de `FlitAcordeon` va en el botón que despliega.
  const boton = page.getByTestId('todos-los-tramites');
  if (await boton.getAttribute('aria-expanded') !== 'true') await boton.click();
  await expect(boton).toHaveAttribute('aria-expanded', 'true');
}

/** «Entregas › Todos los viajes» (antes la pestaña Entregas): entra a la etapa y despliega el acordeón. */
export async function abrirTodosLosViajes(page: Page) {
  await abrirEtapa(page, 'entregas');
  const boton = page.getByTestId('todos-los-viajes');
  if (await boton.getAttribute('aria-expanded') !== 'true') await boton.click();
  await expect(boton).toHaveAttribute('aria-expanded', 'true');
}

/** «En camino › Recogido, sin viaje» (antes la pestaña Viajes): entra a la etapa y despliega el acordeón. */
export async function abrirRecogidoSinViaje(page: Page) {
  await abrirEtapa(page, 'en-camino');
  const boton = page.getByTestId('recogido-sin-viaje');
  if (await boton.getAttribute('aria-expanded') !== 'true') await boton.click();
  await expect(boton).toHaveAttribute('aria-expanded', 'true');
}
