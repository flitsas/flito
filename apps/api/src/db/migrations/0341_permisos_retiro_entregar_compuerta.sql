-- 0341_permisos_retiro_entregar_compuerta.sql
-- Épica #14782 (ADR-0057) — Retiro de «Entregar trámites» y de lo que quedara de la compuerta: FLITO ya no marca
-- Entregado (lo aplica FLIT 2 con el lote). Diseño docs/diseno/epica-14782-lote-entregado-flit2.md §3.
-- Autor: equipo FLITO (backend-agent).
--
-- Molde: la 0243 (HU #13631, retiro de `sync.sync.lanzar`): solo DELETE, de las tres tablas. Va DESPUÉS de la 0340,
-- que ya calcó «Entregar» a «Generar/Ver lotes para FLIT 2» (roles y usuarios). Defensivo: también las operaciones y
-- la página de la compuerta, por si algún ambiente conservara una fila que la 0233 no borró (no-op si no).
-- Idempotente: la 2.ª pasada no encuentra nada que borrar. Sin BEGIN/COMMIT (lo pone el runner). Sin PII.

DELETE FROM permisos_usuario_funcion WHERE funcion_codigo IN ('accion.tramites.entregar', 'tramites.tramite.entregar',
  'compuerta.cola.ver', 'compuerta.tramite.ver', 'compuerta.tramite.entregar', 'pagina.flito_compuerta');
DELETE FROM permisos_rol_funcion WHERE funcion_codigo IN ('accion.tramites.entregar', 'tramites.tramite.entregar',
  'compuerta.cola.ver', 'compuerta.tramite.ver', 'compuerta.tramite.entregar', 'pagina.flito_compuerta');
DELETE FROM permisos_funciones WHERE codigo IN ('accion.tramites.entregar', 'tramites.tramite.entregar',
  'compuerta.cola.ver', 'compuerta.tramite.ver', 'compuerta.tramite.entregar', 'pagina.flito_compuerta');

DO $resumen_0341$
BEGIN
  IF EXISTS (SELECT 1 FROM permisos_funciones WHERE codigo IN ('accion.tramites.entregar', 'pagina.flito_compuerta'))
     OR EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE funcion_codigo = 'accion.tramites.entregar')
     OR EXISTS (SELECT 1 FROM permisos_usuario_funcion WHERE funcion_codigo = 'accion.tramites.entregar') THEN
    RAISE EXCEPTION '0341: «Entregar trámites» o la compuerta siguen en el catálogo o en la matriz';
  END IF;
END $resumen_0341$;
