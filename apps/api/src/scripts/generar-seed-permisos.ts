// HU #12081 / #12083 — El GENERADOR del seed de permisos (AC4 de la #12081: «el seed se genera desde
// el código, no se teclea; el script queda en el repo y se puede volver a correr»).
//
//   npm run permisos:seed -w apps/api        → escupe el bloque SQL por stdout
//   npm run permisos:seed -w apps/api -- --reagrupar
//       → solo el UPDATE de `modulo` de la HU #12716 (lo pegado en 0205_permisos_reagrupar_modulos.sql)
//   npm run permisos:seed -w apps/api -- --arbol gestion|finanzas|administracion|legado|dr-flit|torre|ia-consumo|procesos-automaticos|envio-soportes|clientes-360|informes|comprobantes-outlook|drives-secretarias|tickets [--tramo registro|accesos] [--reparto]
//       → Épica #14548 (ADR-0051): `ia-consumo` (0321) siembra su ítem y reparte solo a `admin` (sin SQL de la Torre).
//       → HU #12873 (ADR-0025): la siembra del árbol (0232) o su reparto «todos» (0233); `legado` (HU #13429):
//         elementos, cadena e ítems antiguos (0238) y su reparto con el retiro de transitorios (0239)
//
// Lo que sale por stdout es EXACTAMENTE lo que está pegado entre las marcas «SEED GENERADO» de
// `0179_permisos_modelo.sql` más las filas que la 0181 añadió. Volver a correrlo sobre el mismo
// código produce byte por byte el mismo texto: el orden es estable (código, y rol+código en el
// reparto) a propósito, para que un `diff` contra las migraciones diga si el código y el seed se
// han separado. Una función nueva se añade a la foto (`inventario.generado.ts`) y al catálogo, se
// corre esto, y las líneas nuevas van a la migración siguiente.
//
// Los modos `--snapshot` y `--inventario` de la #12081 se retiraron en la #12083: la foto ya no se
// genera desde el fuente (las rutas no llevan `requireRole`; regenerarla la vaciaría) y el inventario
// de guardas lo dan los tests de paridad y de cierre.
//
// El seed NO se aplica desde aquí. Escribir en la base es cosa del runner de migraciones, que es
// quien tiene la transacción y el registro de lo aplicado.
import { catalogoCompleto, catalogoPlano, repartoDePartida, type FuncionCatalogo } from '../modules/permisos/catalogo.js';
import { reagrupaciones } from '../modules/permisos/catalogo-agrupacion.js';
import { sqlRepartoArbol, sqlSiembraArbol } from '../modules/permisos/arbol/sql-arbol.js';
import { sqlRepartoLegado, sqlSiembraLegado } from '../modules/permisos/arbol/sql-legado.js';
import { sqlRepartoDrFlit, sqlSiembraDrFlit } from '../modules/permisos/arbol/sql-dr-flit.js';
import { sqlRepartoTorre, sqlSiembraTorre } from '../modules/permisos/arbol/sql-torre.js';
import { sqlRepartoIaConsumo, sqlSiembraIaConsumo } from '../modules/permisos/arbol/sql-ia-consumo.js';
import { sqlRepartoEnvioSoportes, sqlSiembraEnvioSoportes } from '../modules/permisos/arbol/sql-envio-soportes.js';
import { sqlRepartoClientes360, sqlSiembraClientes360 } from '../modules/permisos/arbol/sql-clientes-360.js';
import { sqlRepartoInformes, sqlSiembraInformes } from '../modules/permisos/arbol/sql-informes.js';
import { sqlRepartoComprobantesOutlook, sqlSiembraComprobantesOutlook } from '../modules/permisos/arbol/sql-comprobantes-outlook.js';
import { sqlRepartoDrivesSecretarias, sqlSiembraDrivesSecretarias } from '../modules/permisos/arbol/sql-drives-secretarias.js';
import { sqlAccesosTickets, sqlRepartoTickets, sqlSiembraTickets } from '../modules/permisos/arbol/sql-tickets.js';
import {
  sqlRepartoProcesosAutomaticos, sqlSiembraProcesosAutomaticos,
} from '../modules/permisos/arbol/sql-procesos-automaticos.js';

