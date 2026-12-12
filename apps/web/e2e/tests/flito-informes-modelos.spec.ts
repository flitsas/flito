// FLITO — «Modelos de informe» (Épica #14911, PR b, bloque B2). Lista + panel lateral crear/editar/ver + eliminar.
// D-b8: portada fija, secciones en el orden del catálogo, indicadores solo con «Indicadores clave» y al menos uno.
// D-b13: 409 `MODELO_CON_PROGRAMACIONES` al apagar «Permite programación» → copy pulido. UX
// `docs/ux/epica-14911-informes.md` §7; maqueta aprobada `Modelos.tsx`. Mock total (`helpers/informes-demo.ts`).
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER } from '../helpers/auth';
import { MODELOS, conInformes, montarInformes, soloLectura } from '../helpers/informes-demo';

const RUTA = '/flito/informes/modelos';
const panel = (page: Page) => page.getByRole('dialog');

test.describe('Modelos de informe (Épica #14911)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('lista A→Z y crear: portada fija, orden del catálogo e indicadores con KPIs', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    const { peticiones } = await montarInformes(page);
    await page.goto(RUTA);

    await expect(page.getByRole('heading', { name: 'Modelos de informe', level: 1 })).toBeVisible();
    const tabla = page.getByRole('table', { name: 'Modelos de informe' });
    await expect(tabla.getByRole('row').nth(1)).toContainText(MODELOS[0].nombre);
    await expect(tabla.getByRole('row').nth(2)).toContainText(MODELOS[1].nombre);
    await expect(tabla.getByRole('row').nth(1)).toContainText('10 secciones');

    await page.getByRole('button', { name: 'Nuevo modelo' }).click();
    await expect(panel(page)).toContainText('Nuevo modelo');
    const portada = panel(page).getByRole('checkbox', { name: /Portada/ });
    await expect(portada).toBeChecked();
    await expect(portada).toBeDisabled();
    await expect(panel(page)).toContainText('Hoy sale «Sin dato en FLITO». FLITO todavía no registra la causal del rechazo.');

    // Validación: nombre y al menos un indicador con la sección KPIs.
    await panel(page).getByRole('button', { name: 'Crear modelo' }).click();
    await expect(panel(page).getByText('Escriba el nombre del modelo.')).toBeVisible();
    await panel(page).getByLabel('Nombre').fill('Informe trimestral Demo');
    for (const i of ['Trámites creados', 'Trámites aprobados', 'Tasa de aprobación', 'Tiempo de aprobación (mediana)']) {
      await panel(page).getByRole('checkbox', { name: i, exact: true }).uncheck();
    }
    await panel(page).getByRole('button', { name: 'Crear modelo' }).click();
    await expect(panel(page).getByText('Elija al menos un indicador o quite la sección «Indicadores clave».')).toBeVisible();

    // Quitar KPIs deshabilita los indicadores; marcar ANS y Tipos (fuera de orden) sale en el orden del catálogo.
    await panel(page).getByRole('checkbox', { name: /Indicadores clave/ }).uncheck();
    await expect(panel(page).getByText('Marque la sección «Indicadores clave» para elegirlos.')).toBeVisible();
    await expect(panel(page).getByRole('checkbox', { name: 'Trámites creados', exact: true })).toBeDisabled();
    await panel(page).getByRole('checkbox', { name: /Tipos de trámite/ }).check();
    await panel(page).getByRole('checkbox', { name: /ANS del equipo/ }).check();
    await panel(page).getByRole('switch', { name: 'Requiere revisión' }).click();
    await panel(page).getByRole('button', { name: 'Crear modelo' }).click();

    await expect(page.getByText('Modelo «Informe trimestral Demo» creado.')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    const post = peticiones.find((p) => p.metodo === 'POST' && p.url.endsWith('/modelos'))!;
    expect(post.body).toEqual({
      nombre: 'Informe trimestral Demo',
      secciones: ['portada', 'vision_general', 'ans_equipo', 'tipos_tramite', 'hallazgos', 'notas_metodologicas'],
      indicadores: [], requiereRevision: false, permiteProgramacion: false,
    });
    await expect(tabla).toContainText('Informe trimestral Demo');
  });

  test('editar: 409 de nombre duplicado y 409 por programaciones con copy pulido (D-b13)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    let respuesta = { status: 409, body: { error: 'MODELO_NOMBRE_DUPLICADO' } as unknown };
    await montarInformes(page, { guardarModelo: () => respuesta });
    await page.goto(RUTA);
    await page.getByRole('button', { name: `Acciones de ${MODELOS[0].nombre}` }).click();
    await page.getByRole('menuitem', { name: 'Editar' }).click();
    await expect(panel(page)).toContainText('Editar modelo');
    await expect(panel(page)).toContainText('Los cambios aplican a los informes que se generen desde ahora.');

    await panel(page).getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(panel(page).getByText('Ya existe un modelo con este nombre. Use otro.')).toBeVisible();

    respuesta = { status: 409, body: { error: 'MODELO_CON_PROGRAMACIONES', programaciones: 3 } };
    await panel(page).getByRole('switch', { name: 'Permite programación' }).click();
    await panel(page).getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(panel(page).getByText('3 programaciones usan este modelo. Cámbielas de modelo antes de apagar «Permite programación».')).toBeVisible();
    await expect(page.getByText('MODELO_CON_PROGRAMACIONES')).toHaveCount(0);
  });

  test('eliminar: el aviso dice cuántas programaciones lo usan ANTES de borrar y el toast las nombra (N3)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conInformes());
    await montarInformes(page, { borrarModelo: () => ({ status: 200, body: { programacionesSinModelo: 2 } }) });
    await page.goto(RUTA);
    // Sin programaciones: lo dice en neutro, sin aviso.
    await page.getByRole('button', { name: `Acciones de ${MODELOS[1].nombre}` }).click();
    await page.getByRole('menuitem', { name: 'Eliminar' }).click();
    await expect(page.getByRole('dialog')).toContainText('Ninguna programación lo usa.');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();

    await page.getByRole('button', { name: `Acciones de ${MODELOS[0].nombre}` }).click();
    await page.getByRole('menuitem', { name: 'Eliminar' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText(`Va a eliminar «${MODELOS[0].nombre}». Ya no se podrá elegir para informes nuevos.`);
    await expect(modal).toContainText('Los informes que ya se generaron con él no cambian');
    await expect(modal).toContainText('2 programaciones usan este modelo: quedarán sin modelo y no generarán informes hasta que les asigne otro.');
    await modal.getByRole('button', { name: 'Eliminar modelo' }).click();
    await expect(page.getByText(/2 programaciones quedaron sin modelo/)).toBeVisible();
    await expect(page.getByRole('table', { name: 'Modelos de informe' })).not.toContainText(MODELOS[0].nombre);
  });

  test('sin `informes.modelos.gestionar`: lectura con «Ver» y panel deshabilitado; vacío y error', async ({ page }) => {
    await loginAs(page, ADMIN_USER, soloLectura());
    let modo: 'ok' | 'error' | 'vacio' = 'ok';
    await montarInformes(page, { modelos: () => (modo === 'error' ? { status: 503, body: { error: 'no_disponible' } }
      : { status: 200, body: { modelos: modo === 'vacio' ? [] : MODELOS } }) });
    await page.goto(RUTA);
    await expect(page.getByRole('button', { name: 'Nuevo modelo' })).toHaveCount(0);
    await page.getByRole('button', { name: `Ver el modelo ${MODELOS[1].nombre}` }).click();
    await expect(panel(page).getByLabel('Nombre')).toBeDisabled();
    await panel(page).getByText('Cerrar', { exact: true }).click();

    modo = 'error';
    await page.reload();
    await expect(page.getByText('No pudimos cargar los modelos. Intente de nuevo.')).toBeVisible();
    modo = 'vacio';
    await page.getByRole('button', { name: /Reintentar/ }).first().click();
    await expect(page.getByText('Todavía no hay modelos de informe.')).toBeVisible();
    await expect(page.getByText('Cuando un administrador cree un modelo, aparecerá aquí.')).toBeVisible();
  });

  test('móvil 375 px: lista y panel sin desborde horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, ADMIN_USER, conInformes());
    await montarInformes(page);
    await page.goto(RUTA);
    await expect(page.getByText(MODELOS[0].nombre).first()).toBeVisible();
    const desborde = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await desborde()).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Nuevo modelo' }).click();
    await expect(panel(page)).toBeVisible();
    expect(await desborde()).toBeLessThanOrEqual(0);
  });
});

