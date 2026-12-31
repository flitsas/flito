// Crear un ticket desde la consola (Épica #15202, §4.3): cinco datos obligatorios; lo demás, plegado.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  FUNCION_TICKETS_OPERAR, TICKET_ADJUNTOS_MAX, TICKET_DETALLE_MAX, TICKET_DETALLE_MIN, TICKET_TITULO_MAX, TICKET_TITULO_MIN,
  type CrearTicketConsolaBody, type TicketAsignableOpcionDto, type TicketModuloOpcionDto, type TicketOpcionesDto,
} from '@operaciones/shared-types';
import FlitAcordeon from '../../flit/FlitAcordeon';
import FlitModal from '../../flit/FlitModal';
import FlitUploadBox from '../../flit/FlitUploadBox';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { flitBtnIconoSm, flitInp } from '../../flit/flitPageKit';
import { Icono } from '../../flit/kit/Icono';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { camposDeError, codigoDeError, soporteApi } from '../../../lib/soporteApi';
import { Campo, ErrorDeCarga, Esqueleto, Pie, Selector, areaTexto, tenue, useCierreConTexto } from './piezas';
import { ERROR_ARCHIVO, archivoValido, corto, motivoCorreo, nombrePersona } from './ticketsUi';

const VACIO = {
  sistemaId: '', titulo: '', detalle: '', nombre: '', correo: '',
  modulo: '', submodulo: '', tipoId: '', prioridad: '', areaId: '', asignableId: '', tramite: '',
};
type Valores = typeof VACIO;
type Errores = Partial<Record<keyof Valores, string>>;

const CORREO_MAL = 'Revisa el correo: debe tener la forma nombre@dominio.com.';
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@.]+$/;
/** Los que están plegados en «Agregar más datos». */
const PLEGADOS: (keyof Valores)[] = ['modulo', 'submodulo', 'tipoId', 'prioridad', 'areaId', 'asignableId', 'tramite'];

function revisar(v: Valores): Errores {
  const e: Errores = {};
  const [titulo, detalle, correo] = [v.titulo.trim(), v.detalle.trim(), v.correo.trim()];
  if (!v.sistemaId) e.sistemaId = 'Elige el sistema donde pasó.';
  if (!titulo) e.titulo = 'Escribe un título.';
  else if (titulo.length < TICKET_TITULO_MIN) e.titulo = `Escribe un título de al menos ${TICKET_TITULO_MIN} letras.`;
  if (!detalle) e.detalle = 'Cuenta qué pasó.';
  else if (detalle.length < TICKET_DETALLE_MIN) e.detalle = `Cuenta un poco más: al menos ${TICKET_DETALLE_MIN} letras.`;
  if (!v.nombre.trim()) e.nombre = 'Escribe el nombre.';
  if (!correo) e.correo = 'Escribe el correo.';
  else if (!CORREO.test(correo)) e.correo = CORREO_MAL;
  return e;
}

/** Lo que rechazó el servidor, en el campo donde la persona lo corrige. */
function delServidor(campos: string[]): Errores {
  const e: Errores = {};
  for (const c of campos) {
    const campo = c.startsWith('referencias') ? 'tramite' : c.replace(/^reportante\./, '');
    if (campo in VACIO) e[campo as keyof Valores] = campo === 'correo' ? CORREO_MAL : 'Revisa este dato.';
  }
  return e;
}

