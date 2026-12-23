// Épica #14712 — envío de soportes por correo: copy y formato compartidos por la bandeja (`pages/FlitoEnvios`), la
// configuración (`pages/FlitoEnviosConfig`), la sección «Envíos» del detalle del trámite y la ficha del cliente.
// Copy de `docs/ux/epica-14712-envio-soportes-correo.md` (§2.3, §3.4, §5). Nunca se muestra el error crudo del API:
// cada código conocido tiene su frase y lo demás cae al copy genérico de quien llama.
import {
  ETIQUETA_TIPO_SOPORTE_ENVIO, LIMITES_ENVIO_SOPORTES,
  type CampoConfigEnvioSoportes, type ConfigEnvioSoportesDto, type EmpaquetadoEnvioSoportes,
  type EstadoConfigEnvioSoportes, type EstadoSoporteBandeja, type TipoSoporteEnvio,
} from '@operaciones/shared-types';
import type { ChipTone } from '../../flit/StatusChip';
import { ApiError } from '../../../lib/api';

/** Funciones de permiso del módulo (las mismas literales que exige cada ruta del API). */
export const FN_ENVIOS = {
  bandeja: 'envio_soportes.bandeja.ver',
  enviar: 'envio_soportes.envios.enviar',
  reenviar: 'envio_soportes.envios.reenviar',
  probar: 'envio_soportes.config.probar',
  registro: 'envio_soportes.registro.ver',
  avisos: 'envio_soportes.avisos.ver',
  reconocer: 'envio_soportes.avisos.reconocer',
  configVer: 'envio_soportes.config.ver',
  configEditar: 'envio_soportes.config.editar',
  configHistorial: 'envio_soportes.config.historial',
  correosEditar: 'envio_soportes.compania.editar_correos',
  ajustesGestionar: 'envio_soportes.ajustes.gestionar',
} as const;

export const ESTADO_CONFIG: Record<EstadoConfigEnvioSoportes, { texto: string; tone: ChipTone }> = {
  activa: { texto: 'Activa', tone: 'success' },
  en_prueba: { texto: 'En prueba', tone: 'active' },
  pausada: { texto: 'Pausada', tone: 'neutral' },
};

export const etiquetaTipo = (t: TipoSoporteEnvio) => ETIQUETA_TIPO_SOPORTE_ENVIO[t];

export const ETIQUETA_EMPAQUETADO_ENVIO: Record<EmpaquetadoEnvioSoportes, string> = {
  un_correo_por_tramite: 'Un correo por trámite',
  un_correo_varios_tramites: 'Varios trámites agrupados por destinatario',
};
const minuscula = (s: string) => (s === 'SOAT' ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** Chip de un soporte en la bandeja: el texto dice el estado, nunca solo el color. */
export function chipSoporte(tipo: TipoSoporteEnvio, estado: EstadoSoporteBandeja): { texto: string; tone: ChipTone } {
  const e = etiquetaTipo(tipo);
  if (estado === 'tiene') return { texto: e, tone: 'success' };
  if (estado === 'falta') return { texto: `Falta ${minuscula(e)}`, tone: 'warning' };
  return { texto: `${e}: formato no admitido`, tone: 'warning' };
}

/** «Falta el SOAT y el impuesto vehicular» — copy informativo (p. ej. segmento automático), no bloqueo manual. */
export function textoFaltan(soportes: Array<{ tipo: TipoSoporteEnvio; estado: EstadoSoporteBandeja }>): string | null {
  const faltan = soportes.filter((s) => s.estado !== 'tiene').map((s) => minuscula(etiquetaTipo(s.tipo)));
  if (faltan.length === 0) return null;
  return `Falta ${listaY(faltan)}`;
}

/** Tipos con soporte vigente adjuntable (estado `tiene`). */
export function tiposPresentes(soportes: Array<{ tipo: TipoSoporteEnvio; estado: EstadoSoporteBandeja }>): TipoSoporteEnvio[] {
  return soportes.filter((s) => s.estado === 'tiene').map((s) => s.tipo);
}

/** Unión de tipos presentes en varias filas (orden canónico `TIPOS_SOPORTE_ENVIO`). */
export function tiposPresentesEnFilas(
  filas: Array<{ soportes: Array<{ tipo: TipoSoporteEnvio; estado: EstadoSoporteBandeja }> }>,
): TipoSoporteEnvio[] {
  const hay = new Set<TipoSoporteEnvio>();
  filas.forEach((f) => tiposPresentes(f.soportes).forEach((t) => hay.add(t)));
  return (['soat', 'impuesto', 'derecho_transito'] as const).filter((t) => hay.has(t));
}

/** Bloqueo de selección/envío manual: cola, config pausada o sin ningún soporte presente (Bug #15151). */
export function bloqueoEnvioManualFila(f: {
  segmento: string;
  estadoConfig: EstadoConfigEnvioSoportes;
  companiaNombre: string;
  soportes: Array<{ tipo: TipoSoporteEnvio; estado: EstadoSoporteBandeja }>;
}): string | null {
  if (f.segmento === 'en_cola') return 'Ya está en cola';
  if (f.estadoConfig === 'pausada') return `La configuración de ${f.companiaNombre} está pausada`;
  if (tiposPresentes(f.soportes).length === 0) return 'No hay soportes para enviar';
  return null;
}

export function listaY(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

// ── Horas y fechas (siempre hora de Colombia) ─────────────────────────────────────────────────────────────

/** «8 a. m.», como `hora12` de los procesos automáticos. */
export const hora12 = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'a. m.' : 'p. m.'}`;
export const horaLarga = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? 'a. m.' : 'p. m.'}`;
export const listaHoras = (horas: number[]) => listaY(horas.map(horaLarga));

const ZONA = 'America/Bogota';
const fmtCorta = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const fmtLarga = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtHora = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, hour: 'numeric', minute: '2-digit' });
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });

