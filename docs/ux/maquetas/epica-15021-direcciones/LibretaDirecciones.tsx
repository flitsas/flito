// «Direcciones de entrega» de UNA compañía (Épica #15021, B4). DESCARTABLE: no es producto.
// Destino: components/flito/logistica/direcciones/LibretaDirecciones.tsx. El mismo componente vive en dos entradas:
//   · Clientes → modal «Editar · <compañía>» → pestaña «Direcciones de entrega» (Operaciones);
//   · consola de Logística → pestaña «Direcciones de entrega» (Operaciones y proveedor; B5U la lleva a «Configuración»).
// API (§7.4): GET …/direcciones/companias/:companiaId (ver; solo activas) · POST …/companias/:companiaId · PATCH /:id ·
// POST /:id/predeterminada · POST /:id/desactivar (gestionar). Nunca DELETE.
// Calco de «Motivos de llegada» (`TabMotivosLlegada.tsx`: tabla del kit, «Editar» + `MenuFila`, confirmación al
// desactivar) y de «Envío de soportes» (`CorreosEnvioSoportes.tsx`: el formulario reemplaza la lista). La tarjeta tiene
// tres modos (lista, formulario, confirmación) y nunca abre un modal sobre otro.
import { useEffect, useRef, useState } from 'react';
import InlineAlert from '@/components/flit/InlineAlert';
import { MenuFila } from '@/components/flit/MenuFila';
import StatusChip from '@/components/flit/StatusChip';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import { toastOk } from '@/components/flit/ToastFlito';
import { FlitTable, FlitTh, FlitTr, flitBtnDanger, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm } from '@/components/flit/flitPageKit';
import FormDireccion, { copyAliasRepetido, valoresDe, type ValoresDireccion } from './FormDireccion';
import { Botonera, DosLineas, TINTA_1, TINTA_2 } from './piezas';
import { LIBRETAS, MAX_DIRECCIONES, ordenar, type Compania, type DireccionCliente } from './mocks';

export type CargaLibreta = 'cargando' | 'error' | 'ok';
export type ModoLibreta =
  | { tipo: 'lista' }
  | { tipo: 'nueva'; valores?: ValoresDireccion; aliasRepetido?: boolean }
  | { tipo: 'editar'; id: string }
  | { tipo: 'desactivar'; id: string };

const VACIOS: ValoresDireccion = { alias: '', direccion: '', municipio: '', indicaciones: '', contactoNombre: '', contactoTelefono: '', predeterminada: false };

function Contacto({ d }: { d: DireccionCliente }) {
  if (!d.contactoNombre && !d.contactoTelefono) return <span className={TINTA_2}>Sin contacto</span>;
  if (d.contactoNombre && d.contactoTelefono) return <DosLineas arriba={d.contactoNombre} abajo={d.contactoTelefono} />;
  return <span>{d.contactoNombre ?? d.contactoTelefono}</span>;
}

/** Contacto en una línea (lista de la ficha), igual que el resumen del selector. */
function textoContacto(d: DireccionCliente): string {
  if (d.contactoNombre && d.contactoTelefono) return `Contacto: ${d.contactoNombre} · ${d.contactoTelefono}`;
  return d.contactoNombre || d.contactoTelefono ? `Contacto: ${d.contactoNombre ?? d.contactoTelefono}` : 'Sin contacto';
}

/** Esqueleto de ESTA vista: la barra de arriba y tres filas (más altas en la lista). */
function Esqueleto({ cia, variante }: { cia: Compania; variante: VarianteLibreta }) {
  return (
    <div role="status" aria-label={`Cargando las direcciones de ${cia.nombre}`} data-kit="esqueleto" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="kit-esqueleto h-4 w-[30rem] max-w-full opacity-60" />
        <div className="kit-esqueleto h-11 w-44 !rounded-full" />
      </div>
      <div className="kit-esqueleto h-9 w-full" />
      {[0, 1, 2].map((i) => <div key={i} className={`kit-esqueleto w-full opacity-60 ${variante === 'lista' ? 'h-20' : 'h-12'}`} />)}
    </div>
  );
}

