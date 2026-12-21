// Épica #15149 (ADR-0067) — validación Zod de `/api/flito/drives-secretarias`: el alta distingue proveedor y modo de acceso
// (D12), el JSON de la cuenta de servicio de Google se valida sin repetir su contenido, el automático acota hora e intervalo,
// el enlace de OneDrive solo admite hosts de OneDrive/SharePoint.
import { describe, expect, it } from 'vitest';
import {
  automaticoBodySchema, buscarArchivosBodySchema, crearConexionBodySchema, editarConexionBodySchema, esHostOnedrive, exclusionBodySchema,
  paramsCarpetaSchema, procesarBodySchema, queryHistorialSchema, resolverEnlaceBodySchema,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.esquemas.js';

const SA = JSON.stringify({ type: 'service_account', client_email: 'sa@proyecto.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nX\n-----END PRIVATE KEY-----\n' });
const base = { etiqueta: 'Medellín', organismoCodigo: '05001' };
const google = { ...base, proveedor: 'google', modoAcceso: 'identidad_flito', googleFolderId: '1cWFfPFpesQb_HS-6lLik' };
const onedrive = { ...base, proveedor: 'onedrive', modoAcceso: 'identidad_flito', onedriveDriveId: 'b!abc-123', onedriveItemId: '01ABCDEF' };

describe('alta — Google', () => {
  it('identidad FLITO: etiqueta, organismo y carpeta', () => {
    expect(crearConexionBodySchema.safeParse(google).success).toBe(true);
  });
  it('credenciales propias: pide el JSON completo de la cuenta de servicio como string', () => {
    expect(crearConexionBodySchema.safeParse({ ...google, modoAcceso: 'credenciales_propias', credencialesJson: SA }).success).toBe(true);
    expect(crearConexionBodySchema.safeParse({ ...google, modoAcceso: 'credenciales_propias' }).success).toBe(false);
  });
  it('el JSON debe ser de una cuenta de servicio con client_email y private_key, y el mensaje no repite su contenido', () => {
    for (const malo of ['no es json', '[]', JSON.stringify({ type: 'authorized_user' }), JSON.stringify({ type: 'service_account', client_email: 'a@b.c' })]) {
      const r = crearConexionBodySchema.safeParse({ ...google, modoAcceso: 'credenciales_propias', credencialesJson: malo });
      expect(r.success, malo).toBe(false);
      expect(JSON.stringify(r.error?.issues)).not.toContain('authorized_user');
    }
  });
  it('identidad FLITO NO admite credenciales (strict) y el id de carpeta solo admite [A-Za-z0-9_-]', () => {
    expect(crearConexionBodySchema.safeParse({ ...google, credencialesJson: SA }).success).toBe(false);
    expect(crearConexionBodySchema.safeParse({ ...google, googleFolderId: 'https://drive.google.com/x' }).success).toBe(false);
  });
});

describe('alta — OneDrive', () => {
  it('identidad FLITO: drive e item de Graph; site y enlace opcionales', () => {
    expect(crearConexionBodySchema.safeParse(onedrive).success).toBe(true);
    expect(crearConexionBodySchema.safeParse({ ...onedrive, onedriveSiteId: 'flit.sharepoint.com,1,2', onedriveWebUrl: 'https://flit.sharepoint.com/x' }).success).toBe(true);
    expect(crearConexionBodySchema.safeParse({ ...onedrive, onedriveItemId: undefined }).success).toBe(false);
  });
  it('credenciales propias: tenant + client id + client secret (no el JSON de Google)', () => {
    const propias = { ...onedrive, modoAcceso: 'credenciales_propias' };
    const ok = { tenantId: 'contoso.onmicrosoft.com', clientId: '11111111-2222-3333-4444-555555555555', clientSecret: 's3cr3t' };
    expect(crearConexionBodySchema.safeParse({ ...propias, credenciales: ok }).success).toBe(true);
    expect(crearConexionBodySchema.safeParse({ ...propias, credenciales: { ...ok, clientSecret: '' } }).success).toBe(false);
    expect(crearConexionBodySchema.safeParse({ ...propias, credenciales: { ...ok, tenantId: 'a b' } }).success).toBe(false);
    expect(crearConexionBodySchema.safeParse({ ...propias, credencialesJson: SA }).success).toBe(false);
    expect(crearConexionBodySchema.safeParse(propias).success).toBe(false);
  });
  it('el enlace pegado debe ser https', () => {
    expect(crearConexionBodySchema.safeParse({ ...onedrive, onedriveWebUrl: 'http://x.sharepoint.com/a' }).success).toBe(false);
  });
});

describe('alta — comunes', () => {
  it('organismo = 5 dígitos; etiqueta obligatoria y ≤ 120', () => {
    expect(crearConexionBodySchema.safeParse({ ...google, organismoCodigo: '5001' }).success).toBe(false);
    expect(crearConexionBodySchema.safeParse({ ...google, etiqueta: '  ' }).success).toBe(false);
    expect(crearConexionBodySchema.safeParse({ ...google, etiqueta: 'x'.repeat(121) }).success).toBe(false);
  });
  it('proveedor o modo desconocidos, y conceptos (D10), no entran', () => {
    expect(crearConexionBodySchema.safeParse({ ...google, proveedor: 'dropbox' }).success).toBe(false);
    expect(crearConexionBodySchema.safeParse({ ...google, modoAcceso: 'oauth' }).success).toBe(false);
    expect(crearConexionBodySchema.safeParse({ ...google, conceptos: ['derechos'] }).success).toBe(false);
  });
});

describe('edición', () => {
  it('parcial; estado solo activa|pausada; desactivada va por POST dedicado; sin campos → inválido', () => {
    expect(editarConexionBodySchema.safeParse({ etiqueta: 'Nueva' }).success).toBe(true);
    expect(editarConexionBodySchema.safeParse({ estado: 'pausada' }).success).toBe(true);
    expect(editarConexionBodySchema.safeParse({ estado: 'error_acceso' }).success).toBe(false);
    expect(editarConexionBodySchema.safeParse({ estado: 'desactivada' }).success).toBe(false);
    expect(editarConexionBodySchema.safeParse({}).success).toBe(false);
    expect(editarConexionBodySchema.safeParse({ proveedor: 'onedrive' }).success).toBe(false);
  });
});

describe('automático (D9)', () => {
  it('apagar no pide modo', () => {
    expect(automaticoBodySchema.safeParse({ automatico: false }).success).toBe(true);
  });
  it('hora fija: 0–23', () => {
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'hora_fija', hora: 0 }).success).toBe(true);
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'hora_fija', hora: 23 }).success).toBe(true);
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'hora_fija', hora: 24 }).success).toBe(false);
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'hora_fija', hora: -1 }).success).toBe(false);
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'hora_fija' }).success).toBe(false);
  });
  it('intervalo: 15–1440', () => {
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'intervalo', intervaloMinutos: 15 }).success).toBe(true);
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'intervalo', intervaloMinutos: 1440 }).success).toBe(true);
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'intervalo', intervaloMinutos: 14 }).success).toBe(false);
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'intervalo', intervaloMinutos: 1441 }).success).toBe(false);
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'intervalo' }).success).toBe(false);
  });
  it('encender sin modo, o con modo desconocido, es inválido', () => {
    expect(automaticoBodySchema.safeParse({ automatico: true }).success).toBe(false);
    expect(automaticoBodySchema.safeParse({ automatico: true, modo: 'cada_rato' }).success).toBe(false);
  });
});