const valida = (iso: string | null | undefined): Date | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};
export const fechaCorta = (iso: string | null | undefined) => { const d = valida(iso); return d ? fmtCorta.format(d) : '—'; };
export const fechaLarga = (iso: string | null | undefined) => { const d = valida(iso); return d ? fmtLarga.format(d) : '—'; };
export const soloHora = (iso: string | null | undefined) => { const d = valida(iso); return d ? fmtHora.format(d) : '—'; };

/** «hoy, 2:00 p. m.» / «mañana, 8:00 a. m.» / «12 dic, 8:00 a. m.». */
export function cuandoRelativo(iso: string | null | undefined): string {
  const d = valida(iso);
  if (!d) return '—';
  const hoy = fmtDia.format(new Date());
  const manana = fmtDia.format(new Date(Date.now() + 86_400_000));
  const dia = fmtDia.format(d);
  if (dia === hoy) return `hoy, ${fmtHora.format(d)}`;
  if (dia === manana) return `mañana, ${fmtHora.format(d)}`;
  return fmtCorta.format(d);
}

/** Inicio del día de Colombia hace `dias` días, en ISO con offset (filtro «Último envío» de la bandeja). */
export function inicioDiaBogota(dias: number): string {
  const ymd = fmtDia.format(new Date(Date.now() - dias * 86_400_000));
  return `${ymd}T00:00:00-05:00`;
}

// ── Resultados y motivos de un envío ──────────────────────────────────────────────────────────────────

export const ORIGEN_ENVIO: Record<'automatico' | 'manual' | 'probar' | 'reenvio', string> = {
  automatico: 'Automático', manual: 'Manual', probar: 'Prueba', reenvio: 'Reenvío',
};

const MB = Math.round(LIMITES_ENVIO_SOPORTES.maxBytesAdjuntos / (1024 * 1024));

