// «Historial» (Épica #15021, bloque 5; spec §7.5, D-B5-3). Operaciones y el coordinador buscan una placa
// (`POST /historial/buscar`, la placa en el cuerpo) y ven una tarjeta por trámite. Debajo, plegado, «Todos los trámites
// aprobados» (`TabTramites` tal cual), que solo pide sus datos al abrirlo. La compañía no busca (el contrato la excluye,
// P-B5-5): su «Historial» es la tabla, abierta.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MAX_TRAMITES_HISTORIAL, type TramiteFilaLogistica } from '@operaciones/shared-types';
import { vacioConEnlace } from '../../../../lib/copyEnlace';
import { useAuth } from '../../../../lib/auth';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import GradientButton from '../../../flit/GradientButton';
import InlineAlert from '../../../flit/InlineAlert';
import Placa, { formatoPlaca } from '../../../flit/Placa';
import { ErrorVista, Vacio } from '../../../flit/Cargador';
import { FlitCard, flitBtnSecondarySm, flitInp } from '../../../flit/flitPageKit';
import TabTramites from '../TabTramites';
import { CabeceraEtapa } from '../piezasTramos';
import type { ConsolaLogistica } from '../etapas/useConsolaLogistica';
import TarjetaTramiteHistorial from './TarjetaTramiteHistorial';
import { AVISO_LIMITE, type HistorialPlaca } from './useHistorialPlaca';

const TINTA_1 = 'text-[color:var(--color-text-primary)]';
const TINTA_2 = 'text-[color:var(--color-text-secondary)]';

/** HU #13452: con enlace el vacío dice de quién son los trámites y no manda a sincronizar (operación interna). */
function vacioLogistica(tipoEnlace: Parameters<typeof vacioConEnlace>[1]): string {
  const conEnlace = vacioConEnlace('trámites aprobados', tipoEnlace);
  return conEnlace
    ? `${conEnlace} Los trámites en estado «Aprobado» aparecen aquí a la espera de su licencia de tránsito.`
    : 'No hay trámites aprobados. Sincroniza desde FLIT: los trámites en estado «Aprobado» aparecen aquí a la espera de su licencia de tránsito.';
}

function Esqueleto() {
  return (
    <div role="status" aria-busy="true" aria-label="Buscando la placa…" className="space-y-4">
      {[0, 1].map((i) => (
        <div key={i} className="card mt-0!" aria-hidden="true">
          <div className="kit-esqueleto h-5 w-64 max-w-full" />
          <div className="kit-esqueleto mt-2 h-3 w-80 max-w-full opacity-60" />
          {[0, 1].map((j) => <div key={j} className="kit-esqueleto mt-4 h-3 w-full opacity-60" />)}
        </div>
      ))}
    </div>
  );
}

