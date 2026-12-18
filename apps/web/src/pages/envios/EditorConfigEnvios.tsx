// Épica #14712, bloque 3 — edición en sitio de la configuración de envíos de una compañía (UX §3.4; calco de la matriz
// de Tarifas). Única primaria: «Guardar configuración». Guarda una versión NUEVA con `PUT /config/:companiaId` y el
// `versionBaseId` sobre el que se editó: 409 = otro guardó antes → aviso + «Ver la vigente». Los 400 traen el copy de
// Zod listo y se pintan junto al campo. Los correos de la compañía se editan en la ficha del cliente (contrato:
// `PUT /companias/:id/correos`), aquí solo se ven y se eligen como origen.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  MAX_LONGITUD_ASUNTO_ENVIO_SOPORTES, LIMITES_ENVIO_SOPORTES, TIPOS_SOPORTE_ENVIO, VARIABLES_ASUNTO_ENVIO_SOPORTES,
  type ConfigCompaniaEnvioSoportesRespuesta, type EmpaquetadoEnvioSoportes, type EstadoConfigEnvioSoportes,
  type GuardarConfigEnvioSoportesBody, type OrigenDestinatarioEnvio, type TipoSoporteEnvio, type UsuarioPruebaEnvioSoportes,
} from '@operaciones/shared-types';
import GradientButton from '../../components/flit/GradientButton';
import InlineAlert from '../../components/flit/InlineAlert';
import FlitComboboxBuscable, { type EstadoBuscable } from '../../components/flit/FlitComboboxBuscable';
import { FlitCard, FlitField, FlitPillButton, FlitTable, FlitTh, FlitTr, flitBtnSecondary, flitInp } from '../../components/flit/flitPageKit';
import { envioSoportesApi } from '../../lib/api';
import {
  ETIQUETA_EMPAQUETADO_ENVIO, ESTADO_CONFIG, conPunto, copyErrorEnvios, correoValido, erroresDeCampo, esConflicto, etiquetaTipo,
  hora12, listaHoras, partirCorreos,
} from '../../components/flito/envios/enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';
const rojo = 'text-[color:var(--kit-rojo-texto)]';
type Uso = 'para' | 'cc' | 'no';
type Campo = 'soportes' | 'para' | 'paraLibres' | 'ccLibres' | 'asunto' | 'horas' | 'usuario' | 'estado';

const LISTA_VARS = VARIABLES_ASUNTO_ENVIO_SOPORTES.map((v) => `{${v}}`);
const usoDe = (o: OrigenDestinatarioEnvio, para: OrigenDestinatarioEnvio[], cc: OrigenDestinatarioEnvio[]): Uso =>
  (para.includes(o) ? 'para' : cc.includes(o) ? 'cc' : 'no');

function ErrorCampo({ id, children }: { id: string; children: ReactNode }) {
  return <p id={id} className={`m-0 mt-1 text-xs font-semibold ${rojo}`}>{children}</p>;
}

/** Valida en cliente con el mismo copy que el API (UX §3.4). */
function validar(f: {
  soportes: TipoSoporteEnvio[]; comprador: Uso; compania: Uso; paraLibres: string[]; ccLibres: string[]; asunto: string;
  horas: number[]; usuarioId: number | null; estado: EstadoConfigEnvioSoportes;
}): Partial<Record<Campo, string>> {
  const e: Partial<Record<Campo, string>> = {};
  if (f.soportes.length === 0) e.soportes = 'Elige al menos un soporte.';
  if (f.comprador !== 'para' && f.compania !== 'para' && f.paraLibres.length === 0) {
    e.para = 'Elige al menos un destinatario en Para: el correo del trámite, los de la compañía u otro correo.';
  }
  for (const [campo, lista] of [['paraLibres', f.paraLibres], ['ccLibres', f.ccLibres]] as const) {
    const malo = lista.find((c) => !correoValido(c));
    if (malo) e[campo] = `«${malo}» no es un correo válido.`;
    else if (lista.length > LIMITES_ENVIO_SOPORTES.maxCorreosLibresPorRol) e[campo] = `Máximo ${LIMITES_ENVIO_SOPORTES.maxCorreosLibresPorRol} correos.`;
  }
  // Otros correos pueden ir en Para y en CC a la vez; lo que no puede es el mismo correo en los dos.
  const repetido = e.ccLibres ? undefined : f.paraLibres.find((c) => f.ccLibres.includes(c));
  if (repetido) e.ccLibres = `«${repetido}» está en Para y en CC. Déjalo solo en uno.`;
  const desconocidas = [...f.asunto.matchAll(/\{+([^{}]*)\}+/g)].map((m) => m[0]).filter((v) => !LISTA_VARS.includes(v));
  if (f.asunto.trim() === '') e.asunto = 'Escribe el asunto.';
  else if (desconocidas.length) e.asunto = `${desconocidas[0]} no es una variable válida. Usa {placa}, {tramite}, {compania} o {tipoTramite}.`;
  if (f.horas.length === 0) e.horas = 'Elige al menos una hora.';
  if (f.estado === 'en_prueba' && f.usuarioId === null) e.usuario = 'Para dejarla en prueba, elige el usuario de prueba.';
  return e;
}

