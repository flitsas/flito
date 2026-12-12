import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER, PROVEEDOR_USER } from '../helpers/auth';

// USR-8: E2E del módulo Usuarios. Verifica el cierre del Sprint USR:
// auditor asignable (USR-2/3), permisos no se recortan al editar (USR-4) y un
// usuario restringido no accede a páginas fuera de su permiso (modelo unificado).
// La API se mockea con page.route (no requiere backend real).
//
// Las filas llevan `flitoProveedorSoatId` y `organismosCodigos` desde la HU #12053: el contrato dice
// que el segundo es SIEMPRE un array —`[]` para los once roles que no son gestor—, y un fixture que
// se los saltara estaría probando una respuesta que la API no devuelve.

const json = (body: unknown, status = 200) => ({
  status, contentType: 'application/json', body: JSON.stringify(body),
});

test.describe('Usuarios — gestión y permisos', () => {
  test.beforeEach(async ({ page }) => {
    const F = (codigo: string, nombreNegocio: string) => ({ codigo, nombreNegocio, descripcion: null, tipo: 'pagina' });
    await page.route(/\/api\/permisos\/funciones$/, (route) => route.fulfill(json({
      grupos: [
        { modulo: 'usuarios', funciones: [F('pagina.users', 'Entrar a Usuarios'), F('pagina.rndc', 'RNDC y manifiestos')] },
        { modulo: 'general', funciones: [F('pagina.dashboard', 'Entrar al tablero')] },
      ],
    })));
    await page.route(/\/api\/permisos\/roles\/[^/]+\/funciones$/, (route) => {
      const codigo = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-2) ?? '');
      const cuadros: Record<string, string[]> = {
        compliance: ['pagina.users', 'pagina.dashboard'],
        auditor: ['pagina.dashboard'],
        admin: ['pagina.users', 'pagina.dashboard', 'pagina.rndc'],
        proveedor: ['pagina.dashboard'],
      };
      return route.fulfill(json({ codigo, funciones: cuadros[codigo] ?? ['pagina.dashboard'] }));
    });
  });

  test('admin crea usuario con rol auditor → aparece en el listado', async ({ page }) => {
    const users: any[] = [
      { id: 1, username: 'admin', name: 'Admin', email: null, role: 'admin', active: true, allowedPages: [], funciones: [], flitoProveedorSoatId: null, organismosCodigos: [], createdAt: new Date().toISOString() },
    ];

    await page.route('**/api/users', async (route) => {
      const req = route.request();
      if (req.method() === 'POST') {
        const b = req.postDataJSON();
        const created = { id: 99, username: b.username, name: b.name, email: b.email ?? null, role: b.role, active: true, allowedPages: [], funciones: b.funciones ?? [], flitoProveedorSoatId: null, organismosCodigos: [], createdAt: new Date().toISOString() };
        users.push(created);
        return route.fulfill(json(created, 201));
      }
      return route.fulfill(json(users)); // GET listado (incluye los creados)
    });

    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    await page.getByRole('button', { name: /nuevo usuario/i }).click();
    await page.getByLabel('Username (login)').fill('auditor_e2e');
    await page.getByLabel('Nombre completo').fill('Auditor E2E');
    await page.getByLabel('Email').fill('auditor.e2e@flito.test');
    await page.getByLabel('Contraseña').fill('Aa1!aaaa');
    await page.getByLabel('Rol base').selectOption('auditor');
    await page.getByRole('button', { name: /crear usuario/i }).click();

    // Tras crear, la página recarga el listado → debe aparecer la fila del auditor.
    //
    // El aserto del ROL va acotado a la tabla desde la HU #12172: el filtro por rol pone las doce
    // etiquetas en un `<option>`, así que `getByText('Auditor (revisor fiscal)')` a secas pasó a
    // resolver DOS elementos —la opción y la celda— y el caso caía por violación de modo estricto.
    // Ese, y solo ese, es el motivo de `getByRole('table')`: desambigua el locator sin aflojar la
    // aserción, que sigue siendo «la fila está en el listado».
    //
    // Lo que NO es motivo, para que nadie lo vuelva a escribir: la opción del desplegable no podía
    // dar el aserto por bueno. Playwright considera `hidden` un `<option>` dentro de un `<select>`
    // cerrado, así que el locator sin acotar fallaba con «Expected: visible / Received: hidden»
    // —comprobado con sonda— y jamás se habría satisfecho sin que el usuario se creara.
    await expect(page.getByRole('table').getByText('auditor_e2e')).toBeVisible();
    await expect(page.getByRole('table').getByText('Auditor (revisor fiscal)')).toBeVisible();
  });

  test('editar usuario conserva/añade funciones (HU #12087)', async ({ page }) => {
    const compliance = {
      id: 2, username: 'cumplimiento', name: 'Cumplimiento', email: 'cumplimiento@flito.test', role: 'compliance', active: true,
      allowedPages: [] as string[], funciones: [] as { codigo: string; efecto: string }[],
      flitoProveedorSoatId: null, organismosCodigos: [] as string[], createdAt: new Date().toISOString(),
    };

    await page.route('**/api/users', async (route) => {
      if (route.request().method() === 'GET') return route.fulfill(json([compliance]));
      return route.fulfill(json({}, 405));
    });

    let patchBody: any = null;
    await page.route('**/api/users/2', async (route) => {
      if (route.request().method() === 'PATCH') {
        patchBody = route.request().postDataJSON();
        return route.fulfill(json({ ...compliance, funciones: patchBody.funciones ?? [] }));
      }
      return route.fulfill(json({}, 405));
    });

    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    await page.getByRole('button', { name: /^editar /i }).first().click();
    await page.getByRole('button', { name: /^Usuarios/i }).first().click();
    await page.getByRole('checkbox', { name: /RNDC y manifiestos/i }).check();
    await page.getByRole('button', { name: /guardar cambios/i }).click();

    await expect.poll(() => patchBody, { timeout: 5000 }).not.toBeNull();
    expect(patchBody.funciones).toEqual(expect.arrayContaining([
      { codigo: 'pagina.rndc', efecto: 'conceder' },
    ]));
    expect(patchBody.allowedPages).toBeUndefined();
  });

  test('usuario restringido no accede a /users (NoAccess) pero sí a páginas permitidas', async ({ page }) => {
    // Catch-all para que las páginas permitidas no fallen por API real ausente.
    await page.route('**/api/**', async (route) => {
      if (route.request().url().includes('/auth/me')) return route.continue();
      return route.fulfill(json([]));
    });

    await loginAs(page, PROVEEDOR_USER); // role proveedor, allowedPages vehicles+soat

    await page.goto('/users');
    await expect(page.getByRole('heading', { name: /no tienes acceso a usuarios/i })).toBeVisible();

    await page.goto('/soat'); // permitido (default del rol proveedor)
    await expect(page.getByRole('heading', { name: /no tienes acceso/i })).toHaveCount(0);
  });
});