export default function EtapaHistorial({ consola, historial: h }: { consola: ConsolaLogistica; historial: HistorialPlaca }) {
  const { tipoEnlace } = useAuth();
  const { c, tramites: tr, facetas: f } = consola;
  const busca = c.puedeBuscarHistorial;
  const [tabla, setTabla] = useState(!busca);
  const refCampo = useRef<HTMLInputElement>(null);
  const refResultado = useRef<HTMLHeadingElement>(null);

  // La tabla pide sus datos al abrirse (y sus empresas, si filtra); al volver a abrirla, en silencio.
  const { abrirTramites } = tr;
  const { asegurarFacetas } = f;
  useEffect(() => {
    if (!tabla) return;
    abrirTramites();
    if (c.puedeFiltrar) asegurarFacetas();
  }, [tabla, abrirTramites, asegurarFacetas, c.puedeFiltrar]);

  // Al terminar una búsqueda con resultado, el foco pasa a su título: el lector anuncia cuántos trámites hay.
  useEffect(() => {
    if (h.busquedas > 0 && h.fase === 'resultado') refResultado.current?.focus();
  }, [h.busquedas, h.fase]);

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (!h.buscar(h.placa)) refCampo.current?.focus();
  };
  const limpiar = () => { h.limpiar(); refCampo.current?.focus(); };
  const desdeTabla = (fila: TramiteFilaLogistica) => {
    if (!fila.placa) return;
    setTabla(false);
    h.buscar(fila.placa);
  };

  const empresas = f.facetas?.empresas ?? [];
  const tablaTramites = (
    <TabTramites
      data={tr.data} fallo={tr.falloTramites} refrescando={tr.refrescando} desactualizado={tr.tramitesDesactualizados}
      onReintentar={tr.cargarTramites} buscar={tr.buscar} onBuscar={tr.setBuscar} estados={tr.estadosSel} onEstado={tr.toggleEstado}
      empresa={tr.empresaSel} onEmpresa={tr.setEmpresaSel} empresas={empresas}
      // Con enlace y una sola compañía el selector no decide nada. Operaciones no pierde el suyo.
      mostrarEmpresa={!c.conEnlace || empresas.length > 1}
      conFiltro={tr.conFiltro} onLimpiar={tr.limpiarFiltros} vacio={vacioLogistica(tipoEnlace)}
      verPropietario={!c.esProveedor} verDetalle={c.puedeVerDocumento} puedeNovedad={c.puedeNovedad}
      onDetalle={(fila) => consola.verDetalle(fila.tramiteId)} onNovedad={consola.pedirNovedad}
      onHistorial={busca ? desdeTabla : undefined}
    />
  );

  if (!busca) {
    return (
      <div className="space-y-4">
        <CabeceraEtapa titulo="Historial" linea="Todos los trámites aprobados de su compañía, con su estado en la logística." />
        {tablaTramites}
      </div>
    );
  }

  const n = h.resultado?.tramites.length ?? 0;
  const error = h.errorCampo;
  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="Historial" linea="Busque una placa para ver sus trámites: dónde está cada documento, por dónde pasó y sus actas." />

      <FlitCard>
        <form role="search" aria-label="Historial por placa" onSubmit={enviar} noValidate className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-64">
            <label htmlFor="historial-placa" className={`mb-1.5 block text-[0.8125rem] font-semibold ${TINTA_1}`}>Placa</label>
            <input id="historial-placa" ref={refCampo} className={`${flitInp} uppercase tracking-wider`} value={h.placa}
              autoComplete="off" spellCheck={false} maxLength={10} inputMode="text"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'historial-placa-error historial-placa-ayuda' : 'historial-placa-ayuda'}
              onChange={(e) => h.cambiarPlaca(e.target.value)} />
          </div>
          <GradientButton type="submit" ocupado={h.fase === 'cargando'} className="max-sm:w-full">
            {h.fase === 'cargando' ? 'Buscando…' : 'Buscar'}
          </GradientButton>
          <p id="historial-placa-ayuda" className={`mx-0 mb-0 mt-0 w-full text-xs ${TINTA_2}`}>
            {c.esProveedor ? 'Aparecen los trámites de las compañías de su operación.' : 'Escriba la placa completa; los espacios y el guion no importan.'}
          </p>
          {error && (
            <p id="historial-placa-error" role="alert" className="mx-0 mb-0 mt-0 w-full text-sm font-semibold text-[color:var(--kit-rojo-texto)]">{error}</p>
          )}
        </form>
      </FlitCard>

      {h.limite && <InlineAlert tono="warn"><p className="m-0">{AVISO_LIMITE}</p></InlineAlert>}

      {h.fase === 'cargando' && <Esqueleto />}
      {h.fase === 'error' && (
        <FlitCard>
          <ErrorVista texto="No pudimos buscar la placa. Revise la conexión e intente de nuevo." onReintentar={() => { h.buscar(h.buscada); }} />
        </FlitCard>
      )}
      {h.fase === 'vacio' && (
        <FlitCard>
          <Vacio icono="historial-placa" texto={`No encontramos trámites de ${formatoPlaca(h.buscada)} en la logística.`}
            detalle={c.esProveedor
              ? 'Revise la placa. Aquí aparecen los trámites aprobados de las compañías de su operación.'
              : 'Revise la placa. Aquí aparecen los trámites aprobados de compañías con logística y los agregados a la cuenta.'}
            accion={<button type="button" className={flitBtnSecondarySm} onClick={limpiar}>Limpiar búsqueda</button>} />
        </FlitCard>
      )}
      {h.fase === 'resultado' && h.resultado && (
        <section aria-labelledby="historial-resultado" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Placa placa={h.buscada} />
            <h2 id="historial-resultado" ref={refResultado} tabIndex={-1} className={`m-0 mr-auto text-base font-semibold ${TINTA_1}`}>
              {n === 1 ? '1 trámite en la logística' : `${n} trámites en la logística, del más reciente al más antiguo`}
            </h2>
            <button type="button" className={flitBtnSecondarySm} onClick={limpiar}>Limpiar búsqueda</button>
          </div>
          {h.resultado.truncado && (
            <InlineAlert tono="info"><p className="m-0">Se muestran los {MAX_TRAMITES_HISTORIAL} trámites más recientes de esta placa.</p></InlineAlert>
          )}
          {h.resultado.tramites.map((t, i) => (
            <TarjetaTramiteHistorial key={t.tramiteId} t={t} primero={i === 0}
              puedeVerActa={c.permisosActas.ver} puedePdf={c.puedePdf}
              onVerActa={consola.verActa} onPdf={consola.descargarPdf} />
          ))}
        </section>
      )}

      {h.fase !== 'resultado' && h.fase !== 'cargando' && (
        <FlitAcordeon nivel={2} titulo="Todos los trámites aprobados" cantidad={tabla ? tr.data?.total : undefined}
          abierto={tabla} onToggle={() => setTabla((x) => !x)} testId="todos-los-tramites"
          resumen="La tabla general, con su estado en la logística. Filtre por placa, VIN o trámite FLIT, por estado o por empresa.">
          {tablaTramites}
        </FlitAcordeon>
      )}
    </div>
  );
}
