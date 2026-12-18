// Épica #14712, bloque 3 — lectura de la configuración vigente (UX §3.3) e historial de versiones (§3.5, calco de
// `pages/tarifas/HistorialTarifas.tsx`: se pide al abrir, cuatro estados). Una sola primaria: «Editar configuración».
import { useEffect, useState, type RefObject } from 'react';
import type {
  ConfigCompaniaEnvioSoportesRespuesta, ConfigEnvioSoportesDto, HistorialConfigEnvioSoportesRespuesta, OrigenDestinatarioEnvio,
} from '@operaciones/shared-types';
import GradientButton from '../../components/flit/GradientButton';
import InlineAlert from '../../components/flit/InlineAlert';
import StatusChip from '../../components/flit/StatusChip';
import FlitAcordeon from '../../components/flit/FlitAcordeon';
import { Fichas } from '../../components/flit/Bloques';
import { FlitCard, FlitEmpty, FlitTable, FlitTh, FlitTr, flitBtnSecondary } from '../../components/flit/flitPageKit';
import { envioSoportesApi } from '../../lib/api';
import {
  ESTADO_CONFIG, ETIQUETA_CAMPO_CONFIG, ETIQUETA_EMPAQUETADO_ENVIO, copyErrorEnvios, cuandoRelativo, etiquetaTipo, fechaCorta,
  fechaLarga, horaLarga,
} from '../../components/flito/envios/enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';
const rojo = 'text-[color:var(--kit-rojo-texto)]';

function textoOrigen(v: ConfigEnvioSoportesDto, correosCompania: string[], tipo: 'para' | 'cc'): string {
  const origenes: OrigenDestinatarioEnvio[] = tipo === 'para' ? v.paraOrigenes : v.ccOrigenes;
  const partes: string[] = [];
  if (origenes.includes('comprador')) partes.push('Correo del trámite');
  if (origenes.includes('compania')) partes.push(`Correos de la compañía (${correosCompania.length})`);
  if (origenes.includes('libre')) partes.push(...(tipo === 'para' ? v.paraLibres : v.ccLibres));
  return partes.length ? partes.join(' · ') : 'Nadie';
}

export function LecturaConfigEnvios({ datos, tituloRef, puedeEditar, puedeHistorial, onEditar, onReanudar, onPausar, onHistorial }: {
  datos: ConfigCompaniaEnvioSoportesRespuesta;
  tituloRef: RefObject<HTMLHeadingElement>;
  puedeEditar: boolean;
  puedeHistorial: boolean;
  onEditar: () => void;
  onReanudar: () => void;
  onPausar: () => void;
  onHistorial: () => void;
}) {
  const v = datos.vigente!;
  const e = ESTADO_CONFIG[v.estado];
  const autor = v.fijadoPor?.nombre ?? 'FLITO';
  const usuario = v.usuarioPrueba;
  return (
    <FlitCard>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 ref={tituloRef} tabIndex={-1} className="flex flex-wrap items-center gap-2 text-base font-bold text-[color:var(--color-text-primary)] outline-none">
            {datos.compania.nombre} <StatusChip tone={e.tone}>{e.texto}</StatusChip>
          </h2>
          <p className={`mt-1 text-sm ${secundario}`}>Vigente desde {fechaLarga(v.vigenteDesde)} · {autor}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {puedeHistorial && <button type="button" className={flitBtnSecondary} onClick={onHistorial}>Historial</button>}
          {puedeEditar && v.estado !== 'pausada' && <button type="button" className={flitBtnSecondary} onClick={onPausar}>Pausar envíos</button>}
        </div>
      </div>
      <div className="space-y-4">
        {v.estado === 'pausada' && (
          <InlineAlert tono="warn" titulo={`Envíos pausados desde el ${fechaLarga(v.vigenteDesde)} por ${autor}.`}>
            <p className="m-0">No sale ningún correo de esta compañía, ni automático ni a mano.</p>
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
              En prueba: todo sale solo a {usuario?.nombre ?? 'el usuario de prueba'}, con «[PRUEBA]» en el asunto. Cuando estés conforme, cámbiala a Activa.
            </p>
          </InlineAlert>
        )}
        <Fichas items={[
          { etiqueta: 'Soportes', valor: v.tiposSoporte.map(etiquetaTipo).join(' · ') },
          { etiqueta: 'Para', valor: <span className="break-all">{textoOrigen(v, datos.correosCompania, 'para')}</span> },
          { etiqueta: 'CC', valor: <span className="break-all">{textoOrigen(v, datos.correosCompania, 'cc')}</span> },
          { etiqueta: 'Asunto', valor: <span className="break-words">{v.asuntoPlantilla}</span> },
          { etiqueta: 'Envío manual', valor: ETIQUETA_EMPAQUETADO_ENVIO[v.empaquetadoManualDefecto] },
          { etiqueta: 'Horas', valor: `${v.horas.map(horaLarga).join(' · ')} (${v.horas.length} al día, hora Colombia)` },
          { etiqueta: 'Usuario de prueba', valor: usuario?.nombre ?? 'Sin usuario de prueba' },
          { etiqueta: 'Correos de la compañía', valor: datos.correosCompania.length ? <span className="break-all">{datos.correosCompania.join(', ')}</span> : 'Ninguno' },
        ]} />
        <p className={`m-0 text-sm ${secundario}`}>{ETIQUETA_EMPAQUETADO_ENVIO[v.empaquetadoManualDefecto]} con los soportes elegidos en cada envío manual.</p>
        {datos.proximoEnvio && v.estado === 'activa' && (
          <p className="m-0 text-sm text-[color:var(--color-text-primary)]">Próximo envío automático: {cuandoRelativo(datos.proximoEnvio)}</p>
        )}
        {datos.proximoEnvio && v.estado === 'en_prueba' && (
          <p className="m-0 text-sm text-[color:var(--color-text-primary)]">
            Próximo envío de prueba: {cuandoRelativo(datos.proximoEnvio)}{usuario ? ` (solo a ${usuario.nombre})` : ''}.
          </p>
        )}
        {puedeEditar && (
          <div className="flex justify-end">
            <GradientButton className="w-full sm:w-auto" onClick={onEditar}>Editar configuración</GradientButton>
          </div>
        )}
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
                  {creada ? 'Creada' : cambios.length ? cambios.map((c) => ETIQUETA_CAMPO_CONFIG[c]).join(' · ') : 'Sin cambios'}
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
