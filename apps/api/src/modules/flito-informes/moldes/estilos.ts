// Épica #14911 (ADR-0061, PR b) — CSS del molde del informe (A4, impresión). Sin fuentes remotas ni `@import`: el
// render aborta toda petición de red. Fuentes del sistema de la imagen (Liberation, que trae `--with-deps`).
export const ESTILOS_INFORME = `
@page { size: A4; margin: 16mm 14mm 18mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: "Liberation Sans", Arial, Helvetica, sans-serif; color: #1c2433; font-size: 10.5pt; line-height: 1.45; }
h1, h2, h3 { color: #162744; margin: 0; line-height: 1.2; }
h2 { font-size: 14pt; padding-bottom: 4pt; border-bottom: 2px solid #557eff; margin-bottom: 10pt; }
h3 { font-size: 11pt; margin: 10pt 0 6pt; }
p { margin: 0 0 6pt; }
.seccion { page-break-inside: avoid; margin-bottom: 18pt; }
.seccion--larga { page-break-inside: auto; }
.portada { height: 250mm; display: flex; flex-direction: column; justify-content: space-between; page-break-after: always; }
.portada__logo { width: 46mm; }
.portada__titulo { font-size: 26pt; margin-bottom: 8pt; }
.portada__cliente { font-size: 16pt; color: #162744; font-weight: bold; margin-bottom: 4pt; }
.portada__companias { color: #4a5568; }
.portada__periodo { font-size: 12pt; margin-top: 14pt; }
.portada__pie { color: #4a5568; font-size: 9pt; border-top: 1px solid #d5dbe6; padding-top: 6pt; }
.kpis { display: flex; flex-wrap: wrap; gap: 8pt; }
.kpi { flex: 1 1 30%; border: 1px solid #d5dbe6; border-radius: 4pt; padding: 8pt; min-width: 45mm; }
.kpi__etiqueta { color: #4a5568; font-size: 9pt; }
.kpi__valor { font-size: 18pt; font-weight: bold; color: #162744; }
.kpi__comparacion { color: #4a5568; font-size: 8.5pt; }
table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
th { text-align: left; color: #162744; border-bottom: 1.5px solid #162744; padding: 4pt 6pt; }
td { border-bottom: 1px solid #e3e8f0; padding: 4pt 6pt; }
td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
tr.total td { font-weight: bold; border-top: 1.5px solid #162744; }
.sin-dato { color: #4a5568; font-style: italic; }
.hallazgos { white-space: pre-wrap; }
.notas dt { font-weight: bold; color: #162744; }
.notas dd { margin: 0 0 6pt; }
`;
