// «Configuración › Viajes adicionales» de la consola de Logística: registro por placa (HU #14128, Feature #14095; Épica
// #15055, B3, ADR-0065). Diseño: `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §4.
//
// Las placas se pegan o se escriben. El motivo y quién hizo los viajes son comunes a la tanda; cada fila lleva su valor, y un
// valor común se aplica a las seleccionadas. El envío es UNA solicitud con `Idempotency-Key`: «Reintentar» tras un fallo de
// red reutiliza la llave (no duplica); cualquier edición la renueva. La placa vive solo en el estado y en el body: nunca en
// URL, localStorage ni consola.

import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../../lib/api';
import { SIN_MOTIVOS, SIN_PROVEEDORES, errorDeValor, limpiarValor } from '../../../lib/viajesLogistica';
import {
  CODIGOS_CORREGIBLES, COMUN_VACIO, MAX_PLACAS_MASIVO, RUTA_VIAJES_MASIVO, cuerpoMasivo, erroresDeComun, falloDeSolicitud,
  parsearPlacas, plural, repartirPegado, textoDeRechazo, textoDeSobrantes,
  type ComunMasivo, type FalloSolicitud, type RespuestaMasivo,
} from '../../../lib/viajesMasivo';
import { nuevaKey } from '../../../lib/viajesCliente';
import { ErrorVista } from '../../flit/Cargador';
import InlineAlert from '../../flit/InlineAlert';
import { Icono } from '../../flit/kit/Icono';
import Placa from '../../flit/Placa';
import { toastOk } from '../../flit/ToastFlito';
import {
  FlitCard, FlitEmpty, flitBtnIconoSm, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm, flitInp,
} from '../../flit/flitPageKit';
import { ROTULO, TINTA_2 } from './hoy/piezasHoy';
import { ERROR_CAMPO } from './piezasTramos';
import ResumenViajesMasivo from './ResumenViajesMasivo';
import TandaMasivo from './TandaMasivo';
import { useOpcionesViaje } from './useOpcionesViaje';

const CASILLA = 'flit-focus size-4 shrink-0 accent-[var(--kit-azul)]';

/** `aviso`: por qué no se registró en la tanda anterior, hasta que se corrige. */
interface Fila { id: number; placa: string; valor: string; sel: boolean; aviso?: { codigo: string; texto: string } }
type Foco = 'lista' | 'primaria' | 'texto' | 'titulo';