/** Motivo corto (celda de la bandeja) y largo (detalle) por código de resultado del motor. */
const MOTIVOS: Record<string, [string, string]> = {
  smtp_error: ['El servidor lo rechazó', `El servidor de correo rechazó el envío después de ${LIMITES_ENVIO_SOPORTES.maxIntentos} intentos.`],
  s3_error: ['No se pudo leer un soporte', 'No se pudo leer uno de los soportes del almacenamiento.'],
  smtp_rechazo_tamano: [`Adjuntos de más de ${MB} MB`, `Los soportes juntos pasan de ${MB} MB; no caben en un correo.`],
  excede_tope: [`Adjuntos de más de ${MB} MB`, `Los soportes juntos pasan de ${MB} MB; no caben en un correo.`],
  formato_invalido: ['Un soporte no es PDF ni imagen', 'Uno de los soportes no es PDF, JPG ni PNG. Reemplázalo.'],
  sin_destinatarios: ['Sin destinatarios', 'No había a quién enviarlo: revisa el correo del trámite y la configuración.'],
  soportes_incompletos: ['Faltan soportes', 'Al momento de enviar faltaba un soporte que pide la configuración.'],
  config_inexistente: ['Sin configuración', 'La compañía se quedó sin configuración antes de que saliera.'],
  config_pausada: ['Configuración pausada', 'La configuración se pausó antes de que saliera; no se envió.'],
  sin_usuario_prueba: ['Sin usuario de prueba', 'La configuración está en prueba y no tiene usuario de prueba.'],
  sin_from: ['Correo sin configurar', 'Falta guardar el correo remitente en Configuración de envíos.'],
  smtp_off: ['Correo sin configurar', 'Falta configurar el servidor de correo.'],
  ya_enviado: ['Ya se había enviado', 'El trámite ya se había enviado con estos mismos soportes.'],
};

export const motivoCorto = (codigo: string | null) => (codigo && MOTIVOS[codigo]?.[0]) || 'No se envió';
export const motivoLargo = (codigo: string | null) => (codigo && MOTIVOS[codigo]?.[1]) || 'No se pudo enviar el correo.';

export function chipResultado(resultado: 'enviado' | 'error' | 'omitido', modo: 'real' | 'prueba'): { texto: string; tone: ChipTone } {
  if (resultado === 'error') return { texto: 'Falló', tone: 'danger' };
  if (resultado === 'omitido') return { texto: 'Omitido', tone: 'warning' };
  return modo === 'prueba' ? { texto: 'A prueba', tone: 'neutral' } : { texto: 'Enviado', tone: 'success' };
}

export const ETIQUETA_CAMPO_CONFIG: Record<CampoConfigEnvioSoportes, string> = {
  estado: 'Estado', tiposSoporte: 'Soportes', horas: 'Horas', para: 'Para', cc: 'CC', asuntoPlantilla: 'Asunto',
  empaquetadoManualDefecto: 'Envío manual', usuarioPrueba: 'Usuario de prueba',
  nombre: 'Nombre', organismos: 'Organismos de tránsito',
};

/** Programaciones abiertas: `programaciones` si viene; si no, compat con `vigente` sola. */
export function programacionesAbiertas(
  datos: { programaciones?: ConfigEnvioSoportesDto[]; vigente: ConfigEnvioSoportesDto | null },
): ConfigEnvioSoportesDto[] {
  if (datos.programaciones && datos.programaciones.length > 0) return datos.programaciones;
  return datos.vigente ? [datos.vigente] : [];
}

// ── Errores del API → copy pulido ──────────────────────────────────────────────────────────────────────

const codigoDe = (e: ApiError) => (e.rawDetails as { code?: unknown } | null | undefined)?.code;

const COPY_CODIGO: Record<string, string> = {
  config_pausada: 'La configuración de la compañía está pausada: no sale ningún correo.',
  config_nueva_en_prueba: 'Una configuración nueva arranca en prueba. Guárdala en prueba y actívala después.',
  sin_usuario_prueba: 'La compañía no tiene usuario de prueba. Elígelo en la configuración de envíos.',
  usuario_prueba_invalido: 'Ese usuario de prueba ya no está disponible. Elige otro.',
  compania_sin_correos: 'La compañía no tiene correos para el envío de soportes. Escríbelos en su ficha de cliente o cambia el origen.',
  soportes_incompletos: 'Al trámite le faltan soportes: sale cuando los tenga todos.',
  excede_tope: `Los soportes pasan de ${MB} MB: no caben en un correo.`,
  ya_en_cola: 'Ese trámite ya está en cola.',
  smtp_off: 'El servidor de correo no está configurado: no está saliendo ningún correo. Avísale a Tecnología.',
  sin_from: 'Falta el correo remitente: no está saliendo ningún correo. Pídele a un administrador que lo guarde en Configuración de envíos.',
};

/**
 * Copy de un error del módulo. `generico` es la frase de la operación («No se pudo guardar la configuración.»);
 * los códigos conocidos la sustituyen. Nunca `e.message`.
 */
