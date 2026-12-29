// Épica #14706 (ADR-0059) — MFA y correo obligatorio en la web.
//
// Spec UX: docs/ux/14706-mfa-authenticator.md · contrato: docs/diseno/epica-14706-mfa-authenticator.md.
// Todo el API se mockea con `page.route` (patrón de `auth.spec.ts` / `perfil.spec.ts`): el código lo
// decide el mock, así que no hace falta generar un TOTP real. Lo que se afirma es la máquina de pasos
// del ingreso, que el desafío nunca toca `localStorage` ni la URL, los 4 estados de la tarjeta de
// Perfil y que un 401 de `/auth/desafio/*` o `/auth/mfa/*` por código/contraseña NO cierra la sesión.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { LoginPage } from '../pages/LoginPage';
import { ADMIN_ALLOWED_PAGES, ADMIN_USER, FUNCIONES_POR_ROL, loginAs, sobreDeMe } from '../helpers/auth';

const USUARIO = sobreDeMe({ id: 1, username: 'e2e_admin', name: 'Admin E2E', role: 'admin' as const, allowedPages: ADMIN_ALLOWED_PAGES });
const DESAFIO = 'desafio.jwt.e2e-NO-PERSISTIR';
const QR = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const CLAVE = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const CODIGOS = ['ABCDE-FGHJK', 'LMNPQ-RSTUV', 'WXYZ2-34567', 'AAAAA-BBBBB', 'CCCCC-DDDDD',
  'EEEEE-FFFFF', 'GGGGG-HHHHH', 'JJJJJ-KKKKK', 'LLLLL-MMMMM', 'NNNNN-PPPPP'];

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const enCinco = () => new Date(Date.now() + 5 * 60_000).toISOString();
const desafio = (pendiente: string[], expiraEn = enCinco()) => ({ estado: 'desafio', desafio: DESAFIO, pendiente, expiraEn });
const sesion = (extra: Record<string, unknown> = {}) => ({ estado: 'sesion', token: 'fake.jwt.e2e', user: USUARIO, ...extra });

/** Login por la UI con `/auth/login` respondiendo `respuesta`; `/auth/me` responde el usuario. */
async function ingresar(page: Page, respuesta: unknown): Promise<void> {
  await page.route('**/api/auth/login', (route) => route.fulfill(json(respuesta)));
  await page.route('**/api/auth/me', (route) => route.fulfill(json(USUARIO)));
  const login = new LoginPage(page);
  await login.goto();
  await login.login(USUARIO.username, 'Test2026!');
}

/** Ningún rastro del desafío fuera de la memoria de `Login.tsx`. */
async function sinRastroDelDesafio(page: Page): Promise<void> {
  const almacen = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(almacen).not.toContain(DESAFIO);
  expect(page.url()).not.toContain(DESAFIO);
}

