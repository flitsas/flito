// Épica #14712, bloque 3 — lectura de programaciones abiertas (UX §3.3) e historial (§3.5).
// Bug #15200: lista N programaciones + acciones por línea; origen `organismo` en Para/CC. «Eliminar programación» en el
// pie de cada tarjeta (ghost, a la izquierda; la confirmación la monta la página). Historial: «Eliminada» por motivoCierre.
import { useEffect, useRef, useState, type RefObject } from 'react';
import type {
  ConfigCompaniaEnvioSoportesRespuesta, ConfigEnvioSoportesDto, HistorialConfigEnvioSoportesRespuesta, OrigenDestinatarioEnvio,
} from '@operaciones/shared-types';
import { LIMITES_ENVIO_SOPORTES } from '@operaciones/shared-types';
import GradientButton from '../../components/flit/GradientButton';
import InlineAlert from '../../components/flit/InlineAlert';
import StatusChip from '../../components/flit/StatusChip';
import FlitAcordeon from '../../components/flit/FlitAcordeon';
import { Fichas } from '../../components/flit/Bloques';
import { FlitCard, FlitEmpty, FlitTable, FlitTh, FlitTr, flitBtnSecondary } from '../../components/flit/flitPageKit';
import { envioSoportesApi } from '../../lib/api';
import { AvisoImpuestoAutogestionado } from './AvisosEnvios';
import {
  ESTADO_CONFIG, ETIQUETA_CAMPO_CONFIG, ETIQUETA_EMPAQUETADO_ENVIO, copyErrorEnvios, cuandoRelativo, etiquetaTipo, fechaCorta,
  fechaLarga, horaLarga, programacionesAbiertas,
} from '../../components/flito/envios/enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';
const rojo = 'text-[color:var(--kit-rojo-texto)]';

function textoOrigen(v: ConfigEnvioSoportesDto, correosCompania: string[], tipo: 'para' | 'cc'): string {
  const origenes: OrigenDestinatarioEnvio[] = tipo === 'para' ? v.paraOrigenes : v.ccOrigenes;
  const partes: string[] = [];
  if (origenes.includes('comprador')) partes.push('Correo del trámite');
  if (origenes.includes('compania')) partes.push(`Correos de la compañía (${correosCompania.length})`);
  if (origenes.includes('organismo')) {
    const n = v.organismosCodigos?.length ?? 0;
    partes.push(n === 1 ? '1 organismo de tránsito (solo los trámites de su secretaría)' : `${n} organismos de tránsito (cada uno, solo los trámites de su secretaría)`);
  }
  if (origenes.includes('libre')) partes.push(...(tipo === 'para' ? v.paraLibres : v.ccLibres));
  return partes.length ? partes.join(' · ') : 'Nadie';
}

function tituloProgramacion(v: ConfigEnvioSoportesDto, indice: number, total: number): string {
  const nombre = v.nombre?.trim();
  if (nombre) return nombre;
  return total === 1 ? 'Programación' : `Programación ${indice + 1}`;
}

