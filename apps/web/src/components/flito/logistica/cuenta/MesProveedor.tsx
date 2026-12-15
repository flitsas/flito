// Épica #15055 B3 PR 2 (ADR-0065) — «Mes del proveedor»: solo consulta. Lo cobrado a clientes por viajes adicionales
// de un proveedor en un mes, y aparte los hechos por terceros. UX §7 + maqueta `docs/ux/maquetas/epica-15055-viajes-mes/Mes.tsx`.
import type { ReactNode } from 'react';
import type { LineaMesProveedorDto, MesProveedorDto } from '@operaciones/shared-types';
import {
  ERROR_MES, MESES_SELECTOR, SIN_PROVEEDORES, TEXTO_NO_SE_COBRA, cifrasDel, etiquetaMes, etiquetaProveedor,
  mesEnTitulo, paginasDeMes,
} from '../../../../lib/mesProveedor';
import { pesos } from '../../../../lib/pesos';
import { plural } from '../../../../lib/recogidaHoy';
import CampoFiltro from '../../../flit/CampoFiltro';
import DataTable, { type ColumnaTabla } from '../../../flit/DataTable';
import { ErrorVista, Vacio } from '../../../flit/Cargador';
import Paginacion from '../../../flit/Paginacion';
import Placa from '../../../flit/Placa';
import StatusChip from '../../../flit/StatusChip';
import { DosLineas, TINTA_1, TINTA_2 } from '../hoy/piezasHoy';
import { useMesProveedor } from './useMesProveedor';

function Esqueleto() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando el mes…" data-kit="esqueleto" className="space-y-4">
      {[5, 2].map((filas) => (
        <div key={filas} className="card mt-0! space-y-3" aria-hidden="true">
          <div className="flex items-start justify-between gap-6">
            <div className="flex-1 space-y-2">
              <div className="kit-esqueleto h-5 w-56 max-w-full" />
              <div className="kit-esqueleto h-3 w-80 max-w-full opacity-60" />
            </div>
            <div className="space-y-2">
              <div className="kit-esqueleto h-3 w-28" />
              <div className="kit-esqueleto h-7 w-32" />
            </div>
          </div>
          {Array.from({ length: filas }, (_, i) => <div key={i} className="kit-esqueleto h-11 w-full opacity-60" />)}
        </div>
      ))}
    </div>
  );
}

const columnas = (terceros: boolean): ColumnaTabla<LineaMesProveedorDto>[] => [
  { key: 'placa', header: 'Placa', render: (l) => (l.placa ? <Placa placa={l.placa} /> : <span className={TINTA_2}>Sin placa</span>) },
  { key: 'tramite', header: 'Trámite', render: (l) => l.idFlit },
  { key: 'compania', header: 'Compañía', render: (l) => l.companiaNombre ?? 'Sin compañía' },
  {
    key: 'motivo', header: 'Motivo',
    render: (l) => (l.motivoDetalle ? <DosLineas arriba={l.motivoNombre} abajo={l.motivoDetalle} /> : l.motivoNombre),
  },
  ...(terceros ? [{
    key: 'transportadora', header: 'Transportadora',
    render: (l: LineaMesProveedorDto) => l.transportadora ?? '—',
  }] : []),
  {
    key: 'fecha', header: 'Registrado',
    render: (l) => {
      const d = cifrasDel(l.registradoEn);
      // Solo la fecha corta en la celda: «15 dic 2026».
      return d.split(',')[0] ?? d;
    },
  },
  {
    key: 'valor', header: 'Cobrado al cliente', align: 'right',
    render: (l) => (l.noSeCobra ? (
      <span className="flex flex-col items-end gap-1">
        <StatusChip tone="neutral">No se cobra</StatusChip>
        <span className={`text-right text-xs max-lg:max-w-[18ch] ${TINTA_2}`}>{TEXTO_NO_SE_COBRA[l.noSeCobra]}</span>
      </span>
    ) : <span className={`tabular-nums ${TINTA_1}`}>{pesos(l.valor)}</span>),
  },
];

function Grupo({
  id, titulo, linea, datos, terceros, vacio, cargando, error, onReintentar, onPagina,
}: {
  id: string;
  titulo: string;
  linea: string;
  datos: MesProveedorDto | null;
  terceros?: boolean;
  vacio: ReactNode;
  cargando: boolean;
  error: boolean;
  onReintentar: () => void;
  onPagina: (p: number) => void;
}) {
  const total = datos?.totalCobrado ?? 0;
  const cantidad = datos?.cantidad ?? 0;
  return (
    <section aria-labelledby={id} className="card mt-0! space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-[60ch]">
          <h3 id={id} className={`m-0 text-base font-semibold ${TINTA_1}`}>{titulo}</h3>
          <p className={`mx-0 mb-0 mt-1 text-sm ${TINTA_2}`}>{linea}</p>
        </div>
        <div className="sm:text-right" role="status"
          aria-label={`${titulo}: ${pesos(total)} cobrado a clientes`}>
          <p className={`m-0 text-[0.8125rem] font-semibold ${TINTA_2}`}>Cobrado a clientes</p>
          <p className={`m-0 font-bold leading-tight tabular-nums ${TINTA_1} ${terceros ? 'text-xl' : 'text-[1.75rem]'}`}>
            {pesos(total)}
          </p>
          <p className={`m-0 text-xs ${TINTA_2}`}>{plural(cantidad, 'viaje registrado', 'viajes registrados')}</p>
        </div>
      </div>
      {cargando && (
        <div role="status" aria-busy="true" aria-label={`Cargando ${titulo}…`} data-kit="esqueleto" className="space-y-2">
          {[0, 1, 2].map((i) => <div key={i} className="kit-esqueleto h-11 w-full opacity-60" />)}
        </div>
      )}
      {error && !cargando && <ErrorVista texto={ERROR_MES} onReintentar={onReintentar} />}
      {!cargando && !error && datos && (
        datos.lineas.length === 0 ? vacio : (
          <>
            <DataTable ariaLabel={titulo} columnas={columnas(!!terceros)} filas={datos.lineas} getKey={(l) => l.viajeId} />
            {paginasDeMes(datos) > 1 && (
              <Paginacion total={datos.cantidad} page={datos.pagina} totalPaginas={paginasDeMes(datos)}
                sustantivo="viajes" singular="viaje"
                onPrev={() => onPagina(datos.pagina - 1)} onNext={() => onPagina(datos.pagina + 1)} />
            )}
          </>
        )
      )}
    </section>
  );
}

