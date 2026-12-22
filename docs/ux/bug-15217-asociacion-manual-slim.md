# UX slim: Comprobantes, resolver pendientes desde la tabla

**Work item:** Bug **#15217**, segundo PR (UI). **Estado:** aprobado por David el 2026-12-22 sobre el prototipo.
**Prototipo:** `https://claude.ai/artifact/3v3e7dcrMGzsoDg1o6SKbo` (privado, datos inventados). Fuente de referencia en
`docs/ux/maquetas/bug-15217-asociacion-manual/`: `Fila.tsx` (fila y diálogo de descarte), `Revision.tsx` (modal continuo),
`logica.ts` (cuándo se sugiere, se aplica o se pide motivo). Es maqueta: no se importa desde la app.

**Pantalla:** `apps/web/src/pages/FlitoComprobantes.tsx`. **Qué vino a hacer:** resolver lo que FLITO no pudo aplicar solo.
**Qué se ve primero:** el documento y qué le falta. Tratamiento: **tú**, como el resto de la pantalla.

## Tabla

Seis columnas más la casilla (antes ocho). La fila basta para resolver; el detalle es opcional.

| Columna | Pendientes | Aplicados, Descartados y Todos |
|---|---|---|
| Documento | Nombre (abre el detalle). Debajo: tipo, «Sin pago», páginas, «Por correo» | Igual |
| Qué falta / Estado | El problema y una frase con el siguiente paso. **Sin** etiqueta naranja | Etiqueta de estado y su detalle; el rótulo pasa a «Estado» |
| Placa y trámite | Campo de placa o ID FLIT; trámite encontrado, sugerencias, selector si hay dos | Placa, ID FLIT, «Ver trámite» |
| Concepto | Selector; «¿Es derecho de tránsito?» si el documento parece otro | Texto; «Parece: X» si se puede reclasificar |
| Valor | A la derecha, cifras tabulares | Igual |
| Acciones | «Aplicar» solo si ya hay trámite, y ⋮ | «Ver detalle» |

- ⋮ (`MenuFila`): **Ver detalle**, **Releer**, **Descartar** (peligro; diálogo con tres motivos rápidos u otro texto).
- «Releer» aparece además en la fila cuando no hay placa ni sugerencia.
- Fila que espera a su trámite: placa y concepto en texto, «Se reintenta solo N días más», ⋮ sin «Releer».
- `BarraAccion` sobre la tabla: «N comprobantes necesitan tu ayuda. Otros M esperan…» + «Revisar uno tras otro».
- El remitente del correo sale de la lista y queda en el detalle.

## Motivo

Se pide en la fila, bajo «Qué falta», **solo** al pulsar «Aplicar» y solo si: la placa elegida contradice dos lecturas
iguales, se cambia un concepto o dato leído con seguridad, o es una liquidación sin sello (P3). Mínimo 5 caracteres; Enter
aplica. Mientras falta, la fila dice «Falta el motivo». En los demás casos no se pide.

## Detalle (modal)

Se abre desde el nombre, ⋮ o «Revisar uno tras otro». Al resolver pasa al siguiente y dice cuántos quedan. Teclado: Enter
aplica, Alt+S salta, Alt+R relee.

## Medidas

Campos de 40 px y texto esencial a 14 px. Medido en el prototipo: sin desborde a 1024, 1280, 1366 y 1600; tarjetas por debajo
de 1024 (768, 390 y 375). Claro y oscuro. En tarjetas, el encabezado de carga (`th` de grupo) debe ocupar la fila entera: hoy
`kit-responsive.css` solo lo hace con un `td` único y entre 640 y 1023 px gasta media rejilla.