describe('resolver enlace, procesar y consultas', () => {
  it('el enlace solo admite https de OneDrive/SharePoint', () => {
    for (const ok of ['https://1drv.ms/f/s!abc', 'https://onedrive.live.com/?id=1', 'https://flit-my.sharepoint.com/:f:/g/x']) {
      expect(resolverEnlaceBodySchema.safeParse({ url: ok }).success, ok).toBe(true);
    }
    for (const mal of ['http://1drv.ms/x', 'https://evil.com/sharepoint.com', 'https://sharepoint.com.evil.com/x', 'ftp://x.sharepoint.com', 'no-url']) {
      expect(resolverEnlaceBodySchema.safeParse({ url: mal }).success, mal).toBe(false);
    }
    expect(esHostOnedrive('flit.sharepoint.com')).toBe(true);
    expect(esHostOnedrive('sharepoint.com.evil.com')).toBe(false);
  });
  it('credenciales opcionales: sin ellas OK; con las tres OK; parcial o extra → inválido', () => {
    const url = 'https://flit.sharepoint.com/:f:/g/x';
    const cred = { tenantId: 't.contoso', clientId: '11111111-1111-1111-1111-111111111111', clientSecret: 'secreto-app' };
    expect(resolverEnlaceBodySchema.safeParse({ url }).success).toBe(true);
    expect(resolverEnlaceBodySchema.safeParse({ url, credenciales: cred }).success).toBe(true);
    expect(resolverEnlaceBodySchema.safeParse({ url, credenciales: { tenantId: cred.tenantId, clientId: cred.clientId } }).success).toBe(false);
    expect(resolverEnlaceBodySchema.safeParse({ url, credenciales: { ...cred, extra: 'x' } }).success).toBe(false);
  });
  it('procesar: fileId obligatorio; concepto opcional derechos|impuestos', () => {
    expect(procesarBodySchema.safeParse({ fileId: 'abc' }).success).toBe(true);
    expect(procesarBodySchema.safeParse({ fileId: 'abc', concepto: 'impuestos' }).success).toBe(true);
    expect(procesarBodySchema.safeParse({ fileId: '' }).success).toBe(false);
    expect(procesarBodySchema.safeParse({ fileId: 'abc', concepto: 'otro' }).success).toBe(false);
  });
  it('historial: límite por defecto 50 y tope 200', () => {
    expect(queryHistorialSchema.parse({})).toEqual({ limite: 50, desde: 0 });
    expect(queryHistorialSchema.safeParse({ limite: '201' }).success).toBe(false);
    expect(queryHistorialSchema.safeParse({ estado: 'raro' }).success).toBe(false);
  });
});

