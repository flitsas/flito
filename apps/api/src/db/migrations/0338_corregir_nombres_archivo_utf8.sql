-- 0338_corregir_nombres_archivo_utf8.sql
-- Bug #14908 (Épica #14783) — nombres de archivo con mojibake («LiquidaciÃ³n», «VehÃ­culos»).
-- Causa: multer 2.x decodificaba el `filename` del multipart como latin1 (`defParamCharset` por defecto) y el
--   `originalname` corrupto se persistía. La raíz la corrige `apps/api/src/shared/archivos/multer-utf8.ts`; este
--   archivo repara lo ya guardado en las columnas de módulos FLITO que reciben el nombre subido por el usuario:
--     - flito_soportes.nombre_archivo                       (todos los soportes FLITO)
--     - flito_tramite_historial.valor_anterior / valor_nuevo, solo `campo LIKE 'soporte:%'` (copia del nombre)
--     - flito_soat_incompletas.factura_nombre_archivo         (factura al completar un SOAT incompleto)
--   Fuera: tablas legacy (tramites_documentos, laft, pesv, flota): no son del alcance FLITO del Bug.
-- Autor: equipo FLITO. Sin PII: solo nombres de archivo.
--
-- Reglas de este archivo:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo.
--   - Solo filas con 'Ã' (U+00C3) o 'Â' (U+00C2), los primeros caracteres del mojibake latin1 de una tilde/ñ en UTF-8.
--   - Se reescribe con convert_from(convert_to(v, 'LATIN1'), 'UTF8') SOLO si re-codifica válido: un valor con
--     caracteres fuera de latin1, o cuyos bytes no son UTF-8 válido (un nombre legítimo con «Ã»), lanza excepción y
--     se deja igual (fila a fila, sin abortar).
--   - Idempotente: tras la 1.ª pasada las filas corregidas ya no tienen 'Ã'/'Â'; las que quedan no re-codifican y
--     no cambian. La 2.ª pasada reporta 0 en todo.

DO $utf8_0338$
DECLARE
  objetivo record;
  fila record;
  nuevo text;
  n integer;
BEGIN
  FOR objetivo IN
    SELECT * FROM (VALUES
      ('flito_soportes',           'nombre_archivo',          'TRUE'),
      ('flito_tramite_historial',  'valor_anterior',          $f$campo LIKE 'soporte:%'$f$),
      ('flito_tramite_historial',  'valor_nuevo',             $f$campo LIKE 'soporte:%'$f$),
      ('flito_soat_incompletas',   'factura_nombre_archivo',  'TRUE')
    ) AS t(tabla, columna, filtro)
  LOOP
    n := 0;
    FOR fila IN EXECUTE format(
      'SELECT id, %1$I AS v FROM %2$I WHERE (strpos(%1$I, chr(195)) > 0 OR strpos(%1$I, chr(194)) > 0) AND %3$s',
      objetivo.columna, objetivo.tabla, objetivo.filtro)
    LOOP
      BEGIN
        nuevo := convert_from(convert_to(fila.v, 'LATIN1'), 'UTF8');
      EXCEPTION WHEN OTHERS THEN
        CONTINUE; -- no re-codifica: no es mojibake demostrable, se deja igual
      END;
      IF nuevo IS DISTINCT FROM fila.v THEN
        EXECUTE format('UPDATE %1$I SET %2$I = $1 WHERE id = $2', objetivo.tabla, objetivo.columna) USING nuevo, fila.id;
        n := n + 1;
      END IF;
    END LOOP;
    RAISE NOTICE '0338 %.%: % filas corregidas', objetivo.tabla, objetivo.columna, n;
  END LOOP;
END
$utf8_0338$;
