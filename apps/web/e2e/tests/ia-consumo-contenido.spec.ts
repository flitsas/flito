// Épica #14548, bloque C2 (C2-01, C2-02, C2-03, C2-05) — Ver el contenido de una llamada con motivo.
//
//   C2-01  El motivo tiene etiqueta y contador; «Ver contenido» del modal está deshabilitado hasta que el motivo es
//          válido (10–150, sin 6+ dígitos, sin correo) y los mensajes van como texto.
//   C2-02  El texto se pinta como texto (nada de HTML interpretado) y desaparece del DOM al cerrar el visor o el panel;
//          verlo otra vez pide un motivo nuevo.
//   C2-03  403 `contenido_restringido` → explicación sin texto; 503 `auditoria_no_disponible` → aviso persistente en el
//          panel (no toast) y el foco vuelve a «Ver contenido». 429 y `datos_invalidos` se quedan en el modal.
//   Gating del botón: solo con `verContenido`, con contenido guardado y fuera de los procesos restringidos.
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { ADMIN_USER, loginAs } from '../helpers/auth';
import { RUTA_VISOR, mockVisorIa, peticionesA, type OpcionesMockIa } from '../helpers/ia-consumo-fixtures';

const PROMPT_HTML = 'Lee la factura <b>negrita</b> & devuelve JSON';
const RESPUESTA = '{"numero_factura": "FV-00012"}';
const MOTIVO_VALIDO = 'Revisar la lectura de la factura que reportó soporte';

async function abrirPanel(page: Page, opciones: OpcionesMockIa = {}) {
  await loginAs(page, ADMIN_USER);
  const peticiones = await mockVisorIa(page, opciones);
  await page.goto(RUTA_VISOR);
  await page.getByRole('table', { name: 'Llamadas a IA' }).getByRole('button', { name: /^Ver detalle de la llamada del/ }).first().click();
  const panel = page.getByRole('dialog', { name: 'Detalle de la llamada' });
  await expect(panel.getByRole('heading', { name: 'Consumo' })).toBeVisible();
  return { panel, peticiones };
}

const modalMotivo = (page: Page) => page.getByRole('dialog', { name: 'Ver contenido de la llamada', exact: true });
const visor = (page: Page) => page.getByRole('dialog', { name: 'Contenido de la llamada', exact: true });
/** El «Cerrar» con texto del pie (el ✕ del kit también se llama «Cerrar», pero no tiene texto visible). */
const cerrarPie = (dialogo: ReturnType<Page['getByRole']>) => dialogo.getByRole('button', { name: 'Cerrar', exact: true }).filter({ hasText: 'Cerrar' });