describe('subcarpetas (D14)', () => {
  const U = '2d9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e33';
  it('buscar: todo opcional; defaults limite 25 y desde 0; `q` se recorta', () => {
    expect(buscarArchivosBodySchema.parse({})).toEqual({ limite: 25, desde: 0 });
    expect(buscarArchivosBodySchema.parse({ carpetaId: U, estado: 'error', q: '  acta ', limite: '50', desde: 25 }))
      .toEqual({ carpetaId: U, estado: 'error', q: 'acta', limite: 50, desde: 25 });
  });
  it('buscar: q vacío o > 100, carpetaId no uuid, estado fuera del filtro, límites fuera de rango o campos extra → inválido', () => {
    for (const b of [{ q: '   ' }, { q: 'x'.repeat(101) }, { carpetaId: 'abc' }, { estado: 'completado' }, { limite: 0 }, { limite: 101 },
      { desde: -1 }, { desde: 10_001 }, { fileId: 'F1' }]) {
      expect(buscarArchivosBodySchema.safeParse(b).success, JSON.stringify(b)).toBe(false);
    }
    for (const estado of ['nuevo', 'procesado', 'error', 'omitido']) expect(buscarArchivosBodySchema.safeParse({ estado }).success).toBe(true);
  });
  it('exclusión: solo `{ excluida: boolean }`; params con dos uuid', () => {
    expect(exclusionBodySchema.safeParse({ excluida: false }).success).toBe(true);
    expect(exclusionBodySchema.safeParse({ excluida: 'true' }).success).toBe(false);
    expect(exclusionBodySchema.safeParse({ excluida: true, nombre: 'x' }).success).toBe(false);
    expect(paramsCarpetaSchema.safeParse({ id: U, carpetaId: U }).success).toBe(true);
    expect(paramsCarpetaSchema.safeParse({ id: U, carpetaId: 'RAIZ' }).success).toBe(false);
  });
  it('procesar: `carpetaId` opcional y uuid', () => {
    expect(procesarBodySchema.safeParse({ fileId: 'F1', carpetaId: U }).success).toBe(true);
    expect(procesarBodySchema.safeParse({ fileId: 'F1', carpetaId: 'P-SUB' }).success).toBe(false);
  });
});