function FichaProgramacion({
  v, correosCompania, autogestionaImpuestos, proximoEnvio, puedeEditar, onEditar, onReanudar, onPausar, onEliminar,
}: {
  v: ConfigEnvioSoportesDto;
  correosCompania: string[];
  autogestionaImpuestos: boolean;
  proximoEnvio: string | null;
  puedeEditar: boolean;
  onEditar: () => void;
  onReanudar: () => void;
  onPausar: () => void;
  onEliminar: (boton: RefObject<HTMLButtonElement>) => void;
}) {
  const eliminarRef = useRef<HTMLButtonElement>(null);
  const e = ESTADO_CONFIG[v.estado];
  const autor = v.fijadoPor?.nombre ?? 'FLITO';
  const usuario = v.usuarioPrueba;
  return (
    <div className="space-y-4 rounded-[9px] border border-[color:var(--color-border)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="m-0 flex flex-wrap items-center gap-2 text-sm font-bold text-[color:var(--color-text-primary)]">
            {tituloProgramacion(v, 0, 1)} <StatusChip tone={e.tone}>{e.texto}</StatusChip>
          </h3>
          <p className={`mt-1 text-sm ${secundario}`}>Vigente desde {fechaLarga(v.vigenteDesde)} · {autor}</p>
        </div>
        {puedeEditar && v.estado !== 'pausada' && (
          <button type="button" className={flitBtnSecondary} onClick={onPausar}>Pausar</button>
        )}
      </div>
      {v.estado === 'pausada' && (
        <InlineAlert tono="warn" titulo={`Pausada desde el ${fechaLarga(v.vigenteDesde)} por ${autor}.`}>
          <p className="m-0">No sale ningún correo de esta programación, ni automático ni a mano.</p>
          {puedeEditar && (
            <div className="mt-2 flex flex-wrap gap-2">
              <GradientButton variant="secondary" size="sm" onClick={onReanudar}>Reanudar</GradientButton>
            </div>
          )}
        </InlineAlert>
      )}
      {v.estado === 'en_prueba' && (
        <InlineAlert tono="info">
          <p className="m-0">
            En prueba: todo sale solo a {usuario?.nombre ?? 'el usuario de prueba'}, con «[PRUEBA]» en el asunto.
          </p>
        </InlineAlert>
      )}
      {autogestionaImpuestos && v.tiposSoporte.includes('impuesto') && <AvisoImpuestoAutogestionado vivo={false} />}
      <Fichas items={[
        { etiqueta: 'Soportes', valor: v.tiposSoporte.map(etiquetaTipo).join(' · ') },
        { etiqueta: 'Para', valor: <span className="[overflow-wrap:anywhere]">{textoOrigen(v, correosCompania, 'para')}</span> },
        { etiqueta: 'CC', valor: <span className="[overflow-wrap:anywhere]">{textoOrigen(v, correosCompania, 'cc')}</span> },
        { etiqueta: 'Asunto', valor: <span className="break-words">{v.asuntoPlantilla}</span> },
        { etiqueta: 'Envío manual', valor: ETIQUETA_EMPAQUETADO_ENVIO[v.empaquetadoManualDefecto] },
        { etiqueta: 'Horas', valor: `${v.horas.map(horaLarga).join(' · ')} (${v.horas.length} al día, hora Colombia)` },
        { etiqueta: 'Usuario de prueba', valor: usuario?.nombre ?? 'Sin usuario de prueba' },
      ]} />
      {proximoEnvio && v.estado === 'activa' && (
        <p className="m-0 text-sm text-[color:var(--color-text-primary)]">Próximo envío automático (compañía): {cuandoRelativo(proximoEnvio)}</p>
      )}
      {proximoEnvio && v.estado === 'en_prueba' && (
        <p className="m-0 text-sm text-[color:var(--color-text-primary)]">
          Próximo envío de prueba (compañía): {cuandoRelativo(proximoEnvio)}{usuario ? ` (solo a ${usuario.nombre})` : ''}.
        </p>
      )}
      {puedeEditar && (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <GradientButton ref={eliminarRef} variant="ghost" className="w-full sm:w-auto" aria-haspopup="dialog"
            onClick={() => onEliminar(eliminarRef)}>
            Eliminar programación
          </GradientButton>
          <GradientButton className="w-full sm:w-auto" onClick={onEditar}>Editar programación</GradientButton>
        </div>
      )}
    </div>
  );
}

