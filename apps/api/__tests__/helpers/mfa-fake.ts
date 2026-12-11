/**
 * Épica #14706 — doble CON ESTADO de `modules/auth/mfa/mfa.service.ts` para las pruebas de RUTAS (login, desafío,
 * autogestión, administración). Usa el TOTP y los códigos de respaldo REALES (`totp.ts`, `mfa-cifrado.ts`) y replica
 * la semántica del servicio: estado derivado, pendiente de 15 min, anti-replay por `ultimoPaso`, respaldo de un solo
 * uso, exigencia, restablecer (deja `exigido=true`) y desactivar (retira la exigencia). La forma SQL de esas garantías (`ultimo_paso < $p`, `usado_en IS NULL`) se prueba sobre
 * el servicio real en `auth-totp.test.ts`, y su atomicidad contra PostgreSQL en `db/user-mfa-esquema.pg.test.ts`.
 *
 * Uso: `vi.mock('…/mfa.service.js', async (orig) => crearMfaFake(await orig()))` y `mfaFake.reset()` en `beforeEach`.
 */
import type { EstadoMfaPropio, MfaResumenUsuario, VinculacionMfa } from '@operaciones/shared-types';
import { base32Codificar, codigoEn, generarSecreto, otpauthUri, pasoDe, verificarTotp } from '../../src/modules/auth/mfa/totp.js';
import { MfaEncKeyError, generarCodigoRespaldo, mfaConfigurado, normalizarCodigo } from '../../src/modules/auth/mfa/mfa-cifrado.js';
import type * as MfaService from '../../src/modules/auth/mfa/mfa.service.js';

export interface EstadoFake {
  exigido: boolean;
  secreto: Buffer | null;
  pendiente: { secreto: Buffer; creadoEn: number } | null;
  ultimoPaso: number | null;
  activadoEn: Date | null;
  codigos: Map<string, boolean>; // normalizado → usado
  sesionesInvalidadas: number;
}

const filas = new Map<number, EstadoFake>();

function fila(userId: number): EstadoFake {
  let f = filas.get(userId);
  if (!f) {
    f = { exigido: false, secreto: null, pendiente: null, ultimoPaso: null, activadoEn: null, codigos: new Map(), sesionesInvalidadas: 0 };
    filas.set(userId, f);
  }
  return f;
}

const VIGENCIA = 15 * 60 * 1000;

function estado(f: EstadoFake | undefined): 'activo' | 'pendiente' | 'inactivo' {
  if (!f) return 'inactivo';
  if (f.activadoEn) return 'activo';
  return f.pendiente && Date.now() - f.pendiente.creadoEn < VIGENCIA ? 'pendiente' : 'inactivo';
}

function exigirLlave(): void {
  if (!mfaConfigurado()) throw new MfaEncKeyError();
}

/** Acceso de las pruebas al estado y atajos para sembrarlo. */
export const mfaFake = {
  filas,
  reset(): void { filas.clear(); },
  fila,
  /** Activa el MFA del usuario con un secreto conocido y 10 códigos; devuelve el secreto y los códigos. */
  activar(userId: number, opts: { exigido?: boolean } = {}): { secreto: Buffer; codigos: string[] } {
    const f = fila(userId);
    const secreto = generarSecreto();
    const codigos = Array.from({ length: 10 }, () => generarCodigoRespaldo());
    Object.assign(f, {
      exigido: opts.exigido ?? f.exigido, secreto, pendiente: null, ultimoPaso: null, activadoEn: new Date(),
      codigos: new Map(codigos.map((c) => [normalizarCodigo(c), false])),
    });
    return { secreto, codigos };
  },
  /** Código TOTP vigente de un secreto (paso actual + `desfase`). */
  codigo(secreto: Buffer, desfase = 0): string {
    return codigoEn(secreto, pasoDe(Date.now()) + desfase);
  },
};