/** Literal SQL de una cadena: comilla simple doblada. Sin concatenar nada más (regla 3 de AGENTS). */
const lit = (s: string): string => `'${s.replace(/'/g, "''")}'`;

function sqlFunciones(catalogo: FuncionCatalogo[]): string {
  const filas = catalogo.map((f) =>
    `  (${lit(f.codigo)}, ${lit(f.modulo)}, ${lit(f.nombreNegocio)}, ${lit(f.descripcion)}, ${lit(f.tipo)})`);
  return [
    '-- Catálogo de funciones (AC2). Generado: no editar a mano.',
    'INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo) VALUES',
    filas.join(',\n'),
    'ON CONFLICT (codigo) DO NOTHING;',
  ].join('\n');
}

function sqlReparto(pares: [string, string][]): string {
  const filas = pares.map(([rol, codigo]) => `  (${lit(rol)}, ${lit(codigo)})`);
  return [
    '-- Reparto de partida rol × función (AC4). Generado: no editar a mano.',
    'INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo) VALUES',
    filas.join(',\n'),
    'ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;',
  ].join('\n');
}

function seed(): string {
  // El seed HISTÓRICO (0179 + 0181…): el catálogo PLANO, de antes del árbol. Lo que el árbol absorbe y
  // añade desde la HU #12873 lo emite `--arbol` (0232/0233), no este modo.
  const catalogo = catalogoPlano();
  const pares = repartoDePartida(catalogo);
  const paginas = catalogo.filter((f) => f.tipo === 'pagina').length;
  const operaciones = catalogo.length - paginas;
  return [
    `-- ${catalogo.length} funciones: ${paginas} de tipo 'pagina' y ${operaciones} de tipo 'operacion'.`,
    `-- ${pares.length} filas de reparto. Regenerar con: npm run permisos:seed -w apps/api`,
    '',
    sqlFunciones(catalogo),
    '',
    sqlReparto(pares),
  ].join('\n');
}

/**
 * HU #12716 — El overlay de agrupación: un solo `UPDATE … FROM (VALUES …)` con los pares de
 * `reagrupaciones()`, en la forma canónica que `__tests__/helpers/permisos-seed-sql.ts` sabe plegar.
 * `IS DISTINCT FROM` hace la segunda pasada un no-op (P6). Se valida contra el catálogo primero: una
 * entrada muerta del mapa revienta aquí antes de escribir una migración sobre nada.
 */
function reagrupar(): string {
  catalogoCompleto();
  const pares = reagrupaciones();
  const filas = pares.map(([codigo, modulo]) => `    (${lit(codigo)}, ${lit(modulo)})`);
  return [
    `-- ${pares.length} pares código → módulo de agrupación (HU #12716). Generado: no editar a mano.`,
    '-- Regenerar con: npm run permisos:seed -w apps/api -- --reagrupar',
    'UPDATE permisos_funciones AS f',
    '   SET modulo = v.modulo',
    '  FROM (VALUES',
    filas.join(',\n'),
    '  ) AS v(codigo, modulo)',
    ' WHERE f.codigo = v.codigo',
    '   AND f.modulo IS DISTINCT FROM v.modulo;',
  ].join('\n');
}