export function LecturaConfigEnvios({
  datos, tituloRef, puedeEditar, puedeHistorial, onEditar, onNueva, onReanudar, onPausar, onEliminar, onHistorial,
}: {
  datos: ConfigCompaniaEnvioSoportesRespuesta;
  tituloRef: RefObject<HTMLHeadingElement>;
  puedeEditar: boolean;
  puedeHistorial: boolean;
  onEditar: (configId: string) => void;
  onNueva: () => void;
  onReanudar: (configId: string) => void;
  onPausar: (configId: string) => void;
  /** Abre la confirmación; `boton` recibe el foco al cerrarla sin eliminar. */
  onEliminar: (configId: string, nombre: string, boton: RefObject<HTMLButtonElement>) => void;
  onHistorial: () => void;
}) {
  const lista = programacionesAbiertas(datos);
  const tope = lista.length >= LIMITES_ENVIO_SOPORTES.maxProgramacionesAbiertas;
  return (
    <FlitCard>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 ref={tituloRef} tabIndex={-1} className="text-base font-bold text-[color:var(--color-text-primary)] outline-none">
            {datos.compania.nombre}
          </h2>
          <p className={`mt-1 text-sm ${secundario}`}>
            {lista.length === 1 ? '1 programación abierta' : `${lista.length} programaciones abiertas`}
            {datos.correosCompania.length > 0 && (
              <> · Correos de la compañía: <span className="break-all">{datos.correosCompania.join(', ')}</span></>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {puedeHistorial && <button type="button" className={flitBtnSecondary} onClick={onHistorial}>Historial</button>}
          {puedeEditar && !tope && (
            <GradientButton onClick={onNueva}>Nueva programación</GradientButton>
          )}
        </div>
      </div>
      {tope && puedeEditar && (
        <InlineAlert tono="warn" titulo={`Tope de ${LIMITES_ENVIO_SOPORTES.maxProgramacionesAbiertas} programaciones abiertas.`}>
          <p className="m-0">Elimina una que ya no uses para crear otra.</p>
        </InlineAlert>
      )}
      <div className="mt-4 space-y-4" aria-label="Programaciones abiertas">
        {lista.map((v, i) => (
          <div key={v.id}>
            {lista.length > 1 && (
              <p className={`mb-2 text-xs font-semibold uppercase tracking-wide ${secundario}`}>
                {tituloProgramacion(v, i, lista.length)}
              </p>
            )}
            <FichaProgramacion
              v={v}
              correosCompania={datos.correosCompania}
              autogestionaImpuestos={datos.compania.autogestionaImpuestos}
              proximoEnvio={i === 0 ? datos.proximoEnvio : null}
              puedeEditar={puedeEditar}
              onEditar={() => onEditar(v.id)}
              onReanudar={() => onReanudar(v.id)}
              onPausar={() => onPausar(v.id)}
              onEliminar={(boton) => onEliminar(v.id, tituloProgramacion(v, i, lista.length), boton)}
            />
          </div>
        ))}
      </div>
    </FlitCard>
  );
}

export function HistorialConfigEnvios({ companiaId, nombre, abierto, onToggle }: {
  companiaId: number; nombre: string; abierto: boolean; onToggle: () => void;
}) {
  const [datos, setDatos] = useState<HistorialConfigEnvioSoportesRespuesta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    setError(null);
    setDatos(null);
    envioSoportesApi.historial(companiaId)
      .then((r) => { if (vivo) setDatos(r); })
      .catch((e) => { if (vivo) setError(copyErrorEnvios(e, 'No se pudo cargar el historial.')); });
    return () => { vivo = false; };
  }, [abierto, companiaId, nonce]);

  return (
    <FlitAcordeon titulo="Historial de la configuración" descripcion="Cada versión, de la más reciente a la más antigua"
      abierto={abierto} onToggle={onToggle}>
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className={`m-0 min-w-0 flex-1 text-sm font-semibold ${rojo}`}>{error}</p>
          <button type="button" className={flitBtnSecondary} onClick={() => setNonce((x) => x + 1)}>Reintentar</button>
        </div>
      ) : datos === null ? (
        <div role="status" aria-label="Cargando el historial" className="space-y-2">
          {[0, 1, 2].map((i) => <div key={i} className="kit-esqueleto h-8 w-full" />)}
        </div>
      ) : datos.versiones.length === 0 ? (
        <FlitEmpty>Esta compañía todavía no tiene versiones. Cuando se guarde la primera, aquí quedará cada cambio con quién lo hizo y cuándo.</FlitEmpty>
      ) : (
        <FlitTable label={`Historial de la configuración de ${nombre}`}>
          <thead>
            <FlitTr><FlitTh>Desde</FlitTh><FlitTh>Hasta</FlitTh><FlitTh>Estado</FlitTh><FlitTh>Qué cambió</FlitTh><FlitTh>Por</FlitTh></FlitTr>
          </thead>
          <tbody>
            {datos.versiones.map(({ version: v, creada, cambios }) => (
              <FlitTr key={v.id}>
                <td className={`whitespace-nowrap px-3 py-2 text-sm ${secundario}`}>{fechaCorta(v.vigenteDesde)}</td>
                <td className={`whitespace-nowrap px-3 py-2 text-sm ${secundario}`}>
                  {v.vigenteHasta === null ? <StatusChip tone="success">Vigente</StatusChip> : fechaCorta(v.vigenteHasta)}
                </td>
                <td className="px-3 py-2"><StatusChip tone={ESTADO_CONFIG[v.estado].tone}>{ESTADO_CONFIG[v.estado].texto}</StatusChip></td>
                <td className="px-3 py-2 text-sm text-[color:var(--color-text-primary)]">
                  {v.motivoCierre === 'eliminada' ? 'Eliminada' : creada ? 'Creada' : cambios.length ? cambios.map((c) => ETIQUETA_CAMPO_CONFIG[c]).join(' · ') : 'Sin cambios'}
                  {v.nombre?.trim() ? ` · ${v.nombre.trim()}` : ''}
                </td>
                <td className="px-3 py-2 text-sm">{v.fijadoPor?.nombre ?? 'FLITO'}</td>
              </FlitTr>
            ))}
          </tbody>
        </FlitTable>
      )}
    </FlitAcordeon>
  );
}