// Capturas de la verificación visual: solo con INFORMES_CAPTURAS_DIR.
test.describe('Modelos de informe · capturas (opt-in)', () => {
  test('lista y edición en claro/oscuro/móvil', async ({ page }) => {
    const dir = process.env.INFORMES_CAPTURAS_DIR;
    test.skip(!dir, 'Solo con INFORMES_CAPTURAS_DIR');
    test.setTimeout(120_000);
    await page.addInitScript(() => { localStorage.setItem('flit-tema', sessionStorage.getItem('tema-captura') ?? 'light'); });
    await loginAs(page, ADMIN_USER, conInformes());
    await montarInformes(page);
    const tomar = async (nombre: string, ancho: number, alto: number) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${dir}/${nombre}.png`, fullPage: true });
    };
    for (const [t, sufijo] of [['light', 'claro'], ['dark', 'oscuro']] as const) {
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(RUTA);
      await page.evaluate((x) => sessionStorage.setItem('tema-captura', x), t);
      await page.reload();
      await expect(page.getByRole('table', { name: 'Modelos de informe' })).toContainText(MODELOS[0].nombre);
      await tomar(`modelos-lista-1366-${sufijo}`, 1366, 768);
      if (t === 'light') {
        await tomar('modelos-lista-375-claro', 375, 812);
        await page.setViewportSize({ width: 1366, height: 768 });
      }
      await page.getByRole('button', { name: `Acciones de ${MODELOS[1].nombre}` }).click();
      await page.getByRole('menuitem', { name: 'Editar' }).click();
      await expect(panel(page)).toContainText('Editar modelo');
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${dir}/modelos-editar-1366-${sufijo}.png` });
      if (t === 'light') {
        await page.setViewportSize({ width: 375, height: 812 });
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${dir}/modelos-editar-375-claro.png` });
      }
    }
  });
});