export function crearMfaFake(actual: typeof MfaService): typeof MfaService {
  const resumen = (userId: number): MfaResumenUsuario => {
    const f = filas.get(userId);
    return { estado: estado(f), exigido: f?.exigido ?? false };
  };
  return {
    ...actual,
    resumenMfa: async (userId: number) => resumen(userId),
    estadoMfaDeVarios: async (ids: number[]) => new Map(ids.filter((id) => filas.has(id)).map((id) => [id, resumen(id)])),
    estadoMfa: async (userId: number): Promise<EstadoMfaPropio> => {
      const f = filas.get(userId);
      const e = estado(f);
      return {
        estado: e, exigido: f?.exigido ?? false, activadoEn: f?.activadoEn?.toISOString() ?? null,
        codigosRespaldoRestantes: e === 'activo' ? [...(f?.codigos.values() ?? [])].filter((u) => !u).length : 0,
      };
    },
    iniciarVinculacion: async (userId: number, username: string, modo: 'vincular' | 'rotar'): Promise<VinculacionMfa> => {
      const f = fila(userId);
      if (modo === 'vincular' && estado(f) === 'activo') throw new actual.MfaYaActivoError();
      if (modo === 'rotar' && estado(f) !== 'activo') throw new actual.MfaInactivoError();
      exigirLlave();
      const secreto = generarSecreto();
      f.pendiente = { secreto, creadoEn: Date.now() };
      const clave = base32Codificar(secreto);
      return { otpauthUri: otpauthUri(username, clave), qrDataUrl: 'data:image/png;base64,QR', clave };
    },
    confirmarVinculacion: async (userId: number, codigo: string): Promise<string[]> => {
      const f = filas.get(userId);
      if (!f?.pendiente || Date.now() - f.pendiente.creadoEn >= VIGENCIA) throw new actual.MfaSinPendienteError();
      exigirLlave();
      const paso = verificarTotp(f.pendiente.secreto, normalizarCodigo(codigo));
      if (paso === null) throw new actual.MfaCodigoInvalidoError();
      const codigos = Array.from({ length: 10 }, () => generarCodigoRespaldo());
      Object.assign(f, {
        secreto: f.pendiente.secreto, pendiente: null, ultimoPaso: paso, activadoEn: new Date(),
        codigos: new Map(codigos.map((c) => [normalizarCodigo(c), false])),
      });
      return codigos;
    },
    verificarCodigo: async (userId: number, codigo: string) => {
      exigirLlave();
      const f = filas.get(userId);
      if (!f?.activadoEn || !f.secreto) return null;
      const n = normalizarCodigo(codigo);
      if (/^\d{6}$/.test(n)) {
        const paso = verificarTotp(f.secreto, n);
        if (paso === null || (f.ultimoPaso !== null && f.ultimoPaso >= paso)) return null;
        f.ultimoPaso = paso;
        return { tipo: 'totp' as const };
      }
      if (f.codigos.get(n) !== false) return null;
      f.codigos.set(n, true);
      return { tipo: 'respaldo' as const, restantes: [...f.codigos.values()].filter((u) => !u).length };
    },
    desactivar: async (userId: number) => {
      const f = filas.get(userId);
      if (estado(f) !== 'activo') throw new actual.MfaInactivoError();
      Object.assign(f!, { exigido: false, secreto: null, pendiente: null, ultimoPaso: null, activadoEn: null, codigos: new Map() });
    },
    restablecer: async (userId: number) => {
      if (userId === 404) return false;
      const f = fila(userId);
      Object.assign(f, { exigido: true, secreto: null, pendiente: null, ultimoPaso: null, activadoEn: null, codigos: new Map() });
      f.sesionesInvalidadas += 1;
      return true;
    },
    fijarExigencia: async (userId: number, exigido: boolean) => { fila(userId).exigido = exigido; },
    desactivarPorAdmin: async (userId: number) => {
      if (userId === 404) return false;
      Object.assign(fila(userId), { exigido: false, secreto: null, pendiente: null, ultimoPaso: null, activadoEn: null, codigos: new Map() });
      return true;
    },
  };
}
