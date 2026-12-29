// Épica #15149 (ADR-0067) — Errores propios del módulo de Drives de secretarías. Los mensajes son fijos y SIN valores: ni las
// credenciales, ni los ids de carpeta, ni el cuerpo de la respuesta del proveedor entran aquí (Ley 1581 / secretos).

/** Falta la identidad global del ambiente (SA Google / app Entra) o su llave. 503: el resto del API sigue. */
export class DriveSecretariasNoConfiguradoError extends Error {
  constructor() {
    super('El acceso a Drive no está configurado en este ambiente. Comunícate con el administrador.');
    this.name = 'DriveSecretariasNoConfiguradoError';
  }
}

/** El proveedor rechazó el acceso (403/401) o la carpeta no existe. */
export class DriveAccesoDenegadoError extends Error {
  /** Código corto (`acceso_denegado`, `carpeta_no_encontrada`, …); nunca el cuerpo del proveedor. */
  readonly codigo: string;
  constructor(codigo = 'acceso_denegado') {
    super('No se pudo acceder a la carpeta de Drive. Verifica que esté compartida con FLITO.');
    this.name = 'DriveAccesoDenegadoError';
    this.codigo = codigo;
  }
}

export class DriveConexionNoEncontradaError extends Error {
  constructor() {
    super('La conexión de Drive no existe.');
    this.name = 'DriveConexionNoEncontradaError';
  }
}

export class DriveArchivoNoEncontradoError extends Error {
  constructor() {
    super('El archivo no existe en el historial de esta conexión.');
    this.name = 'DriveArchivoNoEncontradoError';
  }
}

export class DriveArchivoNoPdfError extends Error {
  constructor() {
    super('Solo se procesan archivos PDF.');
    this.name = 'DriveArchivoNoPdfError';
  }
}

/** El PDF supera el tope de tamaño de Drive (`MAX_BYTES_PDF`). 413. */
export class DriveArchivoDemasiadoGrandeError extends Error {
  constructor() {
    super('El PDF es demasiado grande para procesarlo.');
    this.name = 'DriveArchivoDemasiadoGrandeError';
  }
}

/** Ese archivo ya se está procesando (otra petición o réplica). 409. */
export class DriveProcesandoError extends Error {
  constructor() {
    super('Ese archivo ya se está procesando.');
    this.name = 'DriveProcesandoError';
  }
}

/** La carpeta (organismo + proveedor + carpeta) ya está dada de alta. 409. */
export class DriveConexionDuplicadaError extends Error {
  constructor() {
    super('Esa carpeta ya está dada de alta para este organismo.');
    this.name = 'DriveConexionDuplicadaError';
  }
}

/** Cuerpo coherente en forma pero no en fondo (JSON de SA inválido, campos del proveedor equivocado). 400 con `campos`. */
export class DriveDatosInvalidosError extends Error {
  readonly campos: { campo: string; mensaje: string }[];
  constructor(campos: { campo: string; mensaje: string }[]) {
    super('Datos inválidos.');
    this.name = 'DriveDatosInvalidosError';
    this.campos = campos;
  }
}

/** La conexión está `desactivada`: solo admite reactivarse y consultar su historial. 409. */
export class DriveConexionDesactivadaError extends Error {
  constructor() {
    super('La conexión está desactivada. Reactívala primero.');
    this.name = 'DriveConexionDesactivadaError';
  }
}

/** La carpeta no es del registro de ESA conexión, o (OneDrive) quedó fuera de la raíz. 404 `CARPETA_NO_ENCONTRADA`. Sin ids ni nombres. */
export class DriveCarpetaNoEncontradaError extends Error {
  constructor() {
    super('La carpeta no existe en esta conexión o ya no está dentro de la carpeta compartida.');
    this.name = 'DriveCarpetaNoEncontradaError';
  }
}

/** La raíz de la conexión no se puede excluir del automático (D14). 400 `CARPETA_RAIZ`. */
export class DriveCarpetaRaizError extends Error {
  constructor() {
    super('La carpeta raíz de la conexión no se puede excluir del procesamiento automático.');
    this.name = 'DriveCarpetaRaizError';
  }
}