export function copyErrorEnvios(e: unknown, generico: string): string {
  if (!(e instanceof ApiError)) return `${generico} Revisa tu conexión y vuelve a intentarlo.`;
  const codigo = codigoDe(e);
  if (typeof codigo === 'string' && COPY_CODIGO[codigo]) return COPY_CODIGO[codigo];
  if (e.status === 400 && codigo === 'DATOS_INVALIDOS') return `${generico} Revisa los datos e intenta de nuevo.`;
  if (e.status === 403) return 'Tu usuario no tiene permiso para esta acción. Pídeselo a un administrador.';
  if (e.status === 429) return 'Llegaste al límite de envíos por minuto. Espera un momento y vuelve a intentarlo.';
  if (e.status === 0 || e.status >= 500) return `${generico} Intenta de nuevo en unos minutos.`;
  return `${generico} Intenta de nuevo.`;
}

export const esConflicto = (e: unknown) => e instanceof ApiError && e.status === 409 && codigoDe(e) !== 'ya_en_cola';
export const esNoEncontrado = (e: unknown) => e instanceof ApiError && e.status === 404;

/** 400 de validación del módulo (`DATOS_INVALIDOS`), venga de Zod en la ruta o de una regla del servicio. */
export const esDatosInvalidos = (e: unknown) => e instanceof ApiError && e.status === 400 && codigoDe(e) === 'DATOS_INVALIDOS';

const PREFIJO_ZOD = 'Datos inválidos: ';

/**
 * Errores por campo del 400 de validación Zod de la ruta (`invalido()` de `flito-envio-soportes.routes.ts`):
 * `{ code: 'DATOS_INVALIDOS', error: 'Datos inválidos: campo.i: mensaje; …' }`. Solo se parte por campo si el
 * cuerpo trae ese prefijo y TODOS los campos raíz están en `conocidos` (los que el formulario sabe pintar); en
 * cualquier otro caso (un 400 del servicio con su propia frase, un campo que la vista no muestra) devuelve `null`
 * y la vista usa `copyErrorEnvios`, nunca un trozo cortado del texto.
 */
export function erroresDeCampo(
  e: unknown, conocidos: readonly string[],
): Array<{ campo: string; indice: number | null; mensaje: string }> | null {
  if (!esDatosInvalidos(e)) return null;
  const texto = ((e as ApiError).rawDetails as { error?: unknown } | null | undefined)?.error;
  if (typeof texto !== 'string' || !texto.startsWith(PREFIJO_ZOD)) return null;
  const partes = texto.slice(PREFIJO_ZOD.length).split('; ').map((parte) => {
    const m = /^([A-Za-z]+)(?:\.(\d+))?(?:\.[\w.]+)?: (.+)$/s.exec(parte);
    return m ? { campo: m[1], indice: m[2] !== undefined ? Number(m[2]) : null, mensaje: m[3] } : null;
  });
  if (partes.length === 0 || partes.some((p) => p === null || !conocidos.includes(p.campo))) return null;
  return partes as Array<{ campo: string; indice: number | null; mensaje: string }>;
}

/** Une ««correo»» + mensaje sin duplicar el punto final si el mensaje ya trae su signo. */
export const conPunto = (t: string) => (/[.!?…]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);

/** «a@x.co, b@y.co» o uno por línea → lista limpia (minúsculas, sin vacíos ni repetidos). */
export function partirCorreos(texto: string): string[] {
  return [...new Set(texto.split(/[\n,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
}

/** Omite claves vacías: `para: []` en el body anula la config abierta en el motor (override). */
export function destinatariosBodyEnvio(paraTexto: string, ccTexto: string): { para?: string[]; cc?: string[] } {
  const para = partirCorreos(paraTexto);
  const cc = partirCorreos(ccTexto);
  return { ...(para.length > 0 ? { para } : {}), ...(cc.length > 0 ? { cc } : {}) };
}

/**
 * Mismo patrón que `z.string().email()` del API (Zod 4, `zod/v4/core/regexes.js` `email`): ASCII, sin puntos al borde
 * ni dobles en la parte local, dominio con etiquetas sin guion inicial y TLD de al menos 2 letras. Lo que esto
 * rechaza, el API también, y el usuario lo ve antes de enviar.
 */
const RE_CORREO = /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
export const correoValido = (c: string) => c.length <= 254 && RE_CORREO.test(c);