export default function ViajesMasivo() {
  const idTexto = useId();
  const { opciones, error: errorOpciones, releer } = useOpcionesViaje();
  const [texto, setTexto] = useState('');
  const [filas, setFilas] = useState<Fila[]>([]);
  /** «Mismo valor para varias»: se escribe una vez y se aplica a las seleccionadas. */
  const [valorComun, setValorComun] = useState('');
  const [comun, setComun] = useState<ComunMasivo>(COMUN_VACIO);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<FalloSolicitud | null>(null);
  const [resultado, setResultado] = useState<RespuestaMasivo | null>(null);

  const sigId = useRef(1);
  const llave = useRef<string | null>(null);
  const nuevoId = useRef(0);
  const foco = useRef<Foco | null>(null);
  const enviadas = useRef<Map<string, string>>(new Map());
  const textoRef = useRef<HTMLTextAreaElement>(null);
  const primariaRef = useRef<HTMLButtonElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const listaRef = useRef<HTMLUListElement>(null);
  const todasRef = useRef<HTMLInputElement>(null);

  const seleccionadas = filas.filter((f) => f.sel);
  const listas = seleccionadas.filter((f) => errorDeValor(f.valor) === null);
  const sinValor = seleccionadas.length - listas.length;
  const faltaComun = opciones ? Object.values(erroresDeComun(comun, opciones))[0] ?? null : null;
  const puedeEnviar = !enviando && !!opciones && listas.length > 0 && sinValor === 0 && !faltaComun;
  const llena = filas.length >= MAX_PLACAS_MASIVO;

  // Cualquier cambio de la lista, del motivo o de quién los hizo es otra operación: llave nueva.
  const editar = () => { llave.current = null; setFallo(null); };
  const cambiarFilas = (fn: (f: Fila[]) => Fila[]) => { editar(); setFilas(fn); };
  const cambiarComun = (parte: Partial<ComunMasivo>) => {
    editar();
    setComun((c) => ({ ...c, ...parte }));
    // «Sin proveedor» se arregla eligiendo quién lo hizo: al elegirlo, el aviso de esas filas se va.
    if (parte.quien) setFilas((fs) => fs.map((f) => (f.aviso?.codigo === 'SIN_PROVEEDOR' ? { ...f, aviso: undefined } : f)));
  };

  useEffect(() => {
    if (todasRef.current) todasRef.current.indeterminate = seleccionadas.length > 0 && seleccionadas.length < filas.length;
  }, [seleccionadas.length, filas.length]);

  useEffect(() => {
    const destino = foco.current;
    if (!destino) return;
    foco.current = null;
    if (destino === 'texto') textoRef.current?.focus();
    else if (destino === 'titulo') tituloRef.current?.focus();
    else if (destino === 'primaria') primariaRef.current?.focus();
    else listaRef.current?.querySelector<HTMLInputElement>('input[data-nueva="1"]')?.focus();
  });

  const agregar = () => {
    const r = repartirPegado(parsearPlacas(texto), filas.map((f) => f.placa));
    if (r.nuevas.length === 0 && r.repetidas === 0 && r.sobrantes.length === 0) return;
    editar();
    nuevoId.current = sigId.current;
    setFilas((prev) => [
      ...prev,
      ...r.nuevas.map((p) => ({ id: sigId.current++, placa: p.placa, valor: p.valor, sel: true })),
    ]);
    setTexto(textoDeSobrantes(r.sobrantes));
    const partes: string[] = [];
    if (r.repetidas > 0) partes.push(`${r.repetidas === 1 ? 'Se omitió' : 'Se omitieron'} ${plural(r.repetidas, 'placa repetida', 'placas repetidas')}.`);
    if (r.sobrantes.length > 0) {
      partes.push(`Se agregaron ${plural(r.nuevas.length, 'placa', 'placas')}. Quedan ${r.sobrantes.length} por fuera: regístrelas en otra tanda cuando termine esta.`);
    }
    setAviso(partes.length ? partes.join(' ') : null);
    if (r.nuevas.length > 0) foco.current = 'lista';
  };

  const aplicarComun = () => {
    const v = limpiarValor(valorComun);
    cambiarFilas((fs) => fs.map((f) => (f.sel ? { ...f, valor: v, aviso: undefined } : f)));
    toastOk(`Valor aplicado a ${plural(seleccionadas.length, 'placa', 'placas')}.`, { id: 'viajes-masivo-valor' });
  };

  const quitar = (ids: Set<number>) => {
    const quedan = filas.length - ids.size;
    cambiarFilas((fs) => fs.filter((f) => !ids.has(f.id)));
    foco.current = quedan === 0 ? 'texto' : 'primaria';
  };

  const siguienteValor = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const inputs = Array.from(listaRef.current?.querySelectorAll<HTMLInputElement>('input[data-valor="1"]') ?? []);
    inputs[inputs.indexOf(e.currentTarget) + 1]?.focus();
  };

  const enviar = async () => {
    if (!puedeEnviar || !opciones) return;
    llave.current ??= nuevaKey();
    const cuerpo = cuerpoMasivo(listas, comun, opciones.causales);
    enviadas.current = new Map(listas.map((f) => [f.placa, f.valor]));
    setEnviando(true);
    setFallo(null);
    setAviso(null);
    try {
      const r = await api.post<RespuestaMasivo>(RUTA_VIAJES_MASIVO, cuerpo, { 'Idempotency-Key': llave.current });
      // Lo enviado sale de la lista de trabajo: lo registrado ya está hecho y lo rechazado queda en el resumen
      // (las corregibles vuelven con «Corregir»). Lo no seleccionado se queda.
      const enviadasAhora = new Set(cuerpo.items.map((i) => i.placa));
      setFilas((fs) => fs.filter((f) => !enviadasAhora.has(f.placa)));
      setResultado(r);
      llave.current = null;
      foco.current = 'titulo';
    } catch (e) {
      const f = falloDeSolicitud(e);
      if (f.campo === 'motivo') cambiarComun({ motivoId: '' });
      if (f.campo === 'proveedor') cambiarComun({ proveedorId: '' });
      setFallo(f);
      if (f.releerOpciones) releer();
    } finally {
      setEnviando(false);
    }
  };

  const corregir = () => {
    if (!resultado) return;
    const previas = new Set(filas.map((f) => f.placa));
    const volver = resultado.rechazados.filter((r) => CODIGOS_CORREGIBLES.includes(r.codigo) && r.placa && !previas.has(r.placa));
    llave.current = null;
    nuevoId.current = sigId.current;
    setFilas((fs) => [
      ...fs,
      ...volver.map((r) => ({
        id: sigId.current++, placa: r.placa, valor: enviadas.current.get(r.placa) ?? '', sel: true,
        aviso: { codigo: r.codigo, texto: textoDeRechazo(r) },
      })),
    ]);
    setResultado(null);
    foco.current = volver.length ? 'lista' : 'texto';
  };

  const nueva = () => {
    llave.current = null;
    setFilas([]); setTexto(''); setValorComun(''); setComun(COMUN_VACIO);
    setAviso(null); setFallo(null); setResultado(null);
    foco.current = 'texto';
  };

  /** Por qué no se puede registrar todavía. Sin motivos o sin proveedores activos ya lo dice el propio campo. */
  const queFalta = () => {
    if (sinValor > 0) {
      const vacias = seleccionadas.every((f) => f.valor.trim() === '' || errorDeValor(f.valor) === null);
      const cuantas = plural(sinValor, 'placa seleccionada', 'placas seleccionadas');
      return vacias ? `Falta el valor en ${cuantas}.` : `Revise el valor de ${cuantas}.`;
    }
    if (seleccionadas.length === 0) return 'Seleccione al menos una placa.';
    return faltaComun === SIN_MOTIVOS || faltaComun === SIN_PROVEEDORES ? null : faltaComun;
  };

  if (resultado) {
    return <ResumenViajesMasivo ref={tituloRef} resultado={resultado} onCorregir={corregir} onNueva={nueva} />;
  }
  const falta = puedeEnviar || enviando ? null : queFalta();

  return (
    <div className="space-y-4">
      <FlitCard>
        <div className="mb-1.5 flex items-baseline justify-between gap-3">
          <label htmlFor={idTexto} className={`${ROTULO} !mb-0`}>Placas</label>
          <span className={`text-xs tabular-nums ${llena ? 'text-[color:var(--flit-danger-ink)]' : TINTA_2}`} aria-live="polite">{filas.length} / {MAX_PLACAS_MASIVO}</span>
        </div>
        <textarea id={idTexto} ref={textoRef} className={flitInp} rows={filas.length ? 2 : 5} value={texto} disabled={enviando}
          placeholder="Pegue una placa por línea. Si copia desde Excel, puede incluir el valor en la segunda columna."
          onChange={(e) => setTexto(e.target.value)} />
        <div className="mt-3">
          <button type="button" className={`${flitBtnSecondary} max-sm:w-full`} disabled={enviando || texto.trim() === '' || llena} onClick={agregar}>
            Agregar a la lista
          </button>
        </div>
      </FlitCard>

      {aviso && <FlitCard><p role="status" className="m-0 text-sm">{aviso}</p></FlitCard>}

      {filas.length === 0 ? (
        <FlitEmpty>Aún no hay placas en la lista. Pegue o escriba las placas arriba y pulse «Agregar a la lista».</FlitEmpty>
      ) : (
        <FlitCard>
          <div aria-busy={enviando}>
            {errorOpciones && <ErrorVista texto={errorOpciones.mensaje} onReintentar={errorOpciones.reintentable ? releer : undefined} />}
            {!opciones && !errorOpciones && <EsqueletoTanda />}
            {opciones && (
              <TandaMasivo opciones={opciones} comun={comun} onComun={cambiarComun} valor={valorComun} onValor={setValorComun}
                onAplicar={aplicarComun} haySeleccion={seleccionadas.length > 0} disabled={enviando}
                errores={fallo?.campo ? { [fallo.campo]: fallo.mensaje } : {}} />
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--color-border)] pb-2 text-xs font-semibold">
              <label className="inline-flex items-center gap-2">
                <input ref={todasRef} type="checkbox" className={CASILLA} disabled={enviando}
                  checked={filas.length > 0 && seleccionadas.length === filas.length}
                  onChange={(e) => cambiarFilas((fs) => fs.map((f) => ({ ...f, sel: e.target.checked })))} />
                Seleccionar todas
              </label>
              <span className="flex flex-wrap items-center gap-3">
                <span className={`font-normal tabular-nums ${TINTA_2}`}>{seleccionadas.length} de {filas.length} seleccionadas</span>
                <button type="button" className={flitBtnSecondarySm} disabled={enviando || seleccionadas.length === 0}
                  onClick={() => quitar(new Set(seleccionadas.map((f) => f.id)))}>
                  Quitar seleccionadas
                </button>
              </span>
            </div>

            <ul ref={listaRef} className="m-0 list-none space-y-2 p-0 pt-2 sm:space-y-0">
              {filas.map((f) => {
                const err = f.sel ? errorDeValor(f.valor) : null;
                const idErr = `mx-err-${f.id}`;
                const msg = f.aviso?.texto ?? err;
                return (
                  <li key={f.id} className="flex items-start gap-3 rounded-[9px] px-2 py-1.5 transition-colors hover:bg-[var(--kit-hover)]">
                    <label className="flex min-h-10 w-32 flex-none items-center gap-2.5">
                      <input type="checkbox" className={CASILLA} checked={f.sel} disabled={enviando} aria-label={`Seleccionar ${f.placa}`}
                        data-nueva={f.id === nuevoId.current ? '1' : undefined}
                        onChange={(e) => cambiarFilas((fs) => fs.map((x) => (x.id === f.id ? { ...x, sel: e.target.checked } : x)))} />
                      <Placa placa={f.placa} />
                    </label>
                    <div className="min-w-0 flex-1 sm:max-w-xs">
                      <input data-valor="1" className={flitInp} inputMode="numeric" autoComplete="off" value={f.valor} disabled={enviando}
                        aria-label={`Valor en pesos de ${f.placa}`} placeholder="Valor en pesos"
                        aria-invalid={err || f.aviso?.codigo === 'VALOR_INVALIDO' ? true : undefined} aria-describedby={msg ? idErr : undefined}
                        onKeyDown={siguienteValor}
                        onChange={(e) => cambiarFilas((fs) => fs.map((x) => (x.id === f.id ? { ...x, valor: e.target.value, aviso: undefined } : x)))}
                        onBlur={(e) => { const v = limpiarValor(e.target.value); if (v !== f.valor) setFilas((fs) => fs.map((x) => (x.id === f.id ? { ...x, valor: v } : x))); }} />
                      {msg && <p id={idErr} className={ERROR_CAMPO}>{msg}</p>}
                    </div>
                    <button type="button" className={`${flitBtnIconoSm} ml-auto mt-1.5`} aria-label={`Quitar ${f.placa}`}
                      disabled={enviando} onClick={() => quitar(new Set([f.id]))}>
                      <Icono nombre="cerrar" size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>

            {fallo && !fallo.campo && (
              <div className="mt-4">
                <InlineAlert tono="danger">
                  <p className="m-0">{fallo.mensaje}</p>
                  {fallo.reintentable && (
                    <div className="mt-3"><button type="button" className={flitBtnSecondarySm} onClick={() => { void enviar(); }}>Reintentar</button></div>
                  )}
                </InlineAlert>
              </div>
            )}
            {enviando && (
              <p role="status" className={`mx-0 mb-0 mt-4 text-sm ${TINTA_2}`}>
                Registrando {plural(listas.length, 'viaje', 'viajes')}. No cierre ni recargue esta página.
              </p>
            )}

            <div className="mt-4 flex flex-col items-stretch gap-2 sm:items-end">
              <button ref={primariaRef} type="button" className={`${flitBtnPrimary} justify-center`} disabled={!puedeEnviar} onClick={() => { void enviar(); }}>
                {enviando ? `Registrando ${plural(listas.length, 'viaje', 'viajes')}…` : `Registrar ${plural(listas.length, 'viaje', 'viajes')}`}
              </button>
              {falta && <p className={`m-0 text-xs ${TINTA_2}`}>{falta}</p>}
            </div>
          </div>
        </FlitCard>
      )}
    </div>
  );
}

/** La forma de la tanda: motivo y valor a un lado, quién hizo los viajes al otro. */
function EsqueletoTanda() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando los datos del viaje…" data-kit="esqueleto" className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-8">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-2"><div className="kit-esqueleto h-3 w-32" /><div className="kit-esqueleto h-24 w-full opacity-60" /></div>
      ))}
    </div>
  );
}
