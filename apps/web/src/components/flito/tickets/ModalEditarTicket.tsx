// Editar los datos del ticket (Épica #15202, §4.2). El título, el detalle y el sistema no se cambian. Solo se envía lo que la persona
// tocó: si otra cambió otro campo mientras tanto, guardar no lo devuelve a como estaba.
import { useEffect, useState, type ReactNode } from 'react';
import {
  TICKET_REFERENCIAS_MAX,
  type ClasificarTicketBody, type TicketCompaniaOpcionDto, type TicketDetalleDto, type TicketModuloOpcionDto, type TicketOpcionesDto,
} from '@operaciones/shared-types';
import FlitComboboxBuscable, { type EstadoBuscable } from '../../flit/FlitComboboxBuscable';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import { flitInp } from '../../flit/flitPageKit';
import { soporteApi } from '../../../lib/soporteApi';
import { Campo, ErrorDeCarga, Esqueleto, Pie, Selector, tenue, useCierreConTexto } from './piezas';
import { quienReporta } from './ticketsUi';

type Cambios = Omit<ClasificarTicketBody, 'version' | 'referencias'>;
const opc = (l: readonly { id: string; nombre: string }[]) => l.map((x) => ({ valor: x.id, texto: x.nombre }));
/** El valor actual se ofrece aunque ya no esté activo en el catálogo. */
const conActual = (l: { id: string; nombre: string }[], actual: { id: string; nombre: string } | null) =>
  opc(actual && !l.some((x) => x.id === actual.id) ? [actual, ...l] : l);
const REFERENCIA_MAX = 60;

function CampoCliente({ actual, onElegir }: { actual: { id: number; nombre: string } | null; onElegir: (c: TicketCompaniaOpcionDto | null) => void }) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [lista, setLista] = useState<TicketCompaniaOpcionDto[]>([]);
  const [estado, setEstado] = useState<EstadoBuscable>('pista');
  const [intento, setIntento] = useState(0);
  const buscado = texto.trim();

  useEffect(() => {
    if (buscado.length < 2) { setEstado('pista'); return undefined; }
    let vivo = true;
    setEstado('cargando');
    const t = window.setTimeout(() => {
      soporteApi.companias(buscado)
        .then((l) => { if (vivo) { setLista(l); setEstado('lista'); } })
        .catch(() => { if (vivo) setEstado('error'); });
    }, 300);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [buscado, intento]);

  return (
    <Campo rotulo="Cliente" opcional>
      {(p) => (
        <>
          <FlitComboboxBuscable id={p.id} etiquetaSeleccion={actual?.nombre ?? null} placeholder="Buscar un cliente" seleccionadoId={actual ? String(actual.id) : null}
            abierto={abierto} onAbiertoChange={setAbierto} texto={texto} onTextoChange={setTexto} estado={estado} truncado={false}
            opciones={lista.map((x) => ({ id: String(x.id), principal: x.nombre }))} onReintentar={() => setIntento((n) => n + 1)}
            onElegir={(id) => { onElegir(lista.find((x) => String(x.id) === id) ?? null); setAbierto(false); }}
            placeholderBusqueda="Nombre del cliente" ariaLabelBusqueda="Buscar un cliente por nombre" ariaLabelLista="Clientes" maxLength={100}
            copy={{
              pista: 'Escribe al menos dos letras.', cargando: 'Buscando…', error: 'No pudimos buscar.', sinResultados: 'Ningún cliente coincide.',
              anuncio: (n) => `${n} ${n === 1 ? 'cliente' : 'clientes'}`, truncado: '',
            }} />
          {actual && <button type="button" className="btn ghost sm mt-1 !h-auto !min-h-0 !px-0" onClick={() => onElegir(null)}>Quitar el cliente</button>}
        </>
      )}
    </Campo>
  );
}