test.describe('Visor de consumo de IA — contenido con motivo (C2)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('C2-01 motivo corto, con dígitos o con correo bloquea la consulta; uno válido la habilita', async ({ page }) => {
    const { panel, peticiones } = await abrirPanel(page);
    await expect(panel.getByText('Para verlo te pediremos un motivo; el acceso queda registrado.')).toBeVisible();
    await panel.getByRole('button', { name: 'Ver contenido' }).click();
    const modal = modalMotivo(page);
    const motivo = modal.getByLabel('Motivo del acceso');
    const enviar = modal.getByRole('button', { name: 'Ver contenido' });
    await expect(motivo).toBeFocused();
    await expect(motivo).toHaveAttribute('maxlength', '150');
    await expect(enviar).toBeDisabled();

    await motivo.fill('Revisar a');
    await expect(modal.getByText('9/150 · mínimo 10')).toBeVisible();
    await expect(enviar).toBeDisabled();
    await motivo.blur();
    await expect(modal.getByText('Escribe al menos 10 caracteres.')).toBeVisible();

    await motivo.fill('Revisar la cédula 123456 del cliente');
    await expect(modal.getByText('Quita el número largo: el motivo no puede incluir números de 6 o más cifras.')).toBeVisible();
    await expect(enviar).toBeDisabled();

    await motivo.fill('Revisar lo que pidió ana@correo.com hoy');
    await expect(modal.getByText('Quita el correo: el motivo no puede incluir direcciones de correo.')).toBeVisible();
    await expect(enviar).toBeDisabled();

    // Cinco dígitos sí se admiten (el límite es 6); exactamente 10 caracteres habilita.
    await motivo.fill('Caso 12345');
    await expect(modal.getByRole('alert')).toHaveCount(0);
    await expect(enviar).toBeEnabled();
    await expect(modal.getByText('10/150', { exact: true })).toBeVisible();

    expect(peticionesA(peticiones, '/contenido')).toHaveLength(0);
  });

  test('C2-02 motivo válido: el texto se pinta como texto, se borra al cerrar y verlo otra vez pide motivo nuevo', async ({ page }) => {
    const { panel, peticiones } = await abrirPanel(page, {
      detalle: { posiblementeRecortado: true },
      contenido: () => ({ status: 200, cuerpo: { promptTexto: PROMPT_HTML, respuestaTexto: RESPUESTA } }),
    });
    await panel.getByRole('button', { name: 'Ver contenido' }).click();
    await modalMotivo(page).getByLabel('Motivo del acceso').fill(`  ${MOTIVO_VALIDO}\n`);
    await modalMotivo(page).getByRole('button', { name: 'Ver contenido' }).click();

    const v = visor(page);
    await expect(v.getByRole('region', { name: 'Prompt' })).toHaveText(PROMPT_HTML);
    await expect(v.getByRole('region', { name: 'Respuesta' })).toHaveText(RESPUESTA);
    await expect(v.locator('b')).toHaveCount(0);
    await expect(v.getByText('Uno de los textos puede estar recortado: el registro guarda hasta 64 KB por texto.')).toBeVisible();
    await expect(v.getByRole('button', { name: /Copiar/ })).toHaveCount(0);
    await expect(modalMotivo(page)).toHaveCount(0);

    const llamadas = peticionesA(peticiones, '/contenido');
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].metodo).toBe('POST');
    expect(llamadas[0].cuerpo).toEqual({ motivo: MOTIVO_VALIDO });
    expect(new URL(page.url()).search).toBe('');

    // Cerrar el visor borra el texto y devuelve el foco a «Ver contenido».
    await cerrarPie(v).click();
    await expect(visor(page)).toHaveCount(0);
    await expect(page.getByText(PROMPT_HTML)).toHaveCount(0);
    await expect(page.getByText(RESPUESTA)).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Ver contenido' })).toBeFocused();

    // Volver a verlo exige un motivo nuevo: el modal arranca vacío y deshabilitado.
    await panel.getByRole('button', { name: 'Ver contenido' }).click();
    await expect(modalMotivo(page).getByLabel('Motivo del acceso')).toHaveValue('');
    await expect(modalMotivo(page).getByRole('button', { name: 'Ver contenido' })).toBeDisabled();
    await modalMotivo(page).getByLabel('Motivo del acceso').fill(MOTIVO_VALIDO);
    await modalMotivo(page).getByRole('button', { name: 'Ver contenido' }).click();
    await expect(visor(page).getByRole('region', { name: 'Prompt' })).toHaveText(PROMPT_HTML);
    expect(peticionesA(peticiones, '/contenido')).toHaveLength(2);

    // Cerrar el panel con el visor abierto (Escape cierra el de arriba, luego el panel) también lo borra.
    await page.keyboard.press('Escape');
    await expect(visor(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Detalle de la llamada' })).toHaveCount(0);
    await expect(page.getByText(PROMPT_HTML)).toHaveCount(0);
  });

  test('textos nulos se dicen con su frase, sin bloque vacío', async ({ page }) => {
    const { panel } = await abrirPanel(page, {
      contenido: () => ({ status: 200, cuerpo: { promptTexto: null, respuestaTexto: RESPUESTA } }),
    });
    await panel.getByRole('button', { name: 'Ver contenido' }).click();
    await modalMotivo(page).getByLabel('Motivo del acceso').fill(MOTIVO_VALIDO);
    await modalMotivo(page).getByRole('button', { name: 'Ver contenido' }).click();
    await expect(visor(page).getByText('No se guardó el prompt de esta llamada.')).toBeVisible();
    await expect(visor(page).getByRole('region', { name: 'Prompt' })).toHaveCount(0);
    await expect(visor(page).getByRole('region', { name: 'Respuesta' })).toHaveText(RESPUESTA);
  });

  test('gating: sin botón en un proceso restringido', async ({ page }) => {
    const restringido = await abrirPanel(page, { detalle: { proceso: 'validar_identidad' } });
    await expect(restringido.panel.getByText('El contenido de este tipo de consulta no se muestra desde aquí, por política de datos personales.')).toBeVisible();
    await expect(restringido.panel.getByRole('button', { name: 'Ver contenido' })).toHaveCount(0);
    await expect(restringido.panel.getByText('Para verlo te pediremos un motivo', { exact: false })).toHaveCount(0);
  });

  test('gating: sin contenido guardado no hay botón', async ({ page }) => {
    const { panel } = await abrirPanel(page, { detalle: { tieneContenido: false, bytesPrompt: null, bytesRespuesta: null } });
    await expect(panel.getByText('Esta llamada no tiene contenido guardado.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Ver contenido' })).toHaveCount(0);
  });

  test('gating: sin la capacidad verContenido no hay botón ni bloque', async ({ page }) => {
    const { panel } = await abrirPanel(page, { capacidades: { verContenido: false, exportar: true } });
    await expect(panel.getByRole('heading', { name: 'Contenido' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Ver contenido' })).toHaveCount(0);
  });

  test('C2-03 503 de auditoría: se cierra el modal, aviso persistente en el panel y foco en «Ver contenido»', async ({ page }) => {
    const { panel } = await abrirPanel(page, {
      contenido: () => ({ status: 503, cuerpo: { error: 'RAW-503', codigo: 'auditoria_no_disponible' } }),
    });
    await panel.getByRole('button', { name: 'Ver contenido' }).click();
    await modalMotivo(page).getByLabel('Motivo del acceso').fill(MOTIVO_VALIDO);
    await modalMotivo(page).getByRole('button', { name: 'Ver contenido' }).click();

    await expect(modalMotivo(page)).toHaveCount(0);
    const aviso = panel.getByRole('alert').filter({ hasText: 'No se mostró el contenido' });
    await expect(aviso).toContainText('No pudimos registrar el acceso a datos personales, así que no mostramos la información. Intenta de nuevo en un momento.');
    await expect(panel.getByRole('button', { name: 'Ver contenido' })).toBeFocused();
    await expect(page.getByText('RAW-503')).toHaveCount(0);
    await expect(visor(page)).toHaveCount(0);
    // Persistente: sigue ahí tras un rato, hasta que la persona lo cierra.
    await page.waitForTimeout(1500);
    await expect(aviso).toBeVisible();
    await panel.getByRole('button', { name: 'Cerrar el aviso' }).click();
    await expect(panel.getByText('No se mostró el contenido')).toHaveCount(0);
  });

  test('C2-03 403 contenido_restringido del servidor: explicación y «Cerrar», sin campo ni texto', async ({ page }) => {
    const { panel } = await abrirPanel(page, {
      contenido: () => ({ status: 403, cuerpo: { error: 'RAW-403', codigo: 'contenido_restringido' } }),
    });
    await panel.getByRole('button', { name: 'Ver contenido' }).click();
    await modalMotivo(page).getByLabel('Motivo del acceso').fill(MOTIVO_VALIDO);
    await modalMotivo(page).getByRole('button', { name: 'Ver contenido' }).click();
    const modal = modalMotivo(page);
    await expect(modal.getByText('El contenido de este tipo de consulta no se muestra desde aquí, por política de datos personales.')).toBeVisible();
    await expect(modal.getByLabel('Motivo del acceso')).toHaveCount(0);
    await expect(modal.getByRole('button', { name: 'Ver contenido' })).toHaveCount(0);
    await expect(page.getByText('RAW-403')).toHaveCount(0);
    await cerrarPie(modal).click();
    await expect(modalMotivo(page)).toHaveCount(0);
    await expect(visor(page)).toHaveCount(0);
  });

  test('429 y datos_invalidos se quedan en el modal con el motivo conservado', async ({ page }) => {
    const { panel, peticiones } = await abrirPanel(page, {
      contenido: (n) => (n === 1
        ? { status: 429, cuerpo: { error: 'RAW-429' } }
        : { status: 400, cuerpo: { error: 'RAW-400', codigo: 'datos_invalidos' } }),
    });
    await panel.getByRole('button', { name: 'Ver contenido' }).click();
    const modal = modalMotivo(page);
    const motivo = modal.getByLabel('Motivo del acceso');
    const enviar = modal.getByRole('button', { name: 'Ver contenido' });
    await motivo.fill(MOTIVO_VALIDO);
    await enviar.click();
    await expect(modal.getByText('Hiciste demasiadas consultas seguidas. Espera un minuto y vuelve a intentarlo.')).toBeVisible();
    await expect(motivo).toHaveValue(MOTIVO_VALIDO);
    await expect(enviar).toBeEnabled();

    await enviar.click();
    await expect(modal.getByText('El motivo debe tener entre 10 y 150 caracteres y no puede incluir números de 6 o más cifras ni correos.')).toBeVisible();
    await expect(motivo).toHaveValue(MOTIVO_VALIDO);
    await expect(motivo).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(/RAW-4/)).toHaveCount(0);
    await expect(visor(page)).toHaveCount(0);
    expect(peticionesA(peticiones, '/contenido')).toHaveLength(2);
  });
});
