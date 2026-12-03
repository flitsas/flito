// Épica #14783 (ADR-0052) — NÚCLEO de Reemplazar / Eliminar un soporte vigente. El anterior queda como evidencia.
// Diseño: docs/diseno/epica-14783-reemplazar-eliminar-soportes.md (secuencia Reemplazar, §«Eliminar con cambio de
// estado», §«Devolución a la bolsa (R5)», notas de backend).
//
// Fuera de la tx (sin bloqueo): contexto (404), pertenencia (404), vigente (409 `soporte_ya_cambiado`), tipo cambiable
// (422 `tipo_no_cambiable` + motivo), vivo (409 `TRAMITE_NO_VIVO`: SOLO padre `descartado` o SOAT `sin_tramites`; desde el
// 2-dic-2026 NO depende del estado del trámite: se cambia en cualquier estado), motivo (422 `motivo_requerido` si algún
// trámite del contexto está Aprobado o Entregado: antes de `preparar` y de cualquier escritura), único derecho
// (409 `derecho_registrado`) y, en Reemplazar, `preparar` del adaptador (OCR, dedup, archivo en storage: 422 / 503).
// En la tx, ORDEN DE LOCKS (R5, ADR-0053 D3; el mismo en toda tx del núcleo y en los envoltorios de reversa):
//   1. trámites del contexto por `id` — el dueño de un impuesto con `bloquearTramite` (FOR UPDATE directo), el resto
//      FOR SHARE (frena el sync solo durante el commit);
//   2. `antesDeBloquearPadre` del adaptador (bolsas; 409 `periodo_cerrado`) si el efecto provisional mueve dinero;
//   3. el padre FOR UPDATE; 4. el soporte FOR UPDATE; 5. lo propio del tipo (`antesDeEscribir`: outbox del impuesto…).
// Luego RECOMPRUEBA con la misma `evaluarSoportes` del GET (una sola verdad): vigente, cambiable, vivo, padre no
// descartado, motivo, único derecho, `confirmacion_requerida` (`ya_enviado_a_flit` sin `confirmarIrreversible`) y, si el efecto
// real pasa a `vuelve_a_solicitado` sin haberlo sido el provisional, 409 `soporte_ya_cambiado` (tomar la bolsa
// después del padre invertiría el orden). Todo eso antes de la primera escritura.
// Escritura: retiro (`retirado_*` + evidencia + historial) → `aplicar` / `alRetirar` del adaptador → `audit_logs`.
// Cancelar en la UI no llega aquí: no deja registro. La contraseña nunca sale de `preparar`.
import { eq } from 'drizzle-orm';
import {
  CODIGO_TRAMITE_NO_VIVO, CodigoErrorCambioSoporte, type AccionCambioSoporte, type AvisoValorCambio, type CambioSoporteVista,
  type EfectoEliminar, type EstadoCambioSoportes, type RespuestaCambioSoporte,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { auditLogs, flitoDerechosTramite, flitoImpuestos, flitoSoat, flitoSoportes, flitoTramites } from '../../db/schema.js';
import { firmarDescargaEntidad } from '../../services/storage.js';
import {
  marcarRetiradoEnTx, registrarRetiroEnTx, retirarSoporteEnTx, SoporteYaRetiradoError, textoConMotivo,
} from '../../shared/soportes/soporte-retiro.js';
import {
  conCambio, evaluarSoportes, retiroAlReversar, type EvaluacionSoporte, type RegistroSoporte,
} from '../../shared/soportes/soportes-cambiabilidad.js';
import { bloquearTramite } from '../finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js';
import {
  adaptadorDe, CambioSoporteError, devolucionBolsaDeRegistro, tiposConAdaptador,
  type ActorCambio, type AdaptadorSoporte, type ArchivoCambio, type SoporteAnterior, type Tx,
} from './flito-soportes-cambio.adaptadores.js';
import {
  perteneceAlContexto, resolverContexto, tramiteDuenoDeImpuesto, tramitesDelHistorial,
  type ContextoResuelto, type Entrada,
} from './flito-soportes-cambio.contexto.js';

export { CambioSoporteError } from './flito-soportes-cambio.adaptadores.js';

type Ejecutor = typeof db | Tx;

export interface PeticionCambio {
  accion: 'reemplazar' | 'eliminar';
  entrada: Entrada;
  soporteId: string;
  actor: ActorCambio;
  archivo?: ArchivoCambio;
  /** Solo `factura_soat`. PII: no se loguea ni se guarda. */
  contrasena?: string;
  motivo?: string;
  confirmarIrreversible?: boolean;
}

const RECURSO: Readonly<Record<RegistroSoporte['tipo'], string>> = { soat: 'flito_soat', impuesto: 'flito_impuesto', derecho: 'flito_derecho' };
const ACCION: Readonly<Record<PeticionCambio['accion'], AccionCambioSoporte>> = { reemplazar: 'reemplazado', eliminar: 'eliminado' };

const noEncontrado = (): CambioSoporteError =>
  new CambioSoporteError(404, CodigoErrorCambioSoporte.NO_ENCONTRADO, 'El registro o el soporte no existe');
const yaCambiado = (): CambioSoporteError =>
  new CambioSoporteError(409, CodigoErrorCambioSoporte.SOPORTE_YA_CAMBIADO, 'El soporte ya no está vigente: otro cambio se aplicó antes');
const noVivo = (): CambioSoporteError =>
  new CambioSoporteError(409, CODIGO_TRAMITE_NO_VIVO, 'El registro está descartado o no tiene trámites: sus soportes son de solo consulta');
const motivoRequerido = (): CambioSoporteError =>
  new CambioSoporteError(422, CodigoErrorCambioSoporte.MOTIVO_REQUERIDO,
    'El trámite está Aprobado o Entregado: indica el motivo del cambio del soporte');

/** 2-dic-2026: motivo obligatorio (vacío o solo espacios ≡ ausente) si algún trámite del contexto está Aprobado o Entregado. */
function exigirMotivo(ctx: ContextoResuelto, motivo: string | undefined): void {
  if (ctx.motivoObligatorio && (motivo ?? '').trim() === '') throw motivoRequerido();
}

/** Las comprobaciones de dominio comunes a la pre-validación y a la recomprobación en la tx. */
function exigirCambiable(ctx: ContextoResuelto, ev: EvaluacionSoporte | undefined, accion: PeticionCambio['accion']): EvaluacionSoporte {
  if (!ev || !perteneceAlContexto(ctx, ev.fila)) throw noEncontrado();
  if (!ev.fila.vigente) throw yaCambiado();
  if (ev.motivoNoCambiable !== null) {
    throw new CambioSoporteError(422, CodigoErrorCambioSoporte.TIPO_NO_CAMBIABLE, 'Este soporte es de solo consulta',
      { motivo: ev.motivoNoCambiable });
  }
  if (!ctx.vivo || ev.fila.padreDescartado) throw noVivo();
  if (accion === 'eliminar' && ev.motivoNoEliminable === 'derecho_registrado') {
    throw new CambioSoporteError(409, CodigoErrorCambioSoporte.DERECHO_REGISTRADO,
      'Es el único comprobante del derecho registrado: solo se puede reemplazar');
  }
  return ev;
}

async function leerAnterior(ex: Ejecutor, soporteId: string, bloquear: boolean): Promise<SoporteAnterior | null> {
  const q = ex.select({
    id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo, soatId: flitoSoportes.soatId,
    impuestoId: flitoSoportes.impuestoId, derechoId: flitoSoportes.derechoId, hash: flitoSoportes.hash,
    storageKey: flitoSoportes.storageKey, subidoEn: flitoSoportes.subidoEn,
  }).from(flitoSoportes).where(eq(flitoSoportes.id, soporteId));
  const [s] = bloquear ? await q.for('update') : await q.limit(1);
  return s ?? null;
}

/** Paso 1: trámites por `id`; el dueño de un impuesto FOR UPDATE (`bloquearTramite`), el resto FOR SHARE. */
async function bloquearTramites(tx: Tx, ctx: ContextoResuelto, registro: RegistroSoporte): Promise<void> {
  const dueno = registro.tipo === 'impuesto' ? await tramiteDuenoDeImpuesto(tx, registro.id) : null;
  const ids = [...new Set([...ctx.tramites, ...(dueno ? [dueno] : [])])].sort();
  for (const id of ids) {
    if (id === dueno) await bloquearTramite(tx, id);
    else await tx.select({ id: flitoTramites.id }).from(flitoTramites).where(eq(flitoTramites.id, id)).for('share');
  }
}

/** Paso 3: el padre FOR UPDATE. */
async function bloquearPadre(tx: Tx, r: RegistroSoporte): Promise<void> {
  if (r.tipo === 'soat') await tx.select({ id: flitoSoat.id }).from(flitoSoat).where(eq(flitoSoat.id, r.id)).for('update');
  else if (r.tipo === 'impuesto') await tx.select({ id: flitoImpuestos.id }).from(flitoImpuestos).where(eq(flitoImpuestos.id, r.id)).for('update');
  else await tx.select({ id: flitoDerechosTramite.id }).from(flitoDerechosTramite).where(eq(flitoDerechosTramite.id, r.id)).for('update');
}

function adaptadorObligatorio(tipo: string): AdaptadorSoporte {
  const a = adaptadorDe(tipo);
  if (!a) {
    throw new CambioSoporteError(422, CodigoErrorCambioSoporte.TIPO_NO_CAMBIABLE, 'Este soporte es de solo consulta',
      { motivo: 'tipo_no_admitido' });
  }
  return a;
}

function detalleAudit(p: {
  tipo: string; accion: AccionCambioSoporte; ctx: Entrada; anteriorId: string; nuevoId: string | null; hash: string;
  efecto: EfectoEliminar | null; estadoAntes: string | null; yaEnviadoAFlit: boolean; motivoTexto: string | null;
}): string {
  let d = `Soporte ${p.tipo} ${p.accion} desde ${p.ctx.contexto} ${p.ctx.id}: ${p.anteriorId} → ${p.nuevoId ?? '—'}. Hash ${p.hash}.`;
  if (p.efecto === 'vuelve_a_solicitado') d += ` Estado ${p.estadoAntes ?? '?'}→solicitado.`;
  if (p.efecto === 'pierde_liquidacion') d += ' Liquidación retirada.';
  if (p.yaEnviadoAFlit) d += ' Comprobante ya enviado a FLIT: FLIT conserva lo recibido.';
  if (p.motivoTexto) d += ` ${p.motivoTexto}.`;
  return d;
}

/**
 * Reemplazar o Eliminar. Lanza `CambioSoporteError` (la ruta lo traduce y lo audita) o los errores de dominio del
 * adaptador (p. ej. el `PeriodoCerradoError` de 14815, que la ruta traduce a 409 `periodo_cerrado` tras el rebase).
 * `ex` permite correrlo dentro de una tx de prueba (la tx propia pasa a SAVEPOINT).
 */
export async function cambiarSoporte(p: PeticionCambio, ex: typeof db | Tx = db): Promise<RespuestaCambioSoporte> {
  const admitidos = tiposConAdaptador();
  const ctx0 = await resolverContexto(ex, p.entrada);
  if (!ctx0) throw noEncontrado();
  const ev0 = exigirCambiable(ctx0, (await evaluarSoportes(ex, [p.soporteId], admitidos)).get(p.soporteId), p.accion);
  exigirMotivo(ctx0, p.motivo); // ANTES de `preparar` (archivo en storage) y de toda escritura
  const adaptador = adaptadorObligatorio(ev0.fila.tipo);
  const registro = ev0.registro!;
  const anterior0 = (await leerAnterior(ex, p.soporteId, false))!;
  const comun = { contexto: p.entrada.contexto, registro, actor: p.actor };

  let preparado = null;
  if (p.accion === 'reemplazar') {
    if (!p.archivo) throw new CambioSoporteError(400, CodigoErrorCambioSoporte.ARCHIVO_INVALIDO, 'Falta el archivo');
    const r = await adaptador.preparar({ ...comun, anterior: anterior0, archivo: p.archivo, contrasena: p.contrasena });
    if (!r.ok) throw new CambioSoporteError(422, r.codigo, r.detalle ?? 'El documento no se aceptó');
    preparado = r.preparado;
  }
  const efectoProvisional = p.accion === 'eliminar' ? ev0.efectoEliminar : null;

  try {
    return await ex.transaction(async (tx) => {
      await bloquearTramites(tx, ctx0, registro);
      await adaptador.antesDeBloquearPadre?.(tx, registro, efectoProvisional, p.accion);
      await bloquearPadre(tx, registro);
      const anterior = await leerAnterior(tx, p.soporteId, true);
      if (!anterior) throw noEncontrado();

      const ctx = await resolverContexto(tx, p.entrada);
      if (!ctx) throw noEncontrado();
      const ev = exigirCambiable(ctx, (await evaluarSoportes(tx, [p.soporteId], admitidos)).get(p.soporteId), p.accion);
      exigirMotivo(ctx, p.motivo);
      const efecto = p.accion === 'eliminar' ? ev.efectoEliminar : null;
      if (efecto === 'vuelve_a_solicitado' && efectoProvisional !== 'vuelve_a_solicitado') throw yaCambiado();
      const yaEnviadoAFlit = p.accion === 'eliminar' && ev.advertenciasEliminar.includes('ya_enviado_a_flit');
      if (yaEnviadoAFlit && p.confirmarIrreversible !== true) {
        throw new CambioSoporteError(409, CodigoErrorCambioSoporte.CONFIRMACION_REQUERIDA,
          'El comprobante ya se envió a FLIT: confirma que FLIT conserva lo recibido', { advertencias: ev.advertenciasEliminar });
      }
      await adaptador.antesDeEscribir?.(tx, { ...comun, anterior, accion: p.accion, efecto });

      const accion = ACCION[p.accion];
      const tramitesHistorial = await tramitesDelHistorial(tx, anterior, ctx);
      const tramiteId = ctx.entrada.contexto === 'tramite' ? ctx.entrada.id
        : registro.tipo === 'impuesto' ? await tramiteDuenoDeImpuesto(tx, registro.id) : null;
      const base = { soporte: anterior, accion, via: 'cambio' as const, contexto: p.entrada.contexto, tramiteId, yaEnviadoAFlit,
        actor: { userId: p.actor.userId, username: p.actor.username }, tramitesHistorial };

      let evidenciaId: string;
      let nuevo = null;
      let envio = undefined;
      let avisoValor: AvisoValorCambio | undefined;
      // Eliminar: el texto va también al historial de estado (`alRetirar`). Reemplazar: solo al audit (no cambia estado).
      const motivoTexto = p.accion === 'eliminar' ? textoConMotivo('Comprobante eliminado', p.motivo)
        : (p.motivo ?? '').trim() ? textoConMotivo('Comprobante reemplazado', p.motivo) : null;
      if (p.accion === 'reemplazar') {
        await marcarRetiradoEnTx(tx, anterior.id, accion, base.actor);
        const r = await adaptador.aplicar(tx, { ...comun, anterior, preparado: preparado! });
        nuevo = r.nuevo; envio = r.envio; avisoValor = r.avisoValor;
        evidenciaId = await registrarRetiroEnTx(tx, { ...base, vigente: { id: nuevo.id, nombreArchivo: nuevo.nombreArchivo } });
      } else {
        evidenciaId = await retirarSoporteEnTx(tx, { ...base, vigente: null });
        const r = await adaptador.alRetirar?.(tx, {
          ...comun, anterior, efecto, quedaVigente: ev.quedaVigente ? { id: ev.quedaVigente.id, tipo: ev.quedaVigente.tipo } : null,
          motivoTexto: motivoTexto!,
        });
        if (r && 'envio' in r) envio = r.envio;
      }
      await tx.insert(auditLogs).values({
        userId: p.actor.userId, userEmail: p.actor.username, action: 'update', resource: RECURSO[registro.tipo], resourceId: registro.id,
        detail: detalleAudit({
          tipo: anterior.tipo, accion, ctx: p.entrada, anteriorId: anterior.id, nuevoId: nuevo?.id ?? null,
          hash: preparado?.hash ?? anterior.hash, efecto, estadoAntes: ev.fila.padreEstado, yaEnviadoAFlit, motivoTexto,
        }),
      });
      return {
        accion, evidenciaId, soporteAnteriorId: anterior.id, efectoAplicado: efecto,
        soporteVigente: nuevo ? {
          id: nuevo.id, tipo: nuevo.tipo, nombreArchivo: nuevo.nombreArchivo, url: firmarDescargaEntidad(nuevo.storageKey),
          subidoEn: nuevo.subidoEn.toISOString(),
        } : null,
        ...(envio !== undefined ? { envio } : {}),
        ...(avisoValor ? { avisoValor } : {}),
      };
    });
  } catch (e) {
    if (e instanceof SoporteYaRetiradoError) throw yaCambiado();
    throw e;
  }
}

/** `GET {base}/:id/soportes/cambio`. `null` = el registro no existe (404). */
export async function estadoCambio(entrada: Entrada, ex: Ejecutor = db): Promise<EstadoCambioSoportes | null> {
  const ctx = await resolverContexto(ex, entrada);
  if (!ctx) return null;
  const reversa = entrada.contexto === 'tramite' || ctx.estadoRegistro === null ? null
    : await retiroAlReversar(ex, { tipo: entrada.contexto, id: entrada.id, estado: ctx.estadoRegistro }, tiposConAdaptador());
  return {
    contexto: entrada.contexto, vivo: ctx.vivo, motivoNoVivo: ctx.vivo ? null : ctx.motivoNoVivo, motivoObligatorio: ctx.motivoObligatorio,
    tramite: ctx.tramite ? { idFlit: ctx.tramite.idFlit, estado: ctx.tramite.estado, flitEstado: ctx.tramite.flitEstado } : null,
    tramitesTotal: ctx.tramitesTotal, tramitesEnCurso: ctx.tramitesEnCurso, reversa,
  };
}

/**
 * El bloque `cambio` de las listas de soportes de las 3 entradas (solo sin enlace), con los tipos con adaptador y la
 * devolución a la bolsa del adaptador (R5). Lo llaman los `GET {base}/:id/soportes` de trámites, SOAT e impuestos.
 */
export function conCambioSoportes<T extends { id: string; origen: string; tipo: string }>(
  soportes: readonly T[], ex: Ejecutor = db,
): Promise<(T & { cambio: CambioSoporteVista })[]> {
  return conCambio(soportes, { lector: ex, tiposAdmitidos: tiposConAdaptador(), devolucionBolsa: devolucionBolsaDeRegistro });
}
