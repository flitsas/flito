// Exenciones aprobadas del gate SCA — fuente de verdad ÚNICA.
//
// La consumen dos scripts y por eso vive aparte: scripts/dependency-audit.mjs (deja pasar el
// advisory) y scripts/check-exemptions.mjs (falla si una entrada ya no aparece en el audit). Si cada
// uno tuviera su copia, la guarda podría quedar comprobando una lista que no es la que se aplica.
//
// Formato: URL del advisory → motivo con referencia. Una entrada por advisory, nunca por paquete.
// Una excepción sólo es válida si está aprobada por el Líder Técnico y documentada en su PR.
//
// Retirar cada entrada en cuanto el paquete se actualice y el advisory desaparezca del audit. Eso ya
// no depende de que alguien se acuerde: `npm run check:exemptions` pone el CI en rojo si una entrada
// deja de corresponder a un advisory real.
// Retirada en la HU #11289 (2026-08-25): GHSA-wgrm-67xf-hhpq (CVE-2024-4367, CVSS 8.8) sobre
// pdfjs-dist <=4.1.392. Dejó de necesitar exención porque el paquete subió a 6.2.108, que es el fix
// upstream: el advisory ya no aparece en el audit. La mitigación por configuración que la sostenía
// —`isEvalSupported: false` en los 5 getDocument()— se retiró en la misma HU: esa opción NO EXISTE
// en v6 y el gate que la vigilaba habría seguido en verde sobre una opción que la librería ya no
// lee. El suelo de navegador que impone el salto está en `docs/adr/ADR-0007`.
// Retirada (2026-11-03): GHSA-86w9-cpqp-85rv sobre node-forge <=1.4.0. Dejó de necesitar exención
// porque node-forge subió a 1.4.2, que es el fix upstream: el advisory ya no aparece en el audit.
export const EXEMPTIONS = new Map([
  // Aprobada por el Líder Técnico (David Chica) el 2026-10-30. `decode-uri-component` ≤0.5.0
  // llega vía minio → query-string (GHSA-qr28-fpjm-wq7f, DoS por percent-encoding). El bump
  // limpio a 0.5.1 no entra con overrides npm (query-string pide ^0.2.2); `npm audit fix --force`
  // bajaría minio a 7.1.3 (breaking). FLITO usa MinIO con URLs/control interno, no decodifica
  // entrada pública con ese paquete. Retirar cuando minio/query-string suban el fix.
  ['https://github.com/advisories/GHSA-qr28-fpjm-wq7f',
    'decode-uri-component (vía minio→query-string): DoS por percent-encoding; FLITO no expone ese decoder a entrada pública. Sin bump no-breaking de minio (2026-10-30).'],
  // Aprobada por el Líder Técnico (David Chica) el 2026-12-01, TEMPORAL. `react-router` 6.30.4 (vía
  // react-router-dom ^6.26.0 de apps/web): ReDoS polinómico en matchPath/matchRoutes con barras
  // finales (GHSA-x8j4-g9rr-8j87, high, afecta >=6.0.0 <7.18.3). No hay parche en la rama 6.x: el
  // único fix es React Router >=7.18.3, un salto de versión mayor que va en su propia HU. Riesgo
  // acotado: apps/web usa el router declarativo (<BrowserRouter>, App.tsx) sin SSR ni data router,
  // así que el emparejamiento solo corre EN EL NAVEGADOR sobre la URL de la propia pestaña. El peor
  // caso es que un enlace manipulado congele la pestaña de quien lo abre; el API no ejecuta ese
  // código. Retirar al migrar a React Router >=7.18.3.
  ['https://github.com/advisories/GHSA-x8j4-g9rr-8j87',
    'react-router 6.x: ReDoS en matchPath/matchRoutes; solo corre en el navegador (router declarativo, sin SSR): el peor caso congela la pestaña propia. Sin parche en 6.x; fix = migrar a >=7.18.3 en HU aparte (2026-12-01).'],
]);
