/**
 * Verificación de acceso real a la carpeta antes de dar la sesión por buena (Épica #15156).
 * Estar en `sharepoint.com` con cookies no basta: la página de denegado también las tiene.
 */

/** La consulta debe ir al mismo host que el login (es a donde viajan las cookies) y por https. */
export function assertVerifyUrl(verifyUrl, loginUrl) {
  let ok = false;
  try {
    const v = new URL(verifyUrl);
    ok = v.protocol === 'https:' && v.host === new URL(loginUrl).host;
  } catch { /* URL mal formada */ }
  if (!ok) {
    const err = new Error('verifyUrl inválida');
    err.code = 'VALIDATION';
    throw err;
  }
}

export function isAccessDeniedPage(urlStr) {
  try {
    return new URL(urlStr).pathname.toLowerCase().endsWith('/accessdenied.aspx');
  } catch {
    return false;
  }
}

/** Status HTTP de la consulta con las cookies del navegador; `null` si no hubo respuesta. */
export async function probeFolderStatus(context, verifyUrl) {
  try {
    const res = await context.request.get(verifyUrl, {
      headers: { accept: 'application/json' },
      maxRedirects: 0,
      timeout: 15_000,
    });
    const status = res.status();
    await res.dispose();
    return status;
  } catch {
    return null;
  }
}

/** Quita query y fragmento de cualquier URL dentro de un texto que va al log. */
export function redactUrls(text) {
  return typeof text === 'string'
    ? text.replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g, '$1')
    : text;
}
