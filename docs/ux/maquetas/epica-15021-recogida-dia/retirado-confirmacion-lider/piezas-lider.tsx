// RETIRADO el 2026-12-12 · NO SE USA NI SE COMPILA. Archivo de la confirmación del líder de logística, descartada.
// Decisión confirmada por David (2026-12-12): Operaciones elige el mensajero al mandar cada recogida y el líder no
// confirma nada. Spec v1 de esta vista: especificacion-v1-lider.md (en esta carpeta).
// Aquí quedan, tal como estaban, las piezas y constantes que usaba HoyLider.tsx y que ya
// no existen en ../piezas.tsx ni en ../mocks.ts. Para volver a montarlo: reponer estas exportaciones allá, cambiar
// `d.envio` por `d.recogida` en HoyLider.tsx y montarlo en Consola.tsx con `rol=lider`.
import { useState, type ReactNode, type RefObject } from 'react';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import FlitModal from '@/components/flit/FlitModal';
import InlineAlert from '@/components/flit/InlineAlert';
import { FlitCard, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import {
  FECHA, MENSAJEROS, UMBRAL, lista, mensajeroConProveedor, nombreMensajero, nombreOrganismo, nombreOt, nombreProveedor,
  otId, otPartes, plural, type Doc, type Mensajero,
} from '../mocks';

const TINTA_2 = 'text-[color:var(--color-text-secondary)]';

/* ── Constantes que estaban en mocks.ts ────────────────────────────────────────────────────────────────────── */

export const HORA_ENVIO = '7:12 a. m.';
export const LIDER = 'Líder Demo';
/** `enlace=proveedor`: el líder es usuario de un proveedor y solo ve sus OT (frontera de ADR-0039). */
export const ENLACE_PROVEEDOR = new URLSearchParams(location.search).get('enlace') === 'proveedor';
export const PROVEEDOR_DEL_LIDER = 'andina';
/** El último mensajero que fue a cada OT (dec. 23): la recogida llegaba al líder preasignada con esto. */
export const SUGERIDOS: Record<string, string> = {
  [otId('loma-verde', 'andina')]: 'bruno',
  [otId('loma-verde', 'valle')]: 'diego',
  [otId('puerto-arena', 'andina')]: 'ana',
  [otId('santa-brisa', 'valle')]: 'carla',
  [otId('valle-claro', 'andina')]: 'ana',
  [otId('valle-claro', 'valle')]: 'carla',
};

/*
 * Lado de Operaciones cuando confirmaba el líder (v2 intermedia, parámetro `asigna=lider`):
 *   · «Enviar recogida» mandaba lo marcado SIN mensajero; toast «N documentos enviados a recoger. El líder de logística ya
 *     puede asignar los mensajeros.»
 *   · Chip de la cabecera: «Enviada · por asignar» → «Asignada en parte» (un proveedor confirmó) → «Asignada».
 *   · Línea: «Enviada a las 7:12 a. m. por Operador Demo. Falta confirmar los mensajeros de Logística Andina y Mensajería
 *     del Valle.» / «… Logística Andina (Líder Demo, 7:31 a. m.) ya confirmó sus mensajeros; falta Mensajería del Valle.»
 *   · Botón «Asignar mensajeros» (D3: confirma cualquiera con la función de asignar, incluido admin, y queda quién) que
 *     abría ModalAsignar con todas las OT; en la tabla de lo enviado, el mensajero salía como «Ana Prueba (sugerido)»
 *     hasta que su proveedor confirmara.
 * Recuadro «Qué está viendo» del líder: 1 «Operaciones envía lo que se recoge» (solo llega lo que Operaciones marcó y
 * envió) · 2 «Usted confirma el mensajero» (cada OT ofrece los mensajeros de su proveedor, con el último que fue a ese
 * organismo marcado) · 3 «Lo no enviado no le llega» (queda pendiente para la siguiente recogida, con sus días contados).
 */

/* ── Piezas que estaban en piezas.tsx ─────────────────────────────────────────────────────────────────────── */

/** Versión anterior de la cabecera (con chip de estado, acción a la derecha y foco en el título). */
export function CabeceraRecogida({ chip, linea, accion, tituloRef }: {
  chip?: ReactNode; linea: ReactNode; accion?: ReactNode; tituloRef?: RefObject<HTMLHeadingElement>;
}) {
  return (
    <FlitCard>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-[1_1_28rem]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 ref={tituloRef} tabIndex={-1} className="m-0 text-lg font-semibold text-[color:var(--color-text-primary)] outline-none">
              Recogida del {FECHA}
            </h2>
            {chip}
          </div>
          <p className={`mb-0 mt-1.5 max-w-[78ch] text-sm ${TINTA_2}`}>{linea}</p>
        </div>
        {accion && <div className="flex w-full flex-wrap gap-2 sm:w-auto">{accion}</div>}
      </div>
    </FlitCard>
  );
}

/** Dos líneas: la principal y una secundaria en tinta 2. */
function DosLineas({ arriba, abajo }: { arriba: ReactNode; abajo: ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block">{arriba}</span>
      <span className={`block text-xs ${TINTA_2}`}>{abajo}</span>
    </span>
  );
}

/** Botonera de diálogo: en celular se apila con la primaria arriba (mismo patrón que `MotivoModal`). */
function Botonera({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

export interface FilaAsignacion { ot: string; docs: Doc[] }
export type Mapa = Record<string, string>;

/** Una fila por OT. Cada OT ofrece SOLO los mensajeros de su proveedor y el selector muestra nombre y proveedor (dec. 6). */
export function TablaAsignacion({ filas, asignacion, referencia, faltan, ocupado, mensajeros = MENSAJEROS, onCambiar, onVerDocumentos, ariaLabel, compacta = false }: {
  filas: FilaAsignacion[]; asignacion: Mapa; referencia: Mapa; faltan: string[]; ocupado: boolean;
  mensajeros?: Mensajero[]; onCambiar: (ot: string, mensajero: string) => void; onVerDocumentos?: (ot: string) => void;
  ariaLabel: string;
  /** En el modal de Operaciones: los documentos van bajo la OT para que el selector quepa con nombre y proveedor. */
  compacta?: boolean;
}) {
  const resumenDocs = (f: FilaAsignacion) => {
    const alerta = f.docs.filter((d) => d.dias >= UMBRAL).length;
    return [plural(f.docs.length, 'documento', 'documentos'), alerta ? `${alerta} con alerta` : ''].filter(Boolean).join(' · ');
  };
  const columnas: ColumnaTabla<FilaAsignacion>[] = [
    {
      key: 'ot', header: 'OT', render: (f) => {
        const p = otPartes(f.ot);
        return (
          <DosLineas arriba={<span className="font-semibold">{nombreOrganismo(p.organismo)}</span>}
            abajo={compacta ? `${nombreProveedor(p.proveedor)} · ${resumenDocs(f)}` : nombreProveedor(p.proveedor)} />
        );
      },
    },
    ...(compacta ? [] : [{
      key: 'documentos', header: 'Documentos', render: (f: FilaAsignacion) => {
        const alerta = f.docs.filter((d) => d.dias >= UMBRAL).length;
        const previos = f.docs.filter((d) => d.dias >= 2).length;
        const detalle = alerta ? `${alerta} con alerta` : previos ? `${previos} de días anteriores` : '';
        return <span className="tabular-nums">{f.docs.length}{detalle && ` · ${detalle}`}</span>;
      },
    }]),
    {
      key: 'mensajero', header: 'Mensajero', className: 'min-w-[16rem]', render: (f) => {
        const p = otPartes(f.ot);
        const propios = mensajeros.filter((m) => m.proveedor === p.proveedor);
        const valor = asignacion[f.ot] ?? '';
        const ref = referencia[f.ot] ?? '';
        const falta = faltan.includes(f.ot) && !valor;
        const idAyuda = `ayuda-${f.ot}`;
        const ayuda = propios.length === 0 ? `${nombreProveedor(p.proveedor)} no tiene mensajeros activos.`
          : falta ? 'Elija un mensajero.'
            : valor && ref && valor !== ref ? `Cambiado · antes iba ${nombreMensajero(ref)}`
              : !ref && !valor ? 'Nadie fue la última vez: elija uno.' : null;
        return (
          <div className="min-w-0">
            <select className={flitInp} aria-label={`Mensajero para ${nombreOt(f.ot)}`} value={valor}
              disabled={ocupado || propios.length === 0} aria-invalid={falta || undefined}
              aria-describedby={ayuda ? idAyuda : undefined} onChange={(e) => onCambiar(f.ot, e.target.value)}>
              <option value="">Elija un mensajero</option>
              {propios.map((m) => <option key={m.id} value={m.id}>{mensajeroConProveedor(m)}</option>)}
            </select>
            {ayuda && (
              <p id={idAyuda} className={`mb-0 mt-1 text-xs ${falta ? 'font-semibold text-[color:var(--flit-danger-ink)]' : TINTA_2}`}>{ayuda}</p>
            )}
          </div>
        );
      },
    },
    ...(onVerDocumentos ? [{
      key: 'ver', header: <span className="sr-only">Documentos de la OT</span>, etiqueta: 'Documentos de la OT', acciones: true,
      render: (f: FilaAsignacion) => (
        <button type="button" className={flitBtnSecondarySm} aria-label={`Ver documentos de ${nombreOt(f.ot)}`} onClick={() => onVerDocumentos(f.ot)}>
          Ver documentos
        </button>
      ),
    }] : []),
  ];
  return <DataTable ariaLabel={ariaLabel} columnas={columnas} filas={filas} getKey={(f) => f.ot} />;
}

/** «Carga de hoy»: por mensajero, cuántas OT y documentos lleva; lo que no tiene mensajero va al final. */
export function textoCarga(filas: FilaAsignacion[], asignacion: Mapa): string {
  const carga = new Map<string, { ots: number; documentos: number }>();
  for (const f of filas) {
    const k = asignacion[f.ot] || '';
    const c = carga.get(k) ?? { ots: 0, documentos: 0 };
    carga.set(k, { ots: c.ots + 1, documentos: c.documentos + f.docs.length });
  }
  return [...carga.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : nombreMensajero(a).localeCompare(nombreMensajero(b))))
    .map(([k, c]) => {
      const m = MENSAJEROS.find((x) => x.id === k);
      const quien = m ? `${m.nombre} (${nombreProveedor(m.proveedor)})` : 'Sin mensajero';
      return `${quien}: ${c.ots} OT y ${plural(c.documentos, 'documento', 'documentos')}`;
    })
    .join(' · ');
}

/** Validación al confirmar: devuelve las OT sin mensajero (y el texto del aviso). */
export function faltantes(filas: FilaAsignacion[], asignacion: Mapa) {
  const sin = filas.filter((f) => !asignacion[f.ot]).map((f) => f.ot);
  const nombres = sin.map(nombreOt);
  const texto = nombres.length === 1 ? `Falta elegir el mensajero de ${nombres[0]}.`
    : `Falta elegir el mensajero de ${nombres.length} OT: ${lista(nombres)}.`;
  return { sin, texto };
}

/**
 * D3 (decisión de David): confirma cualquiera con la función de asignar, incluido admin, y queda registrado quién.
 * Operaciones lo hacía desde aquí, con la misma tabla del líder y todas las OT de todos los proveedores.
 */
export function ModalAsignar({ filas, inicial, referencia, onCerrar, onConfirmado }: {
  filas: FilaAsignacion[]; inicial: Mapa; referencia: Mapa; onCerrar: () => void; onConfirmado: (asignacion: Mapa) => void;
}) {
  const [asignacion, setAsignacion] = useState<Mapa>({ ...inicial });
  const [faltan, setFaltan] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const aviso = faltan.length ? faltantes(filas.filter((f) => faltan.includes(f.ot)), asignacion).texto : '';
  const confirmar = () => {
    const { sin } = faltantes(filas, asignacion);
    setFaltan(sin);
    if (sin.length) {
      document.querySelector<HTMLElement>(`select[aria-label="Mensajero para ${nombreOt(sin[0])}"]`)?.focus();
      return;
    }
    setOcupado(true);
    window.setTimeout(() => { setOcupado(false); onConfirmado(asignacion); }, 700);
  };
  return (
    <FlitModal wide title="Asignar mensajeros" antetitulo={`Recogida del ${FECHA}`} icono="empresas" onClose={onCerrar} cierreBloqueado={ocupado}>
      <p className={`m-0 text-sm ${TINTA_2}`}>Cada OT ofrece solo los mensajeros de su proveedor. Quedará registrado que usted confirmó.</p>
      {aviso && <div className="mt-3"><InlineAlert tono="warn"><p className="m-0">{aviso}</p></InlineAlert></div>}
      <div className="mt-4">
        <TablaAsignacion compacta ariaLabel="OT de la recogida de hoy" filas={filas} asignacion={asignacion} referencia={referencia}
          faltan={faltan} ocupado={ocupado}
          onCambiar={(ot, v) => { setAsignacion((p) => ({ ...p, [ot]: v })); if (v) setFaltan((p) => p.filter((x) => x !== ot)); }} />
      </div>
      <p className={`mb-0 mt-3 text-sm ${TINTA_2}`}>
        <span className="font-semibold text-[color:var(--color-text-primary)]">Carga de hoy:</span> {textoCarga(filas, asignacion)}
      </p>
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado} aria-busy={ocupado || undefined} onClick={confirmar}>
          {ocupado ? 'Confirmando…' : 'Confirmar asignación'}
        </button>
      </Botonera>
    </FlitModal>
  );
}
