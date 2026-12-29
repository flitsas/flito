// Tipos y formatos compartidos entre la página de Derechos y su pestaña «Drive · Medellín».

export interface ItemDerecho {
  archivo: string; placa: string | null; idFlit: string | null;
  registroId: string | null; valor: string | null; detalle: string;
}
export interface ResultadoCarga {
  registrados: ItemDerecho[]; enRevision: ItemDerecho[]; duplicados: ItemDerecho[];
  pendientes: ItemDerecho[]; omitidas: ItemDerecho[]; fallidos: ItemDerecho[];
}

export interface ArchivoDrive {
  fileId: string; nombre: string; tamanoBytes: number | null;
  modificadoEn: string | null; modificadoPor: string | null;
  procesadoEn: string | null; omitidoEn: string | null;
}

/** `GET/PUT /flito/derechos/drive/automatico`. */
export interface EstadoAutomatico {
  activo: boolean; hora: number; activadoDesde: string | null;
  actualizadoEn: string | null; actualizadoPor: string | null;
  /** La corrida de hoy (Colombia) ya se hizo. */
  corridaHoy: boolean;
  /** false = SITTI sin configurar: se puede guardar, pero no corre nada. */
  disponible: boolean;
}

/** `GET /flito/derechos/drive/lote`: el «Procesar todo» en segundo plano. */
export interface EstadoLote {
  estado: 'sin_lote' | 'en_curso' | 'terminado' | 'detenido';
  total: number;
  procesados: number;
  fallidos: Array<{ archivo: string; detalle: string }>;
  actual: string | null;
  motivo: string | null;
  codigo: string | null;
  iniciadoEn: string | null;
  terminadoEn: string | null;
}

export const URL_DRIVE = '/flito/derechos/drive';

export const pesos = (v: string | null): string =>
  v === null ? '—' : `$ ${Number(v).toLocaleString('es-CO', { maximumFractionDigits: 0 })}`;
export const tamano = (b: number | null): string =>
  b === null ? '—' : b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
export const fechaHora = (v: string): string =>
  new Date(v).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
export const archivosTexto = (n: number): string => `${n} ${n === 1 ? 'archivo' : 'archivos'}`;

/** `AAAA-MM-DD` de hoy en Colombia: tope del selector «Consolidados desde». */
export const hoyBogota = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
/** 0 → «12:00 a. m.», 13 → «1:00 p. m.». */
export const etiquetaHora = (h: number): string => `${h % 12 || 12}:00 ${h < 12 ? 'a. m.' : 'p. m.'}`;
/**
 * La corrida es una al día. Si la de hoy ya se hizo, la próxima es mañana; si no, «hoy» cuando la hora
 * elegida es la actual de Colombia (arranca en el siguiente minuto) o una posterior.
 */
export const diaProximaCorrida = (hora: number, corridaHoy: boolean): 'hoy' | 'mañana' => {
  const actual = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Bogota', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  return !corridaHoy && hora >= actual ? 'hoy' : 'mañana';
};