// ── Épica #14706: correo obligatorio y MFA desde Usuarios ─────────────────────

const filaUsuario = (over: Record<string, unknown>) => ({
  id: 2, username: 'jperez', name: 'Juan Pérez', email: 'j@flito.test', role: 'compliance', active: true,
  allowedPages: [], funciones: [], flitoProveedorSoatId: null, organismosCodigos: [], createdAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null, mfa: { estado: 'inactivo', exigido: false }, ...over,
});

/** Alternativa A (UX `usuarios-acciones-fila.md`): el MFA se abre desde el ⋮ de la fila, ítem «Gestionar MFA». */
const abrirMfa = async (zona: Page | Locator, nombre: string) => {
  await zona.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await zona.page().getByRole('menuitem', { name: 'Gestionar MFA' }).click();
};

test.describe('Usuarios — Épica #14706 (correo obligatorio y MFA)', () => {
  test('alta: sin correo o con formato inválido → error en línea y NO sale el POST; 409 de correo → error en línea', async ({ page }) => {
    const posts: unknown[] = [];
    await page.route('**/api/users', async (route) => {
      if (route.request().method() === 'POST') {
        posts.push(route.request().postDataJSON());
        return route.fulfill(json({ error: 'Email ya registrado. Si corresponde a un usuario dado de baja, use reactivar.' }, 409));
      }
      return route.fulfill(json([filaUsuario({ id: 1, username: 'admin', name: 'Admin', role: 'admin' })]));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');
    await page.getByRole('button', { name: /nuevo usuario/i }).click();
    await page.getByLabel('Username (login)').fill('nuevo_e2e');
    await page.getByLabel('Nombre completo').fill('Nuevo E2E');
    await page.getByLabel('Contraseña').fill('Aa1!aaaa');
    const email = page.getByLabel('Email');

    await page.getByRole('button', { name: /crear usuario/i }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Escriba el correo del usuario.' })).toBeVisible();
    await expect(email).toBeFocused();
    await expect(email).toHaveAttribute('aria-invalid', 'true');

    await email.fill('sin-arroba');
    await page.getByRole('button', { name: /crear usuario/i }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Escriba un correo válido, por ejemplo nombre@empresa.com.' })).toBeVisible();
    expect(posts).toHaveLength(0);

    await email.fill('ya.existe@flito.test');
    await page.getByRole('button', { name: /crear usuario/i }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Ese correo ya está registrado en otro usuario.' })).toBeVisible();
    await expect(page.getByText('use reactivar')).toHaveCount(0);
    expect(posts).toHaveLength(1);
    expect((posts[0] as { email: string }).email).toBe('ya.existe@flito.test');
  });

  test('editar un usuario sin correo no se guarda hasta ponerle uno', async ({ page }) => {
    const sinCorreo = filaUsuario({ email: null });
    let patch: Record<string, unknown> | null = null;
    await page.route('**/api/users', (route) => route.fulfill(json([sinCorreo])));
    await page.route('**/api/users/2', async (route) => {
      patch = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill(json({ ...sinCorreo, ...patch }));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');
    await page.getByRole('button', { name: /^editar /i }).first().click();
    await expect(page.getByText('Este usuario no tiene correo. Es obligatorio para guardar.')).toBeVisible();
    await page.getByRole('button', { name: /guardar cambios/i }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Escriba el correo del usuario.' })).toBeVisible();
    expect(patch).toBeNull();

    await page.getByLabel('Email').fill('juan.perez@flito.test');
    await page.getByRole('button', { name: /guardar cambios/i }).click();
    await expect.poll(() => patch, { timeout: 5000 }).not.toBeNull();
    expect(patch).toEqual({ email: 'juan.perez@flito.test' });
  });

  test('columna «MFA» y «Resetear» con confirmación (A1 → A2) → POST restablecer y la fila se actualiza', async ({ page }) => {
    let fila = filaUsuario({ mfa: { estado: 'activo', exigido: false } });
    let reseteos = 0;
    await page.route('**/api/users', (route) => route.fulfill(json([filaUsuario({ id: 1, username: 'admin', name: 'Admin', role: 'admin' }), fila])));
    await page.route('**/api/users/2/mfa/restablecer', async (route) => {
      reseteos += 1;
      fila = filaUsuario({ mfa: { estado: 'inactivo', exigido: false } });
      return route.fulfill(json({ ok: true }));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    const tabla = page.getByRole('table');
    await expect(tabla.getByRole('columnheader', { name: 'MFA', exact: true })).toBeVisible();
    const filaJuan = tabla.getByRole('row', { name: /jperez/ });
    await expect(filaJuan.getByText('Activa', { exact: true })).toBeVisible();
    // Alternativa A (2026-12-11): solo «Editar» (secundario) y el ⋮; Contraseña y MFA viven en el menú.
    await expect(filaJuan.getByRole('button', { name: 'Editar jperez', exact: true })).toHaveAttribute('data-variante', 'secundario');
    await expect(filaJuan.getByRole('button', { name: 'Acciones de Juan Pérez' })).toHaveAttribute('aria-haspopup', 'menu');
    await expect(filaJuan.getByRole('button', { name: /contraseña|^MFA/i })).toHaveCount(0);

    await abrirMfa(filaJuan, 'Juan Pérez');
    const modal = page.getByRole('dialog', { name: 'MFA de Juan Pérez' });
    await modal.getByRole('button', { name: 'Resetear…' }).click();
    await expect(modal.getByText('Se cierran todas sus sesiones abiertas.')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Volver' })).toBeFocused();
    expect(reseteos).toBe(0);
    await modal.getByRole('button', { name: 'Resetear MFA' }).click();

    await expect(page.getByText('MFA reseteado.')).toBeVisible();
    await expect(modal).toHaveCount(0);
    expect(reseteos).toBe(1);
    await expect(filaJuan.getByText('Inactiva', { exact: true })).toBeVisible();
  });

  test('«Activar» exige vincular (PUT exigencia true); la fila propia tiene las acciones deshabilitadas con motivo', async ({ page }) => {
    let exigencia: unknown = null;
    await page.route('**/api/users', (route) => route.fulfill(json([
      filaUsuario({ id: 1, username: 'admin', name: 'Admin', role: 'admin', mfa: { estado: 'activo', exigido: false } }),
      filaUsuario({}),
    ])));
    await page.route('**/api/users/2/mfa/exigencia', async (route) => {
      exigencia = route.request().postDataJSON();
      return route.fulfill(json({ ok: true, exigido: true }));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    const tabla = page.getByRole('table');
    await abrirMfa(tabla, 'Admin');
    const propio = page.getByRole('dialog', { name: 'MFA de Admin' });
    await expect(propio.getByText('Gestione su propio MFA desde Mi perfil.')).toBeVisible();
    await expect(propio.getByRole('button', { name: 'Resetear…' })).toBeDisabled();
    await propio.getByRole('button', { name: 'Cerrar', exact: true }).last().click();

    await abrirMfa(tabla, 'Juan Pérez');
    const modal = page.getByRole('dialog', { name: 'MFA de Juan Pérez' });
    await expect(modal.getByText('Usted no verá su código QR.')).toBeVisible();
    await modal.getByRole('button', { name: 'Activar', exact: true }).click();
    await expect.poll(() => exigencia).toEqual({ exigido: true });
    await expect(page.getByText('MFA activado. Juan Pérez vinculará su app en su próximo ingreso.')).toBeVisible();
  });

  test('«Desactivar» (A1 → A2) → POST desactivar, sin cerrar sesiones; 400 de correo al editar → error en línea', async ({ page }) => {
    let fila = filaUsuario({ mfa: { estado: 'activo', exigido: true } });
    const llamadas: string[] = [];
    await page.route('**/api/users', (route) => route.fulfill(json([filaUsuario({ id: 1, username: 'admin', name: 'Admin', role: 'admin' }), fila])));
    await page.route(/\/api\/users\/2\/mfa\/(desactivar|restablecer|exigencia)$/, async (route) => {
      llamadas.push(new URL(route.request().url()).pathname);
      fila = filaUsuario({ mfa: { estado: 'inactivo', exigido: false } });
      return route.fulfill(json({ ok: true }));
    });
    await page.route('**/api/users/2', (route) =>
      route.fulfill(json({ error: 'El usuario no tiene un correo válido. Ingresa uno para guardar los cambios.' }, 400)));
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    const filaJuan = page.getByRole('table').getByRole('row', { name: /jperez/ });
    await abrirMfa(filaJuan, 'Juan Pérez');
    const modal = page.getByRole('dialog', { name: 'MFA de Juan Pérez' });
    await modal.getByRole('button', { name: 'Desactivar…' }).click();
    await expect(modal.getByText('Entrará solo con usuario y contraseña.')).toBeVisible();
    await expect(modal.getByText('Se cierran todas sus sesiones abiertas.')).toHaveCount(0);
    await modal.getByRole('button', { name: 'Desactivar MFA' }).click();
    await expect(page.getByText('MFA desactivado.')).toBeVisible();
    expect(llamadas).toEqual(['/api/users/2/mfa/desactivar']);
    await expect(filaJuan.getByText('Inactiva', { exact: true })).toBeVisible();

    await filaJuan.getByRole('button', { name: /^editar /i }).click();
    await page.getByLabel('Nombre completo').fill('Juan P.');
    await page.getByRole('button', { name: /guardar cambios/i }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Escriba un correo válido, por ejemplo nombre@empresa.com.' })).toBeVisible();
    await expect(page.getByText('Ingresa uno para guardar')).toHaveCount(0);
  });
  test('«Cancelar activación» (exigida y sin vincular) → PUT exigencia false y la fila vuelve a «Inactiva»', async ({ page }) => {
    let fila = filaUsuario({ mfa: { estado: 'pendiente', exigido: true } });
    const llamadas: { ruta: string; metodo: string; cuerpo: unknown }[] = [];
    await page.route('**/api/users', (route) => route.fulfill(json([filaUsuario({ id: 1, username: 'admin', name: 'Admin', role: 'admin' }), fila])));
    await page.route(/\/api\/users\/2\/mfa\/(desactivar|restablecer|exigencia)$/, async (route) => {
      const req = route.request();
      llamadas.push({ ruta: new URL(req.url()).pathname, metodo: req.method(), cuerpo: req.postDataJSON() });
      fila = filaUsuario({ mfa: { estado: 'inactivo', exigido: false } });
      return route.fulfill(json({ ok: true, exigido: false }));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    const filaJuan = page.getByRole('table').getByRole('row', { name: /jperez/ });
    await expect(filaJuan.getByText('Por vincular', { exact: true })).toBeVisible();
    await abrirMfa(filaJuan, 'Juan Pérez');
    const modal = page.getByRole('dialog', { name: 'MFA de Juan Pérez' });
    await expect(modal.getByText('Juan Pérez vinculará su app en su próximo ingreso.')).toBeVisible();
    await modal.getByRole('button', { name: 'Cancelar activación' }).click();

    await expect(page.getByText('Activación cancelada.')).toBeVisible();
    expect(llamadas).toEqual([{ ruta: '/api/users/2/mfa/exigencia', metodo: 'PUT', cuerpo: { exigido: false } }]);
    await expect(filaJuan.getByText('Inactiva', { exact: true })).toBeVisible();
  });

  test('editar con un correo ya usado (409) → error en línea en «Email», sin toast con el texto del API', async ({ page }) => {
    let patches = 0;
    await page.route('**/api/users', (route) => route.fulfill(json([filaUsuario({})])));
    await page.route('**/api/users/2', (route) => {
      patches += 1;
      return route.fulfill(json({ error: 'Email ya registrado por otro usuario (uq_users_email_lower)' }, 409));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    await page.getByRole('table').getByRole('row', { name: /jperez/ }).getByRole('button', { name: /^editar /i }).click();
    const email = page.getByLabel('Email');
    await email.fill('otra.persona@flito.test');
    await page.getByRole('button', { name: /guardar cambios/i }).click();

    await expect(page.getByRole('alert').filter({ hasText: 'Ese correo ya está registrado en otro usuario.' })).toBeVisible();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(patches).toBe(1);
    await expect(page.getByText(/Email ya registrado|uq_users_email_lower/)).toHaveCount(0);
    await expect(email).toHaveValue('otra.persona@flito.test');
  });
});
