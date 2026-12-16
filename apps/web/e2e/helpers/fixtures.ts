// Fixture base de los E2E: instala un catch-all para `**/api/**`.
//
// Motivo: los specs mockean sus endpoints con page.route, pero un endpoint OLVIDADO se iba a la API
// real (cuando el stack de demo está levantado) y respondía 401 → SESSION_ENDED → logout → login,
// rompiendo el test en un punto lejano y confuso (pasó 3 veces: shell-navbar, dashboard, transito).
//
// Con este catch-all, cualquier /api/** no mockeado devuelve 200 [] (NUNCA 401 → nunca desloguea) y
// deja un warning con la ruta faltante. Precedencia: Playwright evalúa las rutas en orden inverso de
// registro; el catch-all se registra en el setup del fixture (antes del cuerpo del test), así que los
// page.route explícitos de cada test —y el de /auth/me de loginAs— se registran después y GANAN.
import { test as base, expect } from '@playwright/test';

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/api/**', (route) => {
      const { pathname } = new URL(route.request().url());
      // Visible en la consola del runner: delata el mock faltante sin tumbar la sesión.
      console.warn(`[e2e catch-all] endpoint /api no mockeado: ${route.request().method()} ${pathname} → 200 []`);
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    // Defaults VÁLIDOS de contratos que una página monta sin que el spec lo sepa (se registran después
    // del catch-all, así que le ganan; los page.route del test se registran más tarde y les ganan a ellos).
    // HU #13238: la sección «Sincronización» de Gestión Trámites consulta los interruptores con
    // `tramites.sincronizacion.configurar`; un `[]` es una respuesta mal formada y pinta su `role="alert"`.
    await page.route(/\/api\/flito\/sync\/interruptores$/, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          fuentes: ['flit1', 'flit2'].map((fuente) => ({ fuente, encendido: true, actualizadoEn: null, actualizadoPor: null })),
          maestroFlit2: true,
        }),
      });
    });
    // Épica #14707: las colas SOAT e Impuestos piden los avisos de retiro del usuario al montar. Un `[]` es
    // una respuesta mal formada y pintaría la línea de error del aviso en todos los specs de esas colas.
    // Épica #15021 (bloque 5, [R6]): las colas piden `?tipo=solicitud_retirada`; la campana, `GET /` sin query.
    await page.route(/\/api\/flito\/avisos(\?[^/]*)?$/, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ avisos: [], noVistos: 0 }) });
    });
    // Épica #15021 (bloque 5): la campana de la barra sondea el conteo con las funciones de logística, y «Mi ruta»
    // pregunta la clave del push. Por defecto: nada sin ver y el push apagado en el ambiente (no se pinta la tarjeta).
    await page.route(/\/api\/flito\/avisos\/conteo$/, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ noVistos: 0 }) });
    });
    await page.route(/\/api\/flito\/avisos\/push\/clave-publica$/, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ clave: null }) });
    });
    await use(page);
  },
});

export { expect };