test.describe('Ingreso con MFA (L2-L5, V1-V2)', () => {
  test('L2: código de la app — deshabilitado hasta 6 dígitos, 401 → error en línea y campo vacío, luego entra', async ({ page }) => {
    const cuerpos: Record<string, string>[] = [];
    await page.route('**/api/auth/desafio/verificar', async (route: Route) => {
      cuerpos.push(route.request().postDataJSON());
      return cuerpos.length === 1
        ? route.fulfill(json({ error: 'Código incorrecto o vencido.' }, 401))
        : route.fulfill(json(sesion()));
    });
    await ingresar(page, desafio(['mfa']));

    await expect(page.getByRole('heading', { name: 'MFA', exact: true })).toBeVisible();
    const campo = page.getByLabel('Código de 6 dígitos');
    await expect(campo).toBeFocused();
    await expect(campo).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(campo).toHaveAttribute('inputmode', 'numeric');
    const verificar = page.getByRole('button', { name: 'Verificar' });
    await expect(verificar).toBeDisabled();
    await sinRastroDelDesafio(page);

    await campo.fill('123 456');
    await expect(campo).toHaveValue('123456');
    await verificar.click();
    await expect(page.getByRole('alert').filter({ hasText: 'El código no es válido o ya venció.' })).toBeVisible();
    // El 401 del desafío no es fin de sesión: sin motivo guardado, el próximo Login no dice «Tu sesión expiró».
    expect(await page.evaluate(() => sessionStorage.getItem('auth:end-reason'))).toBeNull();
    await expect(campo).toHaveValue('');
    await expect(campo).toBeFocused();
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();

    await campo.fill('654321');
    await campo.press('Enter');
    await expect(page).toHaveURL(/\/$|\/dashboard/);
    expect(cuerpos[1]).toEqual({ desafio: DESAFIO, codigo: '654321' });
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('fake.jwt.e2e');
    await sinRastroDelDesafio(page);
  });

  test('L3: código de respaldo → entra y avisa cuántos quedan', async ({ page }) => {
    let cuerpo: Record<string, string> | null = null;
    await page.route('**/api/auth/desafio/verificar', async (route) => {
      cuerpo = route.request().postDataJSON();
      return route.fulfill(json(sesion({ avisoMfa: { codigosRespaldoRestantes: 7 } })));
    });
    await ingresar(page, desafio(['mfa']));
    await page.getByRole('button', { name: 'Usar un código de respaldo' }).click();
    await expect(page.getByRole('heading', { name: 'Usa un código de respaldo' })).toBeVisible();
    const campo = page.getByLabel('Código de respaldo');
    await expect(campo).toBeFocused();
    await campo.fill('abcde-fghjk');
    await expect(campo).toHaveValue('ABCDE-FGHJK');
    await page.getByRole('button', { name: 'Verificar' }).click();
    await expect(page.getByText('Entraste con un código de respaldo. Te quedan 7.')).toBeVisible();
    expect(cuerpo).toEqual({ desafio: DESAFIO, codigo: 'ABCDE-FGHJK' });
  });

  for (const [caso, expiraEn] of [
    ['por el reloj (expiraEn ya pasó)', () => new Date(Date.now() - 1000).toISOString()],
    ['por el mensaje literal del API con expiraEn vigente', enCinco],
  ] as const) {
    test(`desafío vencido ${caso} → vuelve a usuario y contraseña con el aviso, sin el texto del API`, async ({ page }) => {
      await page.route('**/api/auth/desafio/verificar', (route) =>
        route.fulfill(json({ error: 'El inicio de sesión venció. Vuelve a ingresar tu usuario y contraseña.' }, 401)));
      await ingresar(page, desafio(['mfa'], expiraEn()));
      await page.getByLabel('Código de 6 dígitos').fill('123456');
      await page.getByRole('button', { name: 'Verificar' }).click();
      await expect(page.getByText('Pasó demasiado tiempo. Vuelve a ingresar tu usuario o correo y tu contraseña.')).toBeVisible();
      await expect(page.getByText('El inicio de sesión venció.')).toHaveCount(0);
      await expect(page.locator('#login-username')).toBeVisible();
      await expect(page.locator('#login-password')).toHaveValue('');
    });
  }

  test('503 (MFA sin configurar) → copy propio, nunca el texto del API', async ({ page }) => {
    await page.route('**/api/auth/desafio/verificar', (route) =>
      route.fulfill(json({ error: 'El doble factor no está configurado en este ambiente. Comunícate con el administrador.' }, 503)));
    await ingresar(page, desafio(['mfa']));
    await page.getByLabel('Código de 6 dígitos').fill('123456');
    await page.getByRole('button', { name: 'Verificar' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'El MFA no está disponible en este momento.' })).toBeVisible();
    await expect(page.getByText('no está configurado en este ambiente')).toHaveCount(0);
    await expect(page.getByLabel('Código de 6 dígitos')).toHaveValue('123456');
  });

  test('L4: bloqueo (429) → aviso sin formulario y «Volver al inicio de sesión»', async ({ page }) => {
    await page.route('**/api/auth/desafio/verificar', (route) =>
      route.fulfill(json({ error: 'Cuenta bloqueada temporalmente. Intente en 3 minutos.' }, 429)));
    await ingresar(page, desafio(['mfa']));
    await page.getByLabel('Código de 6 dígitos').fill('123456');
    await page.getByRole('button', { name: 'Verificar' }).click();
    const aviso = page.getByRole('alert').filter({ hasText: 'Cuenta bloqueada temporalmente' });
    await expect(aviso).toBeVisible();
    await expect(aviso).toBeFocused();
    await expect(page.getByLabel('Código de 6 dígitos')).toHaveCount(0);
    await page.getByRole('button', { name: 'Volver al inicio de sesión' }).click();
    await expect(page.locator('#login-username')).toBeVisible();
  });

  test('V1 → V2 → L5: vincular exigido, respaldos con «Los guardé» obligatorio y correo (formato y 409)', async ({ page }) => {
    await page.route('**/api/auth/desafio/vincular', (route) =>
      route.fulfill(json({ otpauthUri: 'otpauth://totp/FLITO:e2e?secret=X', qrDataUrl: QR, clave: CLAVE })));
    await page.route('**/api/auth/desafio/vincular/confirmar', (route) =>
      route.fulfill(json({ ...desafio(['correo']), codigosRespaldo: CODIGOS })));
    let correos = 0;
    await page.route('**/api/auth/desafio/correo', async (route) => {
      correos += 1;
      return correos === 1
        ? route.fulfill(json({ error: 'El correo ya está registrado' }, 409))
        : route.fulfill(json(sesion()));
    });
    await ingresar(page, desafio(['mfa_vincular', 'correo']));

    // V1 (lazy): QR del servidor, clave agrupada de 4 en 4 y el primer código.
    await expect(page.getByRole('heading', { name: 'Vincula tu app de autenticación' })).toBeVisible();
    await expect(page.getByRole('img', { name: /Código QR para vincular FLITO/ })).toHaveAttribute('src', QR);
    await expect(page.getByLabel('Clave de configuración')).toHaveText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP');
    await expect(page.getByLabel('Código de 6 dígitos')).toBeFocused();
    await page.getByLabel('Código de 6 dígitos').fill('111222');
    await page.getByRole('button', { name: 'Confirmar' }).click();

    // V2: los 10 códigos, sin salida hasta marcar la casilla.
    await expect(page.getByRole('heading', { name: 'Guarda tus códigos de respaldo' })).toBeFocused();
    await expect(page.getByRole('list', { name: 'Códigos de respaldo' }).getByRole('listitem')).toHaveCount(10);
    await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toHaveCount(0);
    const continuar = page.getByRole('button', { name: 'Continuar' });
    await expect(continuar).toBeDisabled();
    await expect(page.getByText('Marca la casilla cuando hayas guardado los códigos.')).toBeVisible();
    const descarga = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar .txt' }).click();
    expect((await descarga).suggestedFilename()).toBe('flito-codigos-respaldo.txt');
    await page.getByLabel('Guardé mis códigos de respaldo en un lugar seguro.').check();
    await continuar.click();

    // L5: correo obligatorio.
    await expect(page.getByRole('heading', { name: 'Registra tu correo' })).toBeVisible();
    const correo = page.getByLabel('Correo electrónico');
    await expect(correo).toBeFocused();
    await correo.fill('sin-arroba');
    await page.getByRole('button', { name: 'Guardar y continuar' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Escribe un correo válido, por ejemplo nombre@empresa.com.' })).toBeVisible();
    expect(correos).toBe(0);
    await correo.fill('admin.e2e@flito.test');
    await page.getByRole('button', { name: 'Guardar y continuar' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Ese correo ya está registrado en otra cuenta.' })).toBeVisible();
    await page.getByRole('button', { name: 'Guardar y continuar' }).click();
    await expect(page).toHaveURL(/\/$|\/dashboard/);
    await sinRastroDelDesafio(page);
  });
});

test.describe('Mi perfil — tarjeta «MFA» (P-card, P0-P3)', () => {
  const tarjeta = (page: Page) => page.getByRole('region', { name: 'MFA', exact: true });

  test('error con reintento y luego Inactiva → Activar (contraseña → QR → código → respaldos) → Activa', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    let estado: Record<string, unknown> | null = null;
    await page.route(/\/api\/auth\/mfa$/, (route) => (estado
      ? route.fulfill(json(estado))
      : route.fulfill(json({ error: 'boom interno' }, 500))));
    await page.route('**/api/auth/mfa/vincular', (route) =>
      route.fulfill(json({ otpauthUri: 'otpauth://totp/FLITO:e2e?secret=X', qrDataUrl: QR, clave: CLAVE })));
    await page.route('**/api/auth/mfa/vincular/confirmar', (route) => {
      estado = { estado: 'activo', exigido: false, activadoEn: '2026-12-03T15:00:00.000Z', codigosRespaldoRestantes: 10 };
      return route.fulfill(json({ codigosRespaldo: CODIGOS }));
    });
    await page.goto('/perfil');

    await expect(tarjeta(page).getByText('No pudimos cargar el estado de su MFA.')).toBeVisible();
    await expect(page.getByText('boom interno')).toHaveCount(0);
    estado = { estado: 'inactivo', exigido: false, activadoEn: null, codigosRespaldoRestantes: 0 };
    await tarjeta(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(tarjeta(page).getByText('Inactiva', { exact: true })).toBeVisible();

    estado = null;
    await tarjeta(page).getByRole('button', { name: 'Activar' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Contraseña').fill('Test2026!');
    await modal.getByRole('button', { name: 'Continuar' }).click();
    await expect(modal.getByRole('heading', { name: 'Vincule su app de autenticación' })).toBeVisible();
    await modal.getByLabel('Código de 6 dígitos').fill('333444');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal.getByRole('heading', { name: 'Guarde sus códigos de respaldo' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Cerrar', exact: true })).toBeDisabled();
    await expect(modal.getByRole('button', { name: 'Terminar' })).toBeDisabled();
    await modal.getByLabel('Guardé mis códigos de respaldo en un lugar seguro.').check();
    await modal.getByRole('button', { name: 'Terminar' }).click();

    await expect(page.getByText('El MFA quedó activo.')).toBeVisible();
    await expect(tarjeta(page).getByText('Activa', { exact: true })).toBeVisible();
    await expect(tarjeta(page).getByText(/Le quedan 10 códigos de respaldo/)).toBeVisible();
    await expect(page).toHaveURL(/\/perfil$/);
  });

  test('Activa exigida y con pocos respaldos: con permiso muestra «Desactivar» y el aviso; desactivar con 401 de contraseña NO cierra la sesión', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await page.route(/\/api\/auth\/mfa$/, (route) => route.fulfill(json({
      estado: 'activo', exigido: true, activadoEn: '2026-12-03T15:00:00.000Z', codigosRespaldoRestantes: 2,
    })));
    await page.route('**/api/auth/mfa/desactivar', (route) => route.fulfill(json({ error: 'Contraseña incorrecta.' }, 401)));
    await page.goto('/perfil');

    await expect(tarjeta(page).getByText('Le quedan 2 códigos de respaldo. Vuelva a vincular su app para obtener 10 nuevos.')).toBeVisible();
    await expect(tarjeta(page).getByText('Su administrador pidió el MFA para su cuenta. Use «Volver a vincular» si cambió de celular o de app.')).toBeVisible();
    await expect(tarjeta(page).getByRole('button', { name: 'Volver a vincular' })).toBeVisible();
    // La desactivación propia la decide `perfil.mfa.gestionar`, no `exigido` (al desactivar, el API retira la exigencia).
    await tarjeta(page).getByRole('button', { name: 'Desactivar' }).click();
    const modal = page.getByRole('dialog', { name: 'Desactivar MFA' });
    await modal.getByLabel('Contraseña').fill('mala');
    await modal.getByLabel('Código de 6 dígitos').fill('123456');
    await modal.getByRole('button', { name: 'Desactivar' }).click();
    await expect(modal.getByRole('alert').filter({ hasText: 'La contraseña no es correcta.' })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('auth:end-reason'))).toBeNull();
    await expect(page).toHaveURL(/\/perfil$/);
    expect(await page.evaluate(() => localStorage.getItem('token'))).not.toBeNull();
  });

  test('«Volver a vincular» (rotar): contraseña + código → QR → código → 10 códigos nuevos con «Los guardé» obligatorio', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const cuerpos: Record<string, Record<string, string>> = {};
    await page.route(/\/api\/auth\/mfa$/, (route) => route.fulfill(json({
      estado: 'activo', exigido: false, activadoEn: '2026-12-03T15:00:00.000Z', codigosRespaldoRestantes: 7,
    })));
    await page.route('**/api/auth/mfa/rotar', (route) => {
      cuerpos.rotar = route.request().postDataJSON();
      return route.fulfill(json({ otpauthUri: 'otpauth://totp/FLITO:e2e?secret=X', qrDataUrl: QR, clave: CLAVE }));
    });
    await page.route('**/api/auth/mfa/vincular/confirmar', (route) => {
      cuerpos.confirmar = route.request().postDataJSON();
      return route.fulfill(json({ codigosRespaldo: CODIGOS }));
    });
    await page.goto('/perfil');

    await tarjeta(page).getByRole('button', { name: 'Volver a vincular' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText('Confirme que es usted: escriba su contraseña y el código que muestra su app ahora.')).toBeVisible();
    await modal.getByLabel('Contraseña').fill('Test2026!');
    await modal.getByLabel('Código de 6 dígitos').fill('111 222');
    await modal.getByRole('button', { name: 'Continuar' }).click();
    await expect(modal.getByRole('heading', { name: 'Vincule su app de autenticación' })).toBeVisible();
    expect(cuerpos.rotar).toEqual({ password: 'Test2026!', codigo: '111222' });

    await modal.getByLabel('Código de 6 dígitos').fill('333444');
    await modal.getByRole('button', { name: 'Confirmar' }).click();
    await expect(modal.getByRole('heading', { name: 'Guarde sus códigos de respaldo' })).toBeVisible();
    expect(cuerpos.confirmar).toEqual({ codigo: '333444' });
    for (const codigo of CODIGOS) await expect(modal.getByText(codigo, { exact: true })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Terminar' })).toBeDisabled();
    await modal.getByLabel('Guardé mis códigos de respaldo en un lugar seguro.').check();
    await modal.getByRole('button', { name: 'Terminar' }).click();

    await expect(page.getByText('Su app quedó vinculada de nuevo. Los códigos de respaldo anteriores ya no sirven.')).toBeVisible();
    await expect(modal).toHaveCount(0);
  });

  test('sin «Gestionar mi MFA» (`perfil.mfa.gestionar`): solo lectura — chip y nota, sin botones ni modales', async ({ page }) => {
    await loginAs(page, ADMIN_USER, { funciones: FUNCIONES_POR_ROL.admin.filter((f) => f !== 'perfil.mfa.gestionar') });
    let estado: Record<string, unknown> = { estado: 'activo', exigido: false, activadoEn: '2026-12-03T15:00:00.000Z', codigosRespaldoRestantes: 2 };
    await page.route(/\/api\/auth\/mfa$/, (route) => route.fulfill(json(estado)));
    const mutaciones: string[] = [];
    await page.route(/\/api\/auth\/mfa\/.+/, (route) => { mutaciones.push(route.request().url()); return route.fulfill(json({}, 403)); });
    await page.goto('/perfil');

    // Activa: estado visible, sin «Volver a vincular» ni «Desactivar» (ni el consejo de volver a vincular).
    await expect(tarjeta(page).getByText('Activa', { exact: true })).toBeVisible();
    await expect(tarjeta(page).getByText('Su administrador gestiona el MFA de su cuenta.')).toBeVisible();
    await expect(tarjeta(page).getByText('Le quedan 2 códigos de respaldo. Si necesita más, pida a su administrador que resetee su MFA.', { exact: true })).toBeVisible();
    await expect(tarjeta(page).getByRole('button')).toHaveCount(0);

    // Inactiva y Por vincular: tampoco «Activar» ni «Vincular ahora».
    estado = { estado: 'inactivo', exigido: false, activadoEn: null, codigosRespaldoRestantes: 0 };
    await page.reload();
    await expect(tarjeta(page).getByText('Inactiva', { exact: true })).toBeVisible();
    await expect(tarjeta(page).getByRole('button')).toHaveCount(0);
    estado = { estado: 'pendiente', exigido: true, activadoEn: null, codigosRespaldoRestantes: 0 };
    await page.reload();
    await expect(tarjeta(page).getByText('Por vincular', { exact: true })).toBeVisible();
    await expect(tarjeta(page).getByText('Su administrador lo activó. Se le pedirá vincular su app en su próximo ingreso.')).toBeVisible();
    await expect(tarjeta(page).getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(mutaciones).toEqual([]);
  });
});
