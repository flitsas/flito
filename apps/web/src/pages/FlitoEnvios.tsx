// FLITO — Envío de soportes (Épica #14712, bloque 4; PageSlug `flito_envios`). Bandeja de los trámites cuyas compañías
// tienen envío configurado: qué falta, qué salió o falló, y envío a mano de lo marcado. UX
// `docs/ux/epica-14712-envio-soportes-correo.md` §2 y maqueta aprobada (`docs/ux/mockups/epica-14712-envios-*`).
//
// Datos solo por `envioSoportesApi` (`lib/api.ts`). Regla 14: placa / ID FLIT viajan en el BODY de
// `POST …/bandeja/buscar`; la URL de la página no lleva filtros ni PII. Las acciones se muestran por función de permiso
// (las mismas literales que exige el API); sin la función, la acción no existe (ausencia, no botón muerto).
//
// Desviaciones de la maqueta, forzadas por el contrato: compañía y soporte que falta son de elección única (el body
// lleva un `companiaId` y un `tipoFalta`); «Último envío» es «desde» (hoy / 7 / 30 días), no un rango; el filtro
// «Correo del comprador» no existe en el API (la fila sí dice «Sin correo del comprador»). El ID abre el registro de
// envíos en una modal propia (la fila de la bandeja no trae lo que pide `ModalDetalleTramite`).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LIMITES_BANDEJA_ENVIO_SOPORTES, TIPOS_SOPORTE_ENVIO,
  type AvisosEnvioSoportesRespuesta, type BandejaEnvioSoportesRespuesta, type CompaniaConfigEnvioSoportes,
  type FilaBandejaEnvioSoportes, type SegmentoBandejaEnvioSoportes, type TipoSoporteEnvio,
} from '@operaciones/shared-types';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import GradientButton, { claseBoton } from '../components/flit/GradientButton';
import InlineAlert from '../components/flit/InlineAlert';
import CampoFiltro, { type OpcionFiltro } from '../components/flit/CampoFiltro';
import FiltroSegmentado from '../components/flit/FiltroSegmentado';
import FlitModal from '../components/flit/FlitModal';
import Paginacion from '../components/flit/Paginacion';
import { FlitEmpty, flitInp } from '../components/flit/flitPageKit';
import { useAuth } from '../lib/auth';
import { envioSoportesApi } from '../lib/api';
import { FN_ENVIOS, etiquetaTipo, inicioDiaBogota } from '../components/flito/envios/enviosUi';
import ModalReenviar from '../components/flito/envios/ModalReenviar';
import SeccionEnvios from '../components/flito/tramites/detalle/SeccionEnvios';
import TablaBandeja, { bloqueoFila, nombreFila } from './envios/TablaBandeja';
import AvisosEnvios from './envios/AvisosEnvios';
import { ModalEnviar, ModalProbar } from './envios/ModalesBandeja';

type Segmento = SegmentoBandejaEnvioSoportes | 'todos';
type Desde = '' | 'hoy' | '7' | '30';

const ETIQUETA_SEGMENTO: Record<Segmento, string> = {
  por_enviar: 'Por enviar', faltan: 'Faltan soportes', en_cola: 'En cola', enviado: 'Enviados', con_problema: 'Con problema', todos: 'Todos',
};
const ORDEN: Segmento[] = ['por_enviar', 'faltan', 'en_cola', 'enviado', 'con_problema', 'todos'];
const OPC_FALTA: OpcionFiltro[] = [{ value: '', label: 'Todos' }, ...TIPOS_SOPORTE_ENVIO.map((t) => ({ value: t, label: etiquetaTipo(t) }))];
const OPC_DESDE: OpcionFiltro[] = [
  { value: '', label: 'Cualquier fecha' }, { value: 'hoy', label: 'Hoy' },
  { value: '7', label: 'Últimos 7 días' }, { value: '30', label: 'Últimos 30 días' },
];
const DIAS: Record<Exclude<Desde, ''>, number> = { hoy: 0, 7: 7, 30: 30 };
const n = (x: number) => x.toLocaleString('es-CO');
const plural = (k: number, uno: string, varios: string) => (k === 1 ? uno : varios);

type Modal = null | { tipo: 'enviar' } | { tipo: 'probar' | 'reenviar' | 'envios'; fila: FilaBandejaEnvioSoportes };