export default function ModalCrearTicket({ opciones, falloOpciones, onReintentarOpciones, onCreado, onCerrar }: {
  opciones: TicketOpcionesDto | null; falloOpciones: boolean; onReintentarOpciones: () => void; onCreado: () => void; onCerrar: () => void;
}) {
  const { user, hasFuncion } = useAuth();
  const puedeAsignar = hasFuncion(FUNCION_TICKETS_OPERAR);
  // Una por formulario abierto: reintentar tras un corte no crea dos tickets.
  const [clave] = useState(() => crypto.randomUUID());
  const [v, setV] = useState<Valores>(VACIO);
  const [errores, setErrores] = useState<Errores>({});
  const [fallo, setFallo] = useState<string>();
  const [mas, setMas] = useState(false);
  const [archivos, setArchivos] = useState<File[]>([]);
  const [errorArchivo, setErrorArchivo] = useState<string>();
  const [modulos, setModulos] = useState<TicketModuloOpcionDto[] | null>(null);
  const [asignables, setAsignables] = useState<TicketAsignableOpcionDto[] | null>(null);
  const [falloListas, setFalloListas] = useState(false);
  const [intento, setIntento] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  const enfocarError = useRef(false);
  const { cerrar, confirmacion } = useCierreConTexto(Object.values(v).some((x) => x.trim()) || archivos.length > 0, onCerrar);

  const poner = (c: Partial<Valores>) => {
    setV((p) => ({ ...p, ...c }));
    setErrores((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !(k in c))));
  };

  useEffect(() => {
    setModulos(null);
    if (!v.sistemaId) return undefined;
    let vivo = true;
    soporteApi.modulos(v.sistemaId).then((l) => { if (vivo) setModulos(l); }).catch(() => { if (vivo) setFalloListas(true); });
    return () => { vivo = false; };
  }, [v.sistemaId, intento]);
  // Las personas solo se leen si se van a mostrar: cada lectura queda en el registro de accesos.
  useEffect(() => {
    if (!mas || !puedeAsignar || asignables) return undefined;
    let vivo = true;
    soporteApi.asignables().then((l) => { if (vivo) setAsignables(l); }).catch(() => { if (vivo) setFalloListas(true); });
    return () => { vivo = false; };
  }, [mas, puedeAsignar, asignables, intento]);

  useEffect(() => {
    if (!enfocarError.current) return;
    enfocarError.current = false;
    formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errores]);
  const mostrarErrores = (e: Errores) => {
    enfocarError.current = true;
    if (PLEGADOS.some((k) => e[k])) setMas(true);
    setErrores(e);
  };

  const reportoYo = async () => {
    poner({ nombre: user?.name ?? '' });
    if (!hasFuncion('perfil.datos.ver')) return;
    // La sesión no trae el correo. Si no llega, la persona lo escribe.
    const yo = await api.get<{ email?: string | null }>('/auth/perfil').catch(() => null);
    if (yo?.email) poner({ correo: yo.email });
  };

  const agregar = (nuevos: File[]) => {
    const buenos = nuevos.filter(archivoValido);
    const caben = buenos.slice(0, TICKET_ADJUNTOS_MAX - archivos.length);
    setArchivos((l) => [...l, ...caben]);
    setErrorArchivo(buenos.length < nuevos.length ? ERROR_ARCHIVO
      : caben.length < buenos.length ? `Puedes adjuntar hasta ${TICKET_ADJUNTOS_MAX} archivos.` : undefined);
  };

  const crear = async (ev: FormEvent) => {
    ev.preventDefault();
    if (ocupado) return;
    setFallo(undefined);
    const e = revisar(v);
    if (Object.keys(e).length) { mostrarErrores(e); return; }
    setOcupado(true);
    const cuerpo: CrearTicketConsolaBody = {
      claveIdempotencia: clave, sistemaId: v.sistemaId, titulo: v.titulo.trim(), detalle: v.detalle.trim(),
      reportante: { nombre: v.nombre.trim(), correo: v.correo.trim() },
      ...(v.modulo && { modulo: nombreModulo(v.modulo) }), ...(v.modulo && v.submodulo && { submodulo: nombreModulo(v.submodulo) }),
      ...(v.tipoId && { tipoId: v.tipoId }), ...(v.areaId && { areaId: v.areaId }), ...(v.prioridad && { prioridad: v.prioridad }),
      ...(v.asignableId && { asignableId: v.asignableId }),
      ...(v.tramite.trim() && { referencias: [{ tipo: 'tramite' as const, valor: v.tramite.trim() }] }),
    };
    try {
      const creado = await soporteApi.crear(cuerpo);
      let sinSubir = 0;
      for (const f of archivos) await soporteApi.adjuntar(creado.id, f).catch(() => { sinSubir += 1; });
      // Si el correo saldrá solo se sabe leyendo el ticket. Si no se puede leer, no se promete nada.
      const correo = await soporteApi.detalle(creado.id).then((t) => t.correos.cliente).catch(() => null);
      const avisa = correo && correo.estado !== 'no_salio' && !motivoCorreo(correo);
      toastOk(`Creaste el ticket ${creado.numero}.${avisa ? ` Le avisaremos a ${corto(v.nombre)} por correo.` : ''}`, { duracionMs: 7_000 });
      if (sinSubir) toastError(sinSubir === 1 ? `Un archivo no se pudo subir. Agrégalo desde el ticket ${creado.numero}.` : `${sinSubir} archivos no se pudieron subir. Agrégalos desde el ticket ${creado.numero}.`);
      onCreado();
    } catch (err) {
      const campos = delServidor(camposDeError(err));
      if (Object.keys(campos).length) mostrarErrores(campos);
      else if (codigoDeError(err) === 'asignable_inactivo') mostrarErrores({ asignableId: 'Esa persona ya no atiende tickets. Elige otra.' });
      else if (codigoDeError(err) === 'clave_reutilizada') setFallo('Este ticket ya quedó creado con lo que enviaste la primera vez. Búscalo en la bandeja.');
      else setFallo('No pudimos crear el ticket. Inténtalo de nuevo: lo que escribiste sigue aquí.');
      setOcupado(false);
    }
  };

  const nombreModulo = (id: string) => modulos?.find((m) => m.id === id)?.nombre ?? '';
  const porDefecto = opciones?.prioridades.find((p) => p.porDefecto)?.codigo ?? '';
  const listos = opciones !== null;

  return (
    <>
      <FlitModal title="Crear ticket" icono="log-mensajes" wide onClose={cerrar} cierreBloqueado={ocupado}>
        {!listos && (falloOpciones ? <ErrorDeCarga titulo="No pudimos cargar el formulario." onReintentar={onReintentarOpciones} />
          : <Esqueleto etiqueta="Cargando el formulario" filas={5} />)}
        {listos && (
          <form ref={formulario} noValidate onSubmit={(e) => { void crear(e); }} className="flex flex-col gap-4">
            <Selector rotulo="Sistema" vacia="Elegir…" valor={v.sistemaId} error={errores.sistemaId}
              onCambio={(x) => poner({ sistemaId: x, modulo: '', submodulo: '' })}
              opciones={opciones.sistemas.filter((s) => s.activo && !s.esCanal).map((s) => ({ valor: s.id, texto: s.nombre }))} />
            <Campo rotulo="Título" error={errores.titulo} ayuda="Qué pasa, en una frase.">
              {(p) => <input {...p} required className={flitInp} maxLength={TICKET_TITULO_MAX} value={v.titulo} onChange={(e) => poner({ titulo: e.target.value })} />}
            </Campo>
            <Campo rotulo="Detalle" error={errores.detalle} ayuda="Qué estaba haciendo la persona, qué esperaba y qué vio.">
              {(p) => <textarea {...p} required className={areaTexto} maxLength={TICKET_DETALLE_MAX} value={v.detalle} onChange={(e) => poner({ detalle: e.target.value })} />}
            </Campo>
            <div role="group" aria-labelledby="quien-reporta">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3">
                <p id="quien-reporta" className="m-0 text-sm font-semibold">¿Quién lo reporta?</p>
                <button type="button" className="btn ghost sm !h-7 !min-h-0 !px-0" onClick={() => { void reportoYo(); }}>Lo reporto yo</button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo rotulo="Nombre" error={errores.nombre}>
                  {(p) => <input {...p} required className={flitInp} maxLength={120} autoComplete="off" value={v.nombre} onChange={(e) => poner({ nombre: e.target.value })} />}
                </Campo>
                <Campo rotulo="Correo" error={errores.correo}>
                  {(p) => <input {...p} required type="email" className={flitInp} maxLength={254} autoComplete="off" value={v.correo} onChange={(e) => poner({ correo: e.target.value })} />}
                </Campo>
              </div>
              <p className={`m-0 mt-1.5 text-[0.8125rem] ${tenue}`}>Le llega un correo con el número del ticket y otro cuando se resuelva.</p>
            </div>
            <FlitAcordeon titulo="Agregar más datos" abierto={mas} onToggle={() => setMas((x) => !x)}
              resumen={`Módulo, tipo, prioridad, ${puedeAsignar ? 'responsable, ' : ''}trámite y adjuntos. Todo es opcional.`}>
              <div className="grid gap-4 sm:grid-cols-2">
                {falloListas && (
                  <div className="sm:col-span-2">
                    <ErrorDeCarga titulo="No pudimos cargar todas las opciones." onReintentar={() => { setFalloListas(false); setIntento((n) => n + 1); }} />
                  </div>
                )}
                <Selector rotulo="Módulo" opcional vacia="Elegir…" valor={v.modulo} error={errores.modulo} deshabilitado={!modulos}
                  ayuda={v.sistemaId ? undefined : 'Primero elige el sistema.'} onCambio={(x) => poner({ modulo: x, submodulo: '' })}
                  opciones={(modulos ?? []).filter((m) => !m.padreId).map((m) => ({ valor: m.id, texto: m.nombre }))} />
                <Selector rotulo="Submódulo" opcional vacia="Elegir…" valor={v.submodulo} error={errores.submodulo} deshabilitado={!v.modulo}
                  onCambio={(x) => poner({ submodulo: x })}
                  opciones={(modulos ?? []).filter((m) => m.padreId && m.padreId === v.modulo).map((m) => ({ valor: m.id, texto: m.nombre }))} />
                <Selector rotulo="Tipo" opcional vacia="Elegir…" valor={v.tipoId} error={errores.tipoId} onCambio={(x) => poner({ tipoId: x })}
                  opciones={opciones.tipos.filter((t) => t.activo).map((t) => ({ valor: t.id, texto: t.nombre }))} />
                <Selector rotulo="Prioridad" valor={v.prioridad || porDefecto} error={errores.prioridad} onCambio={(x) => poner({ prioridad: x === porDefecto ? '' : x })}
                  opciones={opciones.prioridades.filter((p) => p.activa).map((p) => ({ valor: p.codigo, texto: p.nombre }))} />
                <Selector rotulo="Área" opcional vacia="Según el módulo" valor={v.areaId} error={errores.areaId} onCambio={(x) => poner({ areaId: x })}
                  opciones={opciones.areas.filter((a) => a.activo).map((a) => ({ valor: a.id, texto: a.nombre }))} />
                {puedeAsignar && (
                  <Selector rotulo="Responsable" opcional vacia="Sin asignar" valor={v.asignableId} error={errores.asignableId} deshabilitado={!asignables}
                    onCambio={(x) => poner({ asignableId: x })} opciones={(asignables ?? []).map((a) => ({ valor: a.id, texto: nombrePersona(a.nombre) }))} />
                )}
                <div className="sm:col-span-2">
                  <Campo rotulo="Trámite relacionado" opcional ayuda="ID FLIT o placa." error={errores.tramite}>
                    {(p) => <input {...p} className={flitInp} maxLength={60} value={v.tramite} onChange={(e) => poner({ tramite: e.target.value })} />}
                  </Campo>
                </div>
                <div className="flex min-w-0 flex-col gap-2 sm:col-span-2">
                  <FlitUploadBox label="Adjuntar archivos" hint="PDF, JPG o PNG · hasta 5 archivos de 10 MB" state="idle" multiple describedBy="error-adjuntos"
                    onFile={(f) => agregar([f])} onFiles={agregar} />
                  <p id="error-adjuntos" role="alert" className="m-0 text-[0.8125rem] text-[color:var(--kit-rojo-texto)] empty:hidden">{errorArchivo}</p>
                  {archivos.length > 0 && (
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Archivos por subir">
                      {archivos.map((f, i) => (
                        <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-sm">
                          <Icono nombre="documento" size={16} /><span className="min-w-0 flex-1 truncate">{f.name}</span>
                          <button type="button" className={flitBtnIconoSm} aria-label={`Quitar ${f.name}`} onClick={() => { setArchivos((l) => l.filter((_, j) => j !== i)); setErrorArchivo(undefined); }}>
                            <Icono nombre="cerrar" size={14} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </FlitAcordeon>
            {fallo && <InlineAlert tono="danger" titulo={fallo} />}
            <Pie>
              <GradientButton type="button" variant="secondary" disabled={ocupado} onClick={cerrar}>Volver</GradientButton>
              <GradientButton type="submit" ocupado={ocupado}>Crear ticket</GradientButton>
            </Pie>
          </form>
        )}
      </FlitModal>
      {confirmacion}
    </>
  );
}