export default function MesProveedor({ onSinAcceso, sinCabecera }: {
  onSinAcceso: () => void;
  /** Cuando la etapa ya puso «Cuenta» o «Mes del proveedor» encima del segmentado. */
  sinCabecera?: boolean;
}) {
  const m = useMesProveedor(onSinAcceso);
  const enMes = mesEnTitulo(m.mes);
  const nombreProv = m.proveedor ? etiquetaProveedor(m.proveedor) : 'Proveedor';
  const cargandoTodo = (m.prov.fase === 'cargando' && m.terc.fase === 'cargando' && !m.prov.datos && !m.terc.datos)
    || (!!m.errorVista && m.prov.fase === 'cargando');

  return (
    <div className="space-y-4">
      {!sinCabecera && (
        <header className="space-y-1">
          <h2 className={`m-0 text-lg font-semibold ${TINTA_1}`}>Mes del proveedor</h2>
          <p className={`m-0 text-sm ${TINTA_2}`}>Elija el mes y el proveedor. Es solo de consulta.</p>
        </header>
      )}

      <div className="card mt-0! flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-[220px]">
          <CampoFiltro tipo="unica" rotulo="Mes" valor={m.mes === MESES_SELECTOR[0] ? '' : m.mes}
            onCambio={(v) => m.cambiarMes(v || MESES_SELECTOR[0]!)}
            opciones={MESES_SELECTOR.map((x, i) => ({ value: i === 0 ? '' : x, label: etiquetaMes(x) }))} />
        </div>
        <div className="w-full sm:w-[280px]">
          <CampoFiltro tipo="unica" rotulo="Proveedor"
            valor={m.proveedorId ?? ''}
            onCambio={(v) => { if (v) m.cambiarProveedor(v); }}
            opciones={m.proveedores.map((p) => ({ value: p.id, label: etiquetaProveedor(p) }))} />
        </div>
        <p className={`m-0 w-full text-xs sm:w-auto sm:pb-3 ${TINTA_2}`}>
          Cada viaje cuenta en el mes en que se registró.
        </p>
      </div>

      {m.errorVista ? (
        <div className="card mt-0!">
          <ErrorVista texto={m.errorVista} onReintentar={m.reintentar} />
        </div>
      ) : cargandoTodo ? (
        <Esqueleto />
      ) : (
        <>
          <Grupo
            id="mes-proveedor"
            titulo={`${nombreProv} · ${enMes}`}
            linea="Es lo que se les cobra a las compañías, no lo que se le paga al proveedor. Incluye viajes de trámites sin liquidar."
            datos={m.prov.datos}
            cargando={m.prov.fase === 'cargando'}
            error={m.prov.fase === 'error'}
            onReintentar={m.reintentarProv}
            onPagina={m.irPaginaProv}
            vacio={m.proveedores.length === 0 ? (
              <p className={`m-0 text-sm ${TINTA_2}`}>{SIN_PROVEEDORES}</p>
            ) : (
              <Vacio
                texto={`${nombreProv} no tiene viajes adicionales registrados en ${enMes}.`}
                detalle="Elija otro mes u otro proveedor."
              />
            )}
          />
          <Grupo
            id="mes-terceros"
            terceros
            titulo={`Hechos por terceros · ${enMes}`}
            linea="Viajes de transportadoras que no son proveedores de FLITO. No se suman a ningún proveedor."
            datos={m.terc.datos}
            cargando={m.terc.fase === 'cargando'}
            error={m.terc.fase === 'error'}
            onReintentar={m.reintentarTerc}
            onPagina={m.irPaginaTerc}
            vacio={<p className={`m-0 text-sm ${TINTA_2}`}>Ningún tercero hizo viajes adicionales en {enMes}.</p>}
          />
          {(m.prov.datos || m.terc.datos) && (
            <p className={`mx-0 mb-0 mt-0 text-xs ${TINTA_2}`}>
              Cifras del {cifrasDel((m.prov.datos ?? m.terc.datos)!.generadoEn)}. Cambian si se registra o se quita un viaje.
              Los viajes sin registrar quién los hizo no salen aquí.
            </p>
          )}
        </>
      )}
    </div>
  );
}