export default function FlitoEnvios() {
  const { hasFuncion } = useAuth();
  const puede = {
    enviar: hasFuncion(FN_ENVIOS.enviar), reenviar: hasFuncion(FN_ENVIOS.reenviar), probar: hasFuncion(FN_ENVIOS.probar),
    registro: hasFuncion(FN_ENVIOS.registro), avisos: hasFuncion(FN_ENVIOS.avisos), reconocer: hasFuncion(FN_ENVIOS.reconocer),
    config: hasFuncion(FN_ENVIOS.configVer),
  };

  const [segmento, setSegmento] = useState<Segmento>('por_enviar');
  const [companiaId, setCompaniaId] = useState('');
  const [tipoFalta, setTipoFalta] = useState<'' | TipoSoporteEnvio>('');
  const [desde, setDesde] = useState<Desde>('');
  const [texto, setTexto] = useState('');
  const [textoBuscado, setTextoBuscado] = useState('');
  const [pagina, setPagina] = useState(1);
  const [nonce, setNonce] = useState(0);
  const [datos, setDatos] = useState<BandejaEnvioSoportesRespuesta | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'error' | 'ok'>('cargando');
  const [marcados, setMarcados] = useState<Map<string, FilaBandejaEnvioSoportes>>(new Map());
  const [companias, setCompanias] = useState<CompaniaConfigEnvioSoportes[]>([]);
  const [avisos, setAvisos] = useState<AvisosEnvioSoportesRespuesta | null>(null);
  const [nonceAvisos, setNonceAvisos] = useState(0);
  const [modal, setModal] = useState<Modal>(null);
  const pedido = useRef(0);

  // Búsqueda con respiro: no se pide la bandeja por cada tecla.
  useEffect(() => {
    const t = window.setTimeout(() => setTextoBuscado(texto.trim()), 350);
    return () => window.clearTimeout(t);
  }, [texto]);

  const limpiarSeleccion = () => setMarcados(new Map());
  // Cualquier cambio de filtro vuelve a la página 1 y suelta la selección (lo marcado podría dejar de verse).
  const filtrar = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPagina(1); limpiarSeleccion(); };

  useEffect(() => {
    const id = ++pedido.current;
    setEstado('cargando');
    envioSoportesApi.bandeja({
      segmento: segmento === 'todos' ? undefined : segmento,
      companiaId: companiaId ? Number(companiaId) : undefined,
      tipoFalta: tipoFalta || undefined,
      texto: textoBuscado || undefined,
      ultimoEnvioDesde: desde ? inicioDiaBogota(DIAS[desde]) : undefined,
      pagina,
      tamano: LIMITES_BANDEJA_ENVIO_SOPORTES.tamanoDefecto,
    })
      .then((r) => { if (id === pedido.current) { setDatos(r); setEstado('ok'); } })
      .catch(() => { if (id === pedido.current) setEstado('error'); });
  }, [segmento, companiaId, tipoFalta, textoBuscado, desde, pagina, nonce]);

  useEffect(() => {
    if (!puede.config) return;
    envioSoportesApi.companias().then((r) => setCompanias(r.companias)).catch(() => setCompanias([]));
  }, [puede.config]);

  useEffect(() => {
    if (!puede.avisos) return;
    let vivo = true;
    envioSoportesApi.avisos().then((r) => { if (vivo) setAvisos(r); }).catch(() => { if (vivo) setAvisos(null); });
    return () => { vivo = false; };
  }, [puede.avisos, nonceAvisos]);

  const refrescar = useCallback(() => { setNonce((x) => x + 1); setNonceAvisos((x) => x + 1); }, []);
  const opcCompania: OpcionFiltro[] = useMemo(() => [
    { value: '', label: 'Todas' },
    ...companias.filter((c) => c.estado).map((c) => ({ value: String(c.id), label: c.nombre })),
  ], [companias]);
  const nombreCompania = (id: number) => companias.find((c) => c.id === id)?.nombre
    ?? datos?.filas.find((f) => f.companiaId === id)?.companiaNombre ?? null;

  const hayFiltro = !!companiaId || !!tipoFalta || !!desde || texto.trim() !== '';
  const limpiar = () => { setCompaniaId(''); setTipoFalta(''); setDesde(''); setTexto(''); setTextoBuscado(''); setPagina(1); limpiarSeleccion(); };
  const cambiarSegmento = filtrar<Segmento>(setSegmento);

  const filas = datos?.filas ?? [];
  const total = datos?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / (datos?.tamano || LIMITES_BANDEJA_ENVIO_SOPORTES.tamanoDefecto)));
  const k = marcados.size;
  const marcadas = [...marcados.values()];
  const enPrueba = marcadas.filter((f) => f.estadoConfig === 'en_prueba').length;
  const yaEnviados = marcadas.filter((f) => f.ultimoEnvio?.resultado === 'enviado' && f.ultimoEnvio.modo === 'real').length;
  const desajuste = [
    enPrueba > 0 && `De los ${k} marcados, ${enPrueba} ${plural(enPrueba, 'es de una compañía que está', 'son de compañías que están')} en prueba: ${plural(enPrueba, 'ese va', 'esos van')} solo a su usuario de prueba.`,
    yaEnviados > 0 && `${yaEnviados} ya se ${plural(yaEnviados, 'había enviado: sale', 'habían enviado: salen')} otra vez.`,
  ].filter(Boolean).join(' ');

  const alternar = (f: FilaBandejaEnvioSoportes) => setMarcados((m) => {
    const x = new Map(m);
    if (x.has(f.tramiteId)) x.delete(f.tramiteId); else x.set(f.tramiteId, f);
    return x;
  });
  const marcarPagina = (marcar: boolean) => setMarcados((m) => {
    const x = new Map(m);
    filas.filter((f) => !bloqueoFila(f)).forEach((f) => (marcar ? x.set(f.tramiteId, f) : x.delete(f.tramiteId)));
    return x;
  });

  const sinConfigurar = estado === 'ok' && datos?.hayConfiguradas === false;
  const conteo = (s: Segmento) => (datos ? (datos.conteos as Record<Segmento, number>)[s] ?? 0 : null);

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-5 lg:gap-6">
      <PageHeaderCard title="Envío de soportes" icono="flito-envios" miga={[]}
        subtitle="Los soportes de cada trámite salen por correo según la configuración de su compañía. Aquí ves qué falta, qué salió y envías a mano."
        actions={puede.config ? <Link to="/flito/envios/config" className={claseBoton('secondary')}>Configuración de envíos</Link> : undefined} />

      <div className="space-y-2 empty:hidden">
        {!sinConfigurar && (
          <AvisosEnvios avisos={avisos} nombreCompania={nombreCompania} puedeReconocer={puede.reconocer} puedeVerConfig={puede.config}
            onVer={(s) => cambiarSegmento(s)} onCambio={() => setNonceAvisos((x) => x + 1)} />
        )}
      </div>

      {sinConfigurar ? (
        <FlitEmpty>
          <p className="m-0">Todavía ninguna compañía tiene envío de soportes configurado. Cuando configures una, sus trámites aparecen aquí.</p>
          {puede.config && <Link to="/flito/envios/config" className={claseBoton('secondary', 'md', 'mt-3')}>Configurar envíos</Link>}
        </FlitEmpty>
      ) : (
        <section aria-labelledby="titulo-envios" className="space-y-3">
          <div className={k > 0 ? 'barra-tabla' : undefined} data-modo={k > 0 ? 'seleccion' : undefined}>
            {k > 0 ? (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h2 id="titulo-envios" className="m-0 mr-auto text-lg font-semibold text-[color:var(--color-text-primary)]">
                    <span className="max-sm:sr-only">Trámites ({n(total)}) · </span>
                    <span aria-live="polite">{k} {plural(k, 'marcado', 'marcados')}</span>
                  </h2>
                  <GradientButton variant="secondary" onClick={limpiarSeleccion}>Quitar selección</GradientButton>
                  <GradientButton className="w-full sm:w-auto" onClick={() => setModal({ tipo: 'enviar' })}>Enviar soportes ({k})</GradientButton>
                </div>
                {desajuste && <p className="barra-tabla__desajuste">{desajuste}</p>}
              </>
            ) : (
              <h2 id="titulo-envios" className="m-0 text-lg font-semibold text-[color:var(--color-text-primary)]">
                Trámites{datos && estado !== 'error' && <> ({n(total)})</>}
              </h2>
            )}
          </div>

          <FiltroSegmentado<Segmento> ariaLabel="Filtrar por estado de envío" valor={segmento} onCambio={cambiarSegmento}
            opciones={ORDEN.map((s) => {
              const c = conteo(s);
              return { valor: s, etiqueta: c === null ? ETIQUETA_SEGMENTO[s] : `${ETIQUETA_SEGMENTO[s]} ${n(c)}` };
            })} />

          <div className="flex flex-wrap items-end gap-3" role="group" aria-label="Filtros de la bandeja de envíos">
            {puede.config && (
              <div className="w-full sm:w-auto sm:min-w-[200px]">
                <CampoFiltro tipo="unica" rotulo="Compañía" opciones={opcCompania} valor={companiaId} onCambio={filtrar(setCompaniaId)} />
              </div>
            )}
            <div className="w-full sm:w-auto sm:min-w-[200px]">
              <CampoFiltro tipo="unica" rotulo="Soporte que falta" opciones={OPC_FALTA} valor={tipoFalta}
                onCambio={filtrar((v: string) => setTipoFalta(v as '' | TipoSoporteEnvio))} />
            </div>
            <div className="w-full sm:w-auto sm:min-w-[200px]">
              <CampoFiltro tipo="unica" rotulo="Último envío" opciones={OPC_DESDE} valor={desde}
                onCambio={filtrar((v: string) => setDesde(v as Desde))} />
            </div>
            <div className="w-full sm:w-auto sm:min-w-[200px]">
              <input type="search" className={flitInp} aria-label="Buscar por placa o ID FLIT" placeholder="Placa o ID FLIT"
                maxLength={LIMITES_BANDEJA_ENVIO_SOPORTES.maxTexto} value={texto}
                onChange={(e) => { setTexto(e.target.value); setPagina(1); limpiarSeleccion(); }} />
            </div>
            {hayFiltro && <GradientButton variant="ghost" size="sm" onClick={limpiar}>Limpiar</GradientButton>}
          </div>

          {estado === 'cargando' ? (
            <div role="status" aria-label="Cargando la bandeja de envíos" data-kit="esqueleto" className="space-y-2">
              {[0, 1, 2, 3, 4].map((i) => <div key={i} className="kit-esqueleto h-12 w-full" />)}
            </div>
          ) : estado === 'error' ? (
            <InlineAlert tono="danger" titulo="No pudimos cargar la bandeja de envíos."
              accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setNonce((x) => x + 1)}>Reintentar</button>}>
              <p className="m-0">Revisa tu conexión y vuelve a intentarlo.</p>
            </InlineAlert>
          ) : filas.length === 0 ? (
            hayFiltro ? (
              <FlitEmpty>Ningún trámite coincide con el filtro. Quita algún filtro o usa «Limpiar».</FlitEmpty>
            ) : segmento === 'por_enviar' ? (
              <FlitEmpty>
                <p className="m-0">
                  No hay trámites por enviar. Un trámite queda listo cuando tiene todos los soportes que pide la configuración de su
                  compañía; los que esperan un soporte están en «Faltan soportes».
                </p>
                <button type="button" className={claseBoton('secondary', 'md', 'mt-3')} onClick={() => cambiarSegmento('faltan')}>Ver los que faltan</button>
              </FlitEmpty>
            ) : (
              <FlitEmpty>No hay trámites en «{ETIQUETA_SEGMENTO[segmento]}».</FlitEmpty>
            )
          ) : (
            <>
              <TablaBandeja filas={filas} marcados={marcados} onAlternar={alternar} onMarcarPagina={marcarPagina}
                acciones={{
                  puedeMarcar: puede.enviar,
                  verEnvios: puede.registro ? (f) => setModal({ tipo: 'envios', fila: f }) : undefined,
                  probar: puede.probar ? (f) => setModal({ tipo: 'probar', fila: f }) : undefined,
                  reenviar: puede.reenviar ? (f) => setModal({ tipo: 'reenviar', fila: f }) : undefined,
                }} />
              <Paginacion total={total} page={pagina} totalPaginas={totalPaginas} sustantivo="trámites" singular="trámite"
                onPrev={() => setPagina((p) => Math.max(1, p - 1))} onNext={() => setPagina((p) => Math.min(totalPaginas, p + 1))} />
            </>
          )}
        </section>
      )}

      {modal?.tipo === 'enviar' && (
        <ModalEnviar marcadas={marcadas} puedeVerConfig={puede.config} onClose={() => setModal(null)}
          onHecho={() => { setModal(null); limpiarSeleccion(); refrescar(); }} />
      )}
      {modal?.tipo === 'probar' && <ModalProbar fila={modal.fila} puedeVerConfig={puede.config} onClose={() => setModal(null)} />}
      {modal?.tipo === 'reenviar' && (
        <ModalReenviar tramiteId={modal.fila.tramiteId} idFlit={modal.fila.idFlit} placa={modal.fila.placa}
          puedeVerDestinatarios={puede.registro} onClose={() => setModal(null)} onHecho={() => { setModal(null); refrescar(); }} />
      )}
      {modal?.tipo === 'envios' && (
        <FlitModal title={`Envíos de ${nombreFila(modal.fila)}`} icono="correo" wide onClose={() => setModal(null)}>
          {/* Sin «Reenviar» aquí: el ⋮ de la fila ya lo ofrece y un diálogo encima de otro rompe la trampa de foco. */}
          <SeccionEnvios id="envios-bandeja" tramiteId={modal.fila.tramiteId} idFlit={modal.fila.idFlit} puedeVer={puede.registro}
            puedeReenviar={false} puedeVerConfig={puede.config} />
        </FlitModal>
      )}
    </div>
  );
}