/** HU #12873: solo `gestion` existe hoy; las áreas de #13427/#13428/#13429 se añaden aquí. */
function arbol(): string {
  const area = process.argv[process.argv.indexOf('--arbol') + 1];
  // HU #13427: `finanzas` (0234/0235). HU #13428: `administracion` (0236/0237).
  // HU #13429: `legado` (0238/0239) tiene su propio generador: elementos, cadena e ítems antiguos.
  if (area === 'legado') return process.argv.includes('--reparto') ? sqlRepartoLegado() : sqlSiembraLegado();
  // HU #13941: `dr-flit` (0254) estrena su ítem y reparte sin grupo: generador propio.
  if (area === 'dr-flit') return process.argv.includes('--reparto') ? sqlRepartoDrFlit() : sqlSiembraDrFlit();
  // Épica #14590: `torre` (0303) estrena sus ítems y reparte literal: generador propio.
  if (area === 'torre') return process.argv.includes('--reparto') ? sqlRepartoTorre() : sqlSiembraTorre();
  // Épica #14548 (ADR-0051): `ia-consumo` (0321) estrena su ítem; reparte solo a `admin` (D4). Generador propio.
  if (area === 'ia-consumo') return process.argv.includes('--reparto') ? sqlRepartoIaConsumo() : sqlSiembraIaConsumo();
  // Épica #14596, bloque 6 (D7): `procesos-automaticos` (0336) estrena su ítem; reparte a `admin` (el calco va a mano).
  if (area === 'procesos-automaticos') {
    return process.argv.includes('--reparto') ? sqlRepartoProcesosAutomaticos() : sqlSiembraProcesosAutomaticos();
  }
  // Épica #14712 (ADR-0060): `envio-soportes` (0346) estrena sus dos ítems; reparte solo a `admin` (delta D7).
  // Bloques 3–5: `--tramo registro` (0348) emite solo las acciones añadidas tras la 0346 (que queda congelada).
  if (area === 'envio-soportes') {
    const tramo = process.argv.includes('--tramo') ? process.argv[process.argv.indexOf('--tramo') + 1] : 'base';
    if (tramo !== 'base' && tramo !== 'registro') throw new Error(`--tramo: «${tramo}» (soportados: base, registro).`);
    return process.argv.includes('--reparto') ? sqlRepartoEnvioSoportes(tramo) : sqlSiembraEnvioSoportes(undefined, tramo);
  }
  // Épica #14911 (ADR-0061): `clientes-360` (0351) estrena su ítem; reparte solo a `admin`.
  if (area === 'clientes-360') {
    return process.argv.includes('--reparto') ? sqlRepartoClientes360() : sqlSiembraClientes360();
  }
  // Épica #14911 (ADR-0061, PR b): `informes` (0354) estrena sus dos ítems; reparte solo a `admin`.
  if (area === 'informes') {
    return process.argv.includes('--reparto') ? sqlRepartoInformes() : sqlSiembraInformes();
  }
  // Épica #15147 (ADR-0066): `comprobantes-outlook` (0379) estrena su ítem bajo Finanzas; reparte solo a `admin`.
  if (area === 'comprobantes-outlook') {
    return process.argv.includes('--reparto') ? sqlRepartoComprobantesOutlook() : sqlSiembraComprobantesOutlook();
  }
  // Épica #15149 (ADR-0067): `drives-secretarias` (0385) estrena su ítem bajo Operaciones; el generado reparte solo a `admin`.
  if (area === 'drives-secretarias') {
    return process.argv.includes('--reparto') ? sqlRepartoDrivesSecretarias() : sqlSiembraDrivesSecretarias();
  }
  // Épica #15202 (ADR-0069): `tickets` (0398) estrena sus dos ítems bajo Operaciones; reparte solo a `admin`.
  // `--tramo accesos` (0399): los accesos de sistemas, exclusivos del Administrador.
  if (area === 'tickets') {
    if (process.argv.includes('--tramo')) {
      const tramo = process.argv[process.argv.indexOf('--tramo') + 1];
      if (tramo !== 'accesos') throw new Error(`--tramo: «${tramo}» (soportado: accesos).`);
      return sqlAccesosTickets();
    }
    return process.argv.includes('--reparto') ? sqlRepartoTickets() : sqlSiembraTickets();
  }
  if (area !== 'gestion' && area !== 'finanzas' && area !== 'administracion') {
    throw new Error(`--arbol: área no soportada «${area}» (soportadas: gestion, finanzas, administracion, legado, dr-flit, torre, ia-consumo, procesos-automaticos, envio-soportes, clientes-360, informes, comprobantes-outlook, drives-secretarias, tickets).`);
  }
  return process.argv.includes('--reparto') ? sqlRepartoArbol(area) : sqlSiembraArbol(area);
}

const modo = process.argv.includes('--arbol') ? arbol : process.argv.includes('--reagrupar') ? reagrupar : seed;
process.stdout.write(modo() + '\n');