const CAMPO_API: Record<string, Campo> = {
  tiposSoporte: 'soportes', horas: 'horas', paraOrigenes: 'para', ccOrigenes: 'ccLibres', paraLibres: 'paraLibres',
  ccLibres: 'ccLibres', asuntoPlantilla: 'asunto', usuarioPruebaId: 'usuario', estado: 'estado',
};
const CAMPOS_API = Object.keys(CAMPO_API);

export default function EditorConfigEnvios({ datos, usuarioSesionId, enfocarEstado, onCancelar, onGuardado, onSucio, onVerVigente }: {
  datos: ConfigCompaniaEnvioSoportesRespuesta;
  usuarioSesionId: number | null;
  /** «Reanudar» abre el editor con el foco en «Estado» (UX §3.3). */
  enfocarEstado: boolean;
  onCancelar: () => void;
  onGuardado: (r: ConfigCompaniaEnvioSoportesRespuesta) => void;
  onSucio: (sucio: boolean) => void;
  onVerVigente: () => void;
}) {
  const v = datos.vigente;
  const nueva = v === null;
  const nombre = datos.compania.nombre;
  const nCompania = datos.correosCompania.length;
  const [soportes, setSoportes] = useState<TipoSoporteEnvio[]>(v?.tiposSoporte ?? ['soat', 'impuesto']);
  const [comprador, setComprador] = useState<Uso>(v ? usoDe('comprador', v.paraOrigenes, v.ccOrigenes) : 'para');
  const [compania, setCompania] = useState<Uso>(v ? usoDe('compania', v.paraOrigenes, v.ccOrigenes) : nCompania ? 'cc' : 'no');
  const [para, setPara] = useState((v?.paraLibres ?? []).join(', '));
  const [cc, setCc] = useState((v?.ccLibres ?? []).join(', '));
  const [asunto, setAsunto] = useState(v?.asuntoPlantilla ?? 'Soportes {placa} · {compania}');
  const [horas, setHoras] = useState<number[]>(v?.horas ?? [8]);
  const [empaquetado, setEmpaquetado] = useState<EmpaquetadoEnvioSoportes>(v?.empaquetadoManualDefecto ?? 'un_correo_por_tramite');
  const [usuarioId, setUsuarioId] = useState<number | null>(v ? v.usuarioPrueba?.id ?? null : usuarioSesionId);
  const [estado, setEstado] = useState<EstadoConfigEnvioSoportes>(v?.estado ?? 'en_prueba');
  const [usuarios, setUsuarios] = useState<UsuarioPruebaEnvioSoportes[] | null>(null);
  const [estadoUsuarios, setEstadoUsuarios] = useState<EstadoBuscable>('cargando');
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [errores, setErrores] = useState<Partial<Record<Campo, string>>>({});
  const [conflicto, setConflicto] = useState(false);
  const [falloRed, setFalloRed] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [nonceUsuarios, setNonceUsuarios] = useState(0);
  const tocado = useRef(false);
  const legendEstado = useRef<HTMLLegendElement>(null);
  const resumenRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    setEstadoUsuarios('cargando');
    envioSoportesApi.usuariosPrueba()
      .then((r) => {
        if (!vivo) return;
        setUsuarios(r.usuarios);
        setEstadoUsuarios('lista');
        // Config nueva: el usuario de sesión solo si es elegible como usuario de prueba.
        if (nueva && usuarioSesionId !== null && !r.usuarios.some((u) => u.id === usuarioSesionId)) setUsuarioId(null);
      })
      .catch(() => { if (vivo) setEstadoUsuarios('error'); });
    return () => { vivo = false; };
  }, [nonceUsuarios, nueva, usuarioSesionId]);

  useEffect(() => { if (enfocarEstado) legendEstado.current?.focus(); }, [enfocarEstado]);

  const cambiar = <T,>(set: (x: T) => void) => (x: T) => {
    set(x);
    if (!tocado.current) { tocado.current = true; onSucio(true); }
  };

  const paraLibres = partirCorreos(para);
  const ccLibres = partirCorreos(cc);
  const usuarioElegido = usuarios?.find((u) => u.id === usuarioId) ?? (v?.usuarioPrueba?.id === usuarioId ? v?.usuarioPrueba ?? null : null);
  const ejemplo = asunto.replace(/\{placa\}/g, 'ZZA101').replace(/\{compania\}/g, nombre).replace(/\{tramite\}/g, 'FL2-48211')
    .replace(/\{tipoTramite\}/g, 'Traspaso');

  const guardar = async (ev: FormEvent) => {
    ev.preventDefault();
    setConflicto(false);
    setFalloRed(null);
    const errs = validar({ soportes, comprador, compania, paraLibres, ccLibres, asunto, horas, usuarioId, estado });
    setErrores(errs);
    if (Object.keys(errs).length) { requestAnimationFrame(() => resumenRef.current?.focus()); return; }
    const origenes = (rol: Uso, libres: string[]): OrigenDestinatarioEnvio[] => [
      ...(comprador === rol ? ['comprador' as const] : []),
      ...(compania === rol ? ['compania' as const] : []),
      ...(libres.length ? ['libre' as const] : []),
    ];
    const body: GuardarConfigEnvioSoportesBody = {
      versionBaseId: v?.id ?? null,
      tiposSoporte: TIPOS_SOPORTE_ENVIO.filter((t) => soportes.includes(t)),
      horas: [...horas].sort((a, b) => a - b),
      paraOrigenes: origenes('para', paraLibres),
      ccOrigenes: origenes('cc', ccLibres),
      paraLibres,
      ccLibres,
      asuntoPlantilla: asunto.trim(),
      empaquetadoManualDefecto: empaquetado,
      usuarioPruebaId: usuarioId,
      estado,
    };
    setGuardando(true);
    try {
      const r = await envioSoportesApi.guardarConfig(datos.compania.id, body);
      onSucio(false);
      onGuardado(r);
    } catch (e) {
      setGuardando(false);
      if (esConflicto(e)) { setConflicto(true); return; }
      const campos = erroresDeCampo(e, CAMPOS_API);
      if (campos?.length) {
        const nuevos: Partial<Record<Campo, string>> = {};
        for (const c of campos) {
          const destino = CAMPO_API[c.campo] ?? 'estado';
          const lista = c.campo === 'paraLibres' ? paraLibres : c.campo === 'ccLibres' ? ccLibres : null;
          nuevos[destino] ??= lista && c.indice !== null && lista[c.indice] ? `«${lista[c.indice]}» ${conPunto(c.mensaje)}` : c.mensaje;
        }
        setErrores(nuevos);
        requestAnimationFrame(() => resumenRef.current?.focus());
        return;
      }
      setFalloRed(copyErrorEnvios(e, 'No se pudo guardar la configuración.'));
    }
  };

  const cancelar = () => {
    if (tocado.current && !window.confirm(`Tienes cambios sin guardar en la configuración de ${nombre}. ¿Salir y perderlos?`)) return;
    onSucio(false);
    onCancelar();
  };

  const radios = (fila: 'comprador' | 'compania', valor: Uso, set: (u: Uso) => void, sinUso: boolean) =>
    (['para', 'cc', 'no'] as const).map((o) => (
      <td key={o} className="px-3 py-2 text-center">
        <input type="radio" name={`origen-${fila}`} checked={valor === o} onChange={() => cambiar(set)(o)}
          disabled={sinUso && o !== 'no'}
          aria-label={`${fila === 'comprador' ? 'Correo del trámite' : 'Correos de la compañía'} ${o === 'para' ? 'en Para' : o === 'cc' ? 'en CC' : 'no se usa'}`} />
      </td>
    ));
  const listaErrores = Object.values(errores);
  const describe = (campo: Campo, ayuda?: string) => [ayuda, errores[campo] ? `error-${campo}` : null].filter(Boolean).join(' ') || undefined;

  return (
    <FlitCard>
      <h2 className="text-base font-bold text-[color:var(--color-text-primary)]">{nombre} — {nueva ? 'Configurar envíos' : 'Editar configuración'}</h2>
      <form className="mt-4 space-y-6" onSubmit={guardar} noValidate>
        {conflicto && (
          <InlineAlert tono="danger" titulo="Alguien guardó otra versión de esta configuración mientras editabas.">
            <p className="m-0">Tus cambios no se guardaron.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={flitBtnSecondary} onClick={() => { onSucio(false); onVerVigente(); }}>Ver la vigente</button>
            </div>
          </InlineAlert>
        )}
        {listaErrores.length > 0 && (
          <div ref={resumenRef} tabIndex={-1} className="rounded-[9px] outline-none focus-visible:outline-2 focus-visible:outline-[color:var(--kit-azul)]">
            <InlineAlert tono="danger" titulo={listaErrores.length === 1 ? 'Hay 1 cosa por corregir antes de guardar.' : `Hay ${listaErrores.length} cosas por corregir antes de guardar.`}>
              <ul className="m-0 list-disc pl-5">{listaErrores.map((e) => <li key={e}>{e}</li>)}</ul>
            </InlineAlert>
          </div>
        )}

        <fieldset className="space-y-2" aria-describedby={describe('soportes')}>
          <legend className="text-sm font-bold text-[color:var(--color-text-primary)]">Soportes que se envían</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {TIPOS_SOPORTE_ENVIO.map((t) => (
              <label key={t} className="inline-flex min-h-10 items-center gap-2 text-sm">
                <input type="checkbox" checked={soportes.includes(t)}
                  onChange={(e) => cambiar(setSoportes)(e.target.checked ? [...soportes, t] : soportes.filter((x) => x !== t))} />
                {etiquetaTipo(t)}
              </label>
            ))}
          </div>
          <p className={`m-0 text-sm ${secundario}`}>Solo el envío automático exige estos. En la bandeja manual ves y eliges cualquier soporte que el trámite ya tenga, aunque no esté aquí.</p>
          {errores.soportes && <ErrorCampo id="error-soportes">{errores.soportes}</ErrorCampo>}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-bold text-[color:var(--color-text-primary)]">Envío manual por defecto</legend>
          <fieldset className="m-0 space-y-2 border-0 p-0">
            {(['un_correo_por_tramite', 'un_correo_varios_tramites'] as const).map((m) => (
              <label key={m} className="flex cursor-pointer items-start gap-2 text-sm">
                <input type="radio" name="empaquetado-config" checked={empaquetado === m} onChange={() => cambiar(setEmpaquetado)(m)} className="mt-1" />
                <span>{ETIQUETA_EMPAQUETADO_ENVIO[m]}</span>
              </label>
            ))}
          </fieldset>
          <p className={`m-0 text-xs ${secundario}`}>Preselección del modal «Enviar soportes» en la bandeja.</p>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-bold text-[color:var(--color-text-primary)]">Destinatarios</legend>
          <FlitTable matriz label="Origen de los destinatarios">
            <thead>
              <FlitTr><FlitTh>Origen</FlitTh><FlitTh center>Para</FlitTh><FlitTh center>CC</FlitTh><FlitTh center>No se usa</FlitTh></FlitTr>
            </thead>
            <tbody>
              <FlitTr>
                <th scope="row" className="px-3 py-2 text-left text-sm font-medium">
                  Correo del trámite
                  <span className={`block text-xs font-normal ${secundario}`}>La columna «Correo» de Gestión Trámites</span>
                </th>
                {radios('comprador', comprador, setComprador, false)}
              </FlitTr>
              <FlitTr>
                <th scope="row" className="px-3 py-2 text-left text-sm font-medium">
                  Correos de la compañía ({nCompania})
                  {nCompania === 0 && <span className={`block text-xs font-normal ${secundario}`}>Escribe al menos un correo en la ficha del cliente para usarlos</span>}
                </th>
                {radios('compania', compania, setCompania, nCompania === 0)}
              </FlitTr>
            </tbody>
          </FlitTable>
          {errores.para && <ErrorCampo id="error-para">{errores.para}</ErrorCampo>}
          <div className="rounded-[9px] border border-[color:var(--color-border)] px-3 py-2 text-sm">
            <p className="m-0 font-semibold">Correos de la compañía</p>
            <p className={`m-0 mt-1 break-all ${secundario}`}>{nCompania ? datos.correosCompania.join(', ') : 'Ninguno'}</p>
            <p className={`m-0 mt-1 text-xs ${secundario}`}>
              Se editan en la ficha del cliente, en <Link to="/clients" className="flit-focus rounded font-semibold text-[color:var(--color-action)] hover:underline">Clientes y proveedores</Link>.
            </p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <FlitField label="Otros correos en Para" inputId="para-libres">
                <textarea id="para-libres" className={flitInp} rows={2} value={para} aria-invalid={!!errores.paraLibres || undefined}
                  aria-describedby={describe('paraLibres', 'ayuda-libres')} onChange={(e) => cambiar(setPara)(e.target.value)} />
              </FlitField>
              {errores.paraLibres && <ErrorCampo id="error-paraLibres">{errores.paraLibres}</ErrorCampo>}
            </div>
            <div>
              <FlitField label="Otros correos en CC" inputId="cc-libres">
                <textarea id="cc-libres" className={flitInp} rows={2} value={cc} aria-invalid={!!errores.ccLibres || undefined}
                  aria-describedby={describe('ccLibres', 'ayuda-libres')} onChange={(e) => cambiar(setCc)(e.target.value)} />
              </FlitField>
              {errores.ccLibres && <ErrorCampo id="error-ccLibres">{errores.ccLibres}</ErrorCampo>}
            </div>
          </div>
          <p id="ayuda-libres" className={`m-0 text-xs ${secundario}`}>
            Uno por línea o separados por coma. Máximo {LIMITES_ENVIO_SOPORTES.maxCorreosLibresPorRol}. Un mismo correo no puede ir en Para y en CC.
          </p>
        </fieldset>

        <div>
          <FlitField label="Asunto" inputId="asunto">
            <input id="asunto" className={flitInp} maxLength={MAX_LONGITUD_ASUNTO_ENVIO_SOPORTES} value={asunto}
              aria-invalid={!!errores.asunto || undefined} aria-describedby={describe('asunto', 'ayuda-asunto')}
              onChange={(e) => cambiar(setAsunto)(e.target.value)} />
          </FlitField>
          <p id="ayuda-asunto" className={`m-0 mt-1 text-xs ${secundario}`}>
            Puedes usar {'{placa}'}, {'{tramite}'}, {'{compania}'} y {'{tipoTramite}'}.
          </p>
          <p className="m-0 mt-1 break-words text-sm">Así se verá: «{ejemplo}»</p>
          {errores.asunto && <ErrorCampo id="error-asunto">{errores.asunto}</ErrorCampo>}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-bold text-[color:var(--color-text-primary)]">Horas de envío (hora de Colombia)</legend>
          <div role="group" aria-label="Horas de envío" className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-12">
            {Array.from({ length: 24 }, (_, h) => (
              <FlitPillButton key={h} active={horas.includes(h)} pressed={horas.includes(h)}
                onClick={() => cambiar(setHoras)(horas.includes(h) ? horas.filter((x) => x !== h) : [...horas, h].sort((a, b) => a - b))}>
                {hora12(h)}
              </FlitPillButton>
            ))}
          </div>
          <p className="m-0 text-sm" aria-live="polite">
            {horas.length === 0 ? 'Ninguna hora elegida.' : `${horas.length === 1 ? '1 envío al día' : `${horas.length} envíos al día`}: ${listaHoras(horas)}`}
          </p>
          {errores.horas && <ErrorCampo id="error-horas">{errores.horas}</ErrorCampo>}
        </fieldset>

        <div>
          <FlitField label="Usuario de prueba" inputId="usuario-prueba">
            <FlitComboboxBuscable id="usuario-prueba"
              etiquetaSeleccion={usuarioElegido ? `${usuarioElegido.nombre} · ${usuarioElegido.correo}` : null}
              placeholder="Elige el usuario de prueba" seleccionadoId={usuarioId === null ? null : String(usuarioId)}
              onElegir={(id) => { cambiar(setUsuarioId)(id ? Number(id) : null); setAbierto(false); }}
              abierto={abierto} onAbiertoChange={setAbierto} texto={texto} onTextoChange={setTexto} estado={estadoUsuarios}
              opciones={(usuarios ?? [])
                .filter((u) => `${u.nombre} ${u.correo}`.toLowerCase().includes(texto.trim().toLowerCase()))
                .map((u) => ({ id: String(u.id), principal: u.nombre, detalle: u.correo }))}
              truncado={false} onReintentar={() => setNonceUsuarios((x) => x + 1)} describedBy={describe('usuario', 'ayuda-usuario')}
              placeholderBusqueda="Buscar por nombre o correo" ariaLabelBusqueda="Buscar usuario de prueba" ariaLabelLista="Usuarios internos"
              copy={{
                pista: 'Escribe el nombre o el correo.', cargando: 'Cargando usuarios…', error: 'No se pudieron cargar los usuarios.',
                sinResultados: 'Ningún usuario coincide.', anuncio: (k) => `${k} usuarios`, truncado: 'Hay más resultados: afina la búsqueda.',
              }} />
          </FlitField>
          <p id="ayuda-usuario" className={`m-0 mt-1 text-xs ${secundario}`}>Recibe los correos cuando la configuración está en prueba y los de «Probar envío».</p>
          {errores.usuario && <ErrorCampo id="error-usuario">{errores.usuario}</ErrorCampo>}
        </div>

        <fieldset className="space-y-2">
          <legend ref={legendEstado} tabIndex={-1} className="rounded text-sm font-bold text-[color:var(--color-text-primary)] outline-none focus-visible:outline-2 focus-visible:outline-[color:var(--kit-azul)]">Estado</legend>
          {([
            ['activa', 'Envía a los destinatarios reales a las horas elegidas.'],
            ['en_prueba', 'Envía todo, pero solo al usuario de prueba, con «[PRUEBA]» en el asunto.'],
            ['pausada', 'No sale ningún correo: ni automático ni a mano.'],
          ] as Array<[EstadoConfigEnvioSoportes, string]>).map(([e, desc]) => (
            <label key={e} className={`flex items-start gap-2 text-sm ${nueva && e !== 'en_prueba' ? secundario : ''}`}>
              <input type="radio" name="estado-config" className="mt-1" checked={estado === e} disabled={nueva && e !== 'en_prueba'}
                onChange={() => cambiar(setEstado)(e)} />
              <span><strong className="font-semibold">{ESTADO_CONFIG[e].texto}</strong> <span className={secundario}>{desc}</span></span>
            </label>
          ))}
          {nueva && <p className={`m-0 text-xs ${secundario}`}>Una configuración nueva arranca en prueba; actívala cuando estés conforme.</p>}
          {errores.estado && <ErrorCampo id="error-estado">{errores.estado}</ErrorCampo>}
        </fieldset>

        <p className={`m-0 text-sm ${secundario}`}>Al guardar, esta versión reemplaza a la vigente y la anterior queda en el historial.</p>
        {falloRed && <p role="alert" className={`m-0 text-sm font-semibold ${rojo}`}>{falloRed}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" onClick={cancelar} disabled={guardando}>Cancelar</GradientButton>
          <GradientButton type="submit" className="w-full sm:w-auto" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar configuración'}</GradientButton>
        </div>
      </form>
    </FlitCard>
  );
}
