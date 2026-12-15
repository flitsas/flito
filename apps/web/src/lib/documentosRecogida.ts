// Épica #15055, B1a (ADR-0063) — documentos que se recogen. El nombre de cada documento viaja en el DTO
// (`nombreDocumento`), no en un mapa fijo de la web: el catálogo lo gestiona Logística. Módulo puro (lo usa también la
// PWA del mensajero, sin React).

/** Ruta del catálogo (función `logistica.motivos.gestionar`, «Gestionar catálogos de Logística»). */
export const RUTA_DOCUMENTOS_RECOGIDA = '/flito/logistica/documentos-recogida';

/**
 * El nombre que se muestra: el del catálogo que trae el DTO. Un DTO viejo sin nombre (cola offline anterior a B1a,
 * sello anterior) enseña la clave tal cual: nunca se inventa un nombre.
 */
export function nombreDocumento(d: { nombreDocumento: string | null | undefined; tipoDocumento: string | null | undefined }): string {
  return d.nombreDocumento?.trim() || d.tipoDocumento || 'Documento';
}

/**
 * El nombre dentro de una frase: «Seleccionar licencia de tránsito de ZZA 101». Solo baja la inicial de una palabra
 * normal; una sigla («SOAT impreso») queda como está.
 */
export function enFrase(nombre: string): string {
  return /^\p{Lu}\p{Ll}/u.test(nombre) ? nombre.charAt(0).toLocaleLowerCase('es') + nombre.slice(1) : nombre;
}
