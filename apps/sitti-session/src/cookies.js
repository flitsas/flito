import { URL } from 'node:url';

/** Cookies de sesión SharePoint que el conector productivo exige (PoC FlitSittiDriveSync). */
export const REQUIRED_SP_COOKIE_NAMES = new Set(['FedAuth', 'rtFa', 'SPOIDCRL']);

/**
 * @param {import('playwright').BrowserContext} context
 * @param {string} siteUrl
 */
export async function hasValidSharepointCookies(context, siteUrl) {
  let origin;
  try {
    const u = new URL(siteUrl);
    origin = `${u.protocol}//${u.host}`;
  } catch {
    return false;
  }
  const cookies = await context.cookies(origin);
  const names = new Set(cookies.map((c) => c.name));
  for (const n of REQUIRED_SP_COOKIE_NAMES) {
    if (names.has(n)) return true;
  }
  // PoC: basta con intersección no vacía de FedAuth/rtFa/SPOIDCRL
  for (const n of names) {
    if (REQUIRED_SP_COOKIE_NAMES.has(n)) return true;
  }
  return false;
}

export function isSharepointHost(urlStr) {
  try {
    const host = (new URL(urlStr).hostname || '').toLowerCase();
    return host.includes('sharepoint.com') && !host.includes('login.microsoftonline.com');
  } catch {
    return false;
  }
}