/** `tabla` en la consola desde lg (como «Motivos de llegada»); `lista` por debajo de lg (`useDesdeLg`, como TabActas) y en la ficha de Clientes, un modal de 672 px donde las
 *  cinco columnas no caben (como «Envío de soportes»). Mismos datos, acciones, textos y estados. */
export type VarianteLibreta = 'tabla' | 'lista';

export default function LibretaDirecciones({ cia, puedeGestionar, variante = 'tabla', cargaInicial = 'ok', modoInicial = { tipo: 'lista' } }: {
  cia: Compania;
  variante?: VarianteLibreta;
  /** `logistica.direcciones.gestionar`. Sin ella, la lista es de solo lectura. */
  puedeGestionar: boolean;
  cargaInicial?: CargaLibreta;
  modoInicial?: ModoLibreta;
}) {
  const [carga, setCarga] = useState<CargaLibreta>(cargaInicial);
  const [lista, setLista] = useState<DireccionCliente[]>(() => ordenar(LIBRETAS[cia.id] ?? []));
  const [modo, setModo] = useState<ModoLibreta>(modoInicial);
  const [desactivando, setDesactivando] = useState(false);
  const agregarRef = useRef<HTMLButtonElement>(null);
  const confirmarRef = useRef<HTMLHeadingElement>(null);
  const llena = lista.length >= MAX_DIRECCIONES;
  const predeterminada = lista.find((d) => d.predeterminada) ?? null;

  useEffect(() => { if (modo.tipo === 'desactivar') confirmarRef.current?.focus({ preventScroll: true }); }, [modo.tipo]);

  const reintentar = () => { setCarga('cargando'); window.setTimeout(() => setCarga('ok'), 700); };
  const volver = () => { setModo({ tipo: 'lista' }); window.setTimeout(() => agregarRef.current?.focus(), 0); };

  const guardada = (v: ValoresDireccion, id: string | null) => {
    setLista((xs) => {
      const nueva: DireccionCliente = {
        id: id ?? `nueva-${xs.length + 1}`, companiaId: cia.id, alias: v.alias, direccion: v.direccion, municipio: v.municipio,
        indicaciones: v.indicaciones.trim() || null, contactoNombre: v.contactoNombre.trim() || null,
        contactoTelefono: v.contactoTelefono.trim() || null, predeterminada: v.predeterminada,
      };
      const resto = (id ? xs.filter((d) => d.id !== id) : xs).map((d) => (v.predeterminada ? { ...d, predeterminada: false } : d));
      return ordenar([...resto, nueva]);
    });
    toastOk(id ? `Cambios guardados en «${v.alias}».` : `Dirección «${v.alias}» agregada.`);
    volver();
  };
  const marcar = (d: DireccionCliente) => {
    setLista((xs) => ordenar(xs.map((x) => ({ ...x, predeterminada: x.id === d.id }))));
    toastOk(`Ahora «${d.alias}» es la predeterminada.`);
  };
  const desactivar = (d: DireccionCliente) => {
    setDesactivando(true);
    window.setTimeout(() => {
      setDesactivando(false);
      setLista((xs) => xs.filter((x) => x.id !== d.id));
      toastOk(`Dirección «${d.alias}» desactivada.`);
      volver();
    }, 800);
  };

  if (carga === 'cargando') return <Esqueleto cia={cia} variante={variante} />;
  if (carga === 'error') {
    return <ErrorVista texto="No pudimos cargar las direcciones de entrega. Revise su conexión e inténtelo de nuevo." onReintentar={reintentar} />;
  }

  if (modo.tipo === 'nueva' || modo.tipo === 'editar') {
    const editando = modo.tipo === 'editar' ? lista.find((d) => d.id === modo.id) ?? null : null;
    const inicial = editando ? valoresDe(editando) : modo.tipo === 'nueva' && modo.valores ? modo.valores : { ...VACIOS, predeterminada: !predeterminada };
    const otras = lista.filter((d) => d.id !== editando?.id);
    const choca = modo.tipo === 'nueva' && modo.aliasRepetido ? otras.find((d) => d.alias.toLowerCase() === inicial.alias.toLowerCase()) : undefined;
    return (
      <FormDireccion cia={cia} editando={editando} inicial={inicial} otras={otras}
        predeterminadaActual={predeterminada && predeterminada.id !== editando?.id ? predeterminada.alias : null}
        errorAliasInicial={choca ? copyAliasRepetido(choca.alias) : undefined}
        onCancelar={volver} onGuardada={(v) => guardada(v, editando?.id ?? null)} />
    );
  }

  if (modo.tipo === 'desactivar') {
    const d = lista.find((x) => x.id === modo.id);
    if (!d) return null;
    return (
      <section aria-labelledby="desactivar-titulo">
        <h3 id="desactivar-titulo" ref={confirmarRef} tabIndex={-1} className={`flit-focus m-0 rounded-md text-base font-semibold ${TINTA_1}`}>
          Desactivar «{d.alias}»
        </h3>
        <p className={`mb-0 mt-2 max-w-[70ch] text-sm ${TINTA_2}`}>
          Si la desactiva, deja de aparecer al programar entregas; las que ya salieron con ella conservan su copia.
          No se puede deshacer: si la vuelve a necesitar, agréguela de nuevo.
        </p>
        <div className="mt-3 rounded-[9px] border border-[color:var(--color-border)] px-3 py-2.5 text-sm">
          <p className={`m-0 ${TINTA_1}`}>{d.direccion} · {d.municipio}</p>
          {d.indicaciones && <p className={`m-0 mt-0.5 ${TINTA_2}`}>{d.indicaciones}</p>}
        </div>
        {d.predeterminada && (
          <div className="mt-3">
            <InlineAlert tono="warn" titulo="Es la predeterminada.">
              <p className="m-0">{cia.nombre} queda sin predeterminada hasta que marque otra.</p>
            </InlineAlert>
          </div>
        )}
        <Botonera>
          <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={desactivando} onClick={volver}>Cancelar</button>
          <button type="button" className={`${flitBtnDanger} w-full sm:w-auto`} disabled={desactivando} aria-busy={desactivando || undefined}
            onClick={() => desactivar(d)}>
            {desactivando ? 'Desactivando…' : 'Desactivar'}
          </button>
        </Botonera>
      </section>
    );
  }

  // Vacío: un solo mensaje y la primaria dentro (`Vacio` con `accion`, como `emptyCta` de `Cargador`). Sin icono de pin
  // en el kit (101 glifos): `ruta`, el de Logística.
  if (lista.length === 0) {
    return (
      <Vacio icono="ruta" texto={`${cia.nombre} todavía no tiene direcciones de entrega.`}
        detalle={puedeGestionar
          ? 'Agregue la primera: vendrá elegida al programar una entrega. Mientras no haya ninguna, se propone la dirección de su ficha.'
          : 'Mientras no haya ninguna, al programar una entrega se propone la dirección de su ficha.'}
        accion={puedeGestionar
          ? <button ref={agregarRef} type="button" className={flitBtnPrimary} onClick={() => setModo({ tipo: 'nueva' })}>Agregar dirección</button>
          : undefined} />
    );
  }

  /** «Editar» a la vista + el ⋮ con lo demás (calco de «Motivos de llegada»). */
  const acciones = (d: DireccionCliente) => (
    <div className="flex shrink-0 flex-wrap items-center gap-1">
      <button type="button" className={flitBtnSecondarySm} aria-label={`Editar ${d.alias}`}
        onClick={() => setModo({ tipo: 'editar', id: d.id })}>Editar</button>
      <MenuFila etiqueta={`Acciones de ${d.alias}`} opciones={[
        ...(d.predeterminada ? [] : [{ id: 'predeterminada', texto: 'Marcar como predeterminada', onElegir: () => marcar(d) }]),
        { id: 'desactivar', texto: 'Desactivar', tono: 'peligro' as const, onElegir: () => setModo({ tipo: 'desactivar', id: d.id }) },
      ]} />
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className={`m-0 max-w-[70ch] text-sm ${TINTA_2}`}>
          La predeterminada viene elegida al programar una entrega; las demás se eligen en la lista.
        </p>
        {puedeGestionar && (
          <button ref={agregarRef} type="button" className={`${flitBtnPrimary} w-full shrink-0 self-start sm:w-auto`} disabled={llena}
            aria-describedby={llena ? 'libreta-llena' : undefined} onClick={() => setModo({ tipo: 'nueva' })}>
            Agregar dirección
          </button>
        )}
      </div>

      {llena && (
        <div id="libreta-llena">
          <InlineAlert tono="info" titulo={`${cia.nombre} tiene ${MAX_DIRECCIONES} direcciones guardadas, el máximo.`}>
            <p className="m-0">Para agregar otra, desactive una que ya no use. Las entregas que ya salieron no cambian.</p>
          </InlineAlert>
        </div>
      )}

      {variante === 'lista' ? (
        <ul aria-label={`Direcciones de entrega de ${cia.nombre}`}
          className="m-0 list-none divide-y divide-[color:var(--color-border)] rounded-[9px] border border-[color:var(--color-border)] p-0">
          {lista.map((d) => (
            <li key={d.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className={`min-w-0 text-sm ${TINTA_1}`}>
                <p className="m-0 inline-flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{d.alias}</span>
                  {d.predeterminada && <StatusChip tone="active">Predeterminada</StatusChip>}
                </p>
                <p className="m-0 mt-1">{d.direccion} · {d.municipio}</p>
                {d.indicaciones && <p className={`m-0 ${TINTA_2}`}>{d.indicaciones}</p>}
                <p className={`m-0 ${TINTA_2}`}>{textoContacto(d)}</p>
              </div>
              {puedeGestionar && acciones(d)}
            </li>
          ))}
        </ul>
      ) : (
      <FlitTable label={`Direcciones de entrega de ${cia.nombre}`}>
        <thead>
          <FlitTr>
            <FlitTh>Alias</FlitTh><FlitTh>Dirección</FlitTh><FlitTh>Municipio</FlitTh><FlitTh>Contacto</FlitTh>
            {puedeGestionar && <FlitTh>Acciones</FlitTh>}
          </FlitTr>
        </thead>
        <tbody>
          {lista.map((d) => (
            <FlitTr key={d.id}>
              <td className={`px-4 py-2.5 text-sm ${TINTA_1}`}>
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{d.alias}</span>
                  {d.predeterminada && <StatusChip tone="active">Predeterminada</StatusChip>}
                </span>
              </td>
              <td className={`px-4 py-2.5 text-sm ${TINTA_1}`}>
                {d.indicaciones ? <DosLineas arriba={d.direccion} abajo={d.indicaciones} /> : d.direccion}
              </td>
              <td className={`px-4 py-2.5 text-sm ${TINTA_1}`}>{d.municipio}</td>
              <td className={`px-4 py-2.5 text-sm ${TINTA_1}`}><Contacto d={d} /></td>
              {puedeGestionar && <td className="px-4 py-2.5">{acciones(d)}</td>}
            </FlitTr>
          ))}
        </tbody>
      </FlitTable>
      )}
      <p className={`m-0 text-xs ${TINTA_2}`}>{lista.length} de {MAX_DIRECCIONES} direcciones</p>
    </div>
  );
}