export default function ModalEditarTicket({ ticket, opciones, onReintentarOpciones, falloOpciones, aviso, onGuardar, onCerrar }: {
  ticket: TicketDetalleDto; opciones: TicketOpcionesDto | null; falloOpciones: boolean; onReintentarOpciones: () => void;
  aviso?: ReactNode; onGuardar: (b: Omit<ClasificarTicketBody, 'version'>) => Promise<unknown>; onCerrar: () => void;
}) {
  const [cambios, setCambios] = useState<Cambios>({});
  const [compania, setCompania] = useState<TicketCompaniaOpcionDto | null>(null);
  const [tramite, setTramite] = useState<string | null>(null);
  const [errorTramite, setErrorTramite] = useState<string>();
  const [modulos, setModulos] = useState<TicketModuloOpcionDto[] | null>(null);
  const [falloModulos, setFalloModulos] = useState(false);
  const [intento, setIntento] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const sistemaId = ticket.sistema.id;

  useEffect(() => {
    let vivo = true;
    setFalloModulos(false);
    soporteApi.modulos(sistemaId).then((l) => { if (vivo) setModulos(l); }).catch(() => { if (vivo) setFalloModulos(true); });
    return () => { vivo = false; };
  }, [sistemaId, intento]);

  const poner = (c: Cambios) => setCambios((p) => ({ ...p, ...c }));
  const valor = (nuevo: string | null | undefined, actual: { id: string } | null) => (nuevo === undefined ? actual?.id : nuevo) ?? '';
  const moduloId = valor(cambios.moduloId, ticket.modulo);
  // Con otro módulo, el submódulo de antes ya no aplica; con el mismo, la API lo conserva.
  const submoduloId = valor(cambios.submoduloId, moduloId === (ticket.modulo?.id ?? '') ? ticket.submodulo : null);
  /** Volver al módulo que tenía deja los dos campos como estaban, sin nada que enviar. */
  const elegirModulo = (v: string) => setCambios(({ moduloId: _m, submoduloId: _s, ...resto }) => (
    v === (ticket.modulo?.id ?? '') ? resto : { ...resto, moduloId: v || null }));
  const tramiteActual = ticket.referencias.filter((r) => r.tipo === 'tramite').map((r) => r.valor).join(', ');
  const hayCambios = Object.keys(cambios).length > 0 || (tramite !== null && tramite.trim() !== tramiteActual);
  const { cerrar, confirmacion } = useCierreConTexto(hayCambios, onCerrar);

  const guardar = async () => {
    const valores = (tramite ?? '').split(',').map((v) => v.trim()).filter(Boolean);
    const otras = ticket.referencias.filter((r) => r.tipo !== 'tramite');
    if (valores.some((v) => v.length > REFERENCIA_MAX)) { setErrorTramite(`Cada dato admite hasta ${REFERENCIA_MAX} caracteres.`); return; }
    if (valores.length + otras.length > TICKET_REFERENCIAS_MAX) { setErrorTramite(`Admite hasta ${TICKET_REFERENCIAS_MAX} datos.`); return; }
    if (!hayCambios) { onCerrar(); return; }
    setOcupado(true);
    try {
      await onGuardar({
        ...cambios,
        ...(tramite !== null && tramite.trim() !== tramiteActual ? { referencias: [...otras, ...valores.map((v) => ({ tipo: 'tramite' as const, valor: v }))] } : {}),
      });
    } finally { setOcupado(false); }
  };

  const listo = opciones && modulos;
  return (
    <>
      <FlitModal title="Editar datos" antetitulo={`Ticket ${ticket.numero}`} icono="lista" wide onClose={cerrar} cierreBloqueado={ocupado}>
        {aviso && <div className="mb-4">{aviso}</div>}
        {!listo && (falloOpciones || falloModulos
          ? <ErrorDeCarga titulo="No pudimos cargar las opciones." onReintentar={() => { onReintentarOpciones(); setIntento((n) => n + 1); }} />
          : <Esqueleto etiqueta="Cargando las opciones" filas={3} />)}
        {listo && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Selector rotulo="Tipo" vacia="Sin tipo" valor={valor(cambios.tipoId, ticket.tipo)} onCambio={(v) => poner({ tipoId: v || null })}
              opciones={conActual(opciones.tipos.filter((x) => x.activo), ticket.tipo)} />
            <Selector rotulo="Área" vacia="Sin área" valor={valor(cambios.areaId, ticket.area)} onCambio={(v) => poner({ areaId: v || null })}
              opciones={conActual(opciones.areas.filter((x) => x.activo), ticket.area)} />
            <Selector rotulo="Prioridad" valor={cambios.prioridad ?? ticket.prioridad} onCambio={(v) => poner({ prioridad: v })}
              opciones={opciones.prioridades.filter((x) => x.activa || x.codigo === ticket.prioridad).map((x) => ({ valor: x.codigo, texto: x.nombre }))} />
            <CampoCliente actual={cambios.companiaId === undefined ? ticket.compania : cambios.companiaId === null ? null : compania}
              onElegir={(c) => { setCompania(c); poner({ companiaId: c?.id ?? null }); }} />
            <Selector rotulo="Módulo" vacia="Sin módulo" valor={moduloId}
              onCambio={elegirModulo}
              opciones={conActual(modulos.filter((x) => !x.padreId), ticket.modulo)} />
            <Selector rotulo="Submódulo" vacia="Sin submódulo" valor={submoduloId} deshabilitado={!moduloId} onCambio={(v) => poner({ submoduloId: v || null })}
              opciones={conActual(modulos.filter((x) => x.padreId && x.padreId === moduloId), moduloId === ticket.modulo?.id ? ticket.submodulo : null)} />
            <div className="sm:col-span-2">
              <Campo rotulo="Trámite" opcional ayuda="ID FLIT o placa. Si son varios, sepáralos con comas." error={errorTramite}>
                {(p) => <input {...p} className={flitInp} value={tramite ?? tramiteActual} onChange={(e) => { setTramite(e.target.value); setErrorTramite(undefined); }} />}
              </Campo>
            </div>
          </div>
        )}
        <p className={`m-0 mt-4 text-[0.8125rem] ${tenue}`}>
          El título y el detalle no se cambian: son lo que escribió {quienReporta(ticket.reportante.nombre)}. Cada cambio queda en la bitácora.
        </p>
        <Pie>
          <GradientButton variant="secondary" disabled={ocupado} onClick={cerrar}>Volver</GradientButton>
          <GradientButton disabled={!listo || ticket.estado === 'resuelto'} ocupado={ocupado} onClick={() => { void guardar(); }}>Guardar</GradientButton>
        </Pie>
      </FlitModal>
      {confirmacion}
    </>
  );
}
