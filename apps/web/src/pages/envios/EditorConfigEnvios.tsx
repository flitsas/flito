// Épica #14712, bloque 3 — edición en sitio de una programación de envíos (UX §3.4; calco de la matriz
// de Tarifas). Bug #15200: N programaciones por compañía; origen `organismo`; nombre opcional.
// Única primaria: «Guardar configuración». Alta → POST …/programaciones; editar → PUT …/programaciones/:configId
// (compat PUT /config/:id si el endpoint nuevo aún no existe). 409 = otro guardó antes.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  MAX_LONGITUD_ASUNTO_ENVIO_SOPORTES, LIMITES_ENVIO_SOPORTES, TIPOS_SOPORTE_ENVIO, VARIABLES_ASUNTO_ENVIO_SOPORTES,
  type ConfigCompaniaEnvioSoportesRespuesta, type ConfigEnvioSoportesDto, type EmpaquetadoEnvioSoportes,
  type EstadoConfigEnvioSoportes, type GuardarConfigEnvioSoportesBody, type OrigenDestinatarioEnvio,
  type TipoSoporteEnvio, type UsuarioPruebaEnvioSoportes,
} from '@operaciones/shared-types';
import GradientButton from '../../components/flit/GradientButton';
import InlineAlert from '../../components/flit/InlineAlert';
import FlitComboboxBuscable, { type EstadoBuscable } from '../../components/flit/FlitComboboxBuscable';
import { FlitCard, FlitField, FlitPillButton, FlitTable, FlitTh, FlitTr, flitBtnSecondary, flitInp } from '../../components/flit/flitPageKit';
import { api, envioSoportesApi } from '../../lib/api';
import {
  ETIQUETA_EMPAQUETADO_ENVIO, ESTADO_CONFIG, conPunto, copyErrorEnvios, correoValido, erroresDeCampo, esConflicto, etiquetaTipo,
  hora12, listaHoras, partirCorreos,
} from '../../components/flito/envios/enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';
const rojo = 'text-[color:var(--kit-rojo-texto)]';
type Uso = 'para' | 'cc' | 'no';
type Campo = 'soportes' | 'para' | 'paraLibres' | 'ccLibres' | 'asunto' | 'horas' | 'usuario' | 'estado' | 'organismos' | 'nombre';

type OrganismoOpcion = { codigo: string; nombre: string; alias: string | null; correoEnvioSoportes: string | null };

const LISTA_VARS = VARIABLES_ASUNTO_ENVIO_SOPORTES.map((v) => `{${v}}`);
const usoDe = (o: OrigenDestinatarioEnvio, para: OrigenDestinatarioEnvio[], cc: OrigenDestinatarioEnvio[]): Uso =>
  (para.includes(o) ? 'para' : cc.includes(o) ? 'cc' : 'no');

function ErrorCampo({ id, children }: { id: string; children: ReactNode }) {
  return <p id={id} className={`m-0 mt-1 text-xs font-semibold ${rojo}`}>{children}</p>;
}

/** Valida en cliente con el mismo copy que el API (UX §3.4). */
function validar(f: {
  soportes: TipoSoporteEnvio[]; comprador: Uso; compania: Uso; organismo: Uso; organismosCodigos: string[];
  paraLibres: string[]; ccLibres: string[]; asunto: string; horas: number[]; usuarioId: number | null;
  estado: EstadoConfigEnvioSoportes; nombre: string;
}): Partial<Record<Campo, string>> {
  const e: Partial<Record<Campo, string>> = {};
  if (f.nombre.trim().length > LIMITES_ENVIO_SOPORTES.maxNombreProgramacion) {
    e.nombre = `Máximo ${LIMITES_ENVIO_SOPORTES.maxNombreProgramacion} caracteres.`;
  }
  if (f.soportes.length === 0) e.soportes = 'Elige al menos un soporte.';
  const tienePara = f.comprador === 'para' || f.compania === 'para' || f.organismo === 'para' || f.paraLibres.length > 0;
  if (!tienePara) {
    e.para = 'Elige al menos un destinatario en Para: trámite, compañía, organismo u otro correo.';
  }
  if (f.organismo !== 'no' && f.organismosCodigos.length === 0) {
    e.organismos = 'Elige al menos un organismo de tránsito, o marca «No se usa».';
  }
  if (f.organismosCodigos.length > LIMITES_ENVIO_SOPORTES.maxOrganismosPorProgramacion) {
    e.organismos = `Máximo ${LIMITES_ENVIO_SOPORTES.maxOrganismosPorProgramacion} organismos.`;
  }
  for (const [campo, lista] of [['paraLibres', f.paraLibres], ['ccLibres', f.ccLibres]] as const) {
    const malo = lista.find((c) => !correoValido(c));
    if (malo) e[campo] = `«${malo}» no es un correo válido.`;
    else if (lista.length > LIMITES_ENVIO_SOPORTES.maxCorreosLibresPorRol) e[campo] = `Máximo ${LIMITES_ENVIO_SOPORTES.maxCorreosLibresPorRol} correos.`;
  }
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
  organismosCodigos: 'organismos', nombre: 'nombre',
};
const CAMPOS_API = Object.keys(CAMPO_API);

export default function EditorConfigEnvios({ datos, programacion, usuarioSesionId, enfocarEstado, onCancelar, onGuardado, onSucio, onVerVigente }: {
  datos: ConfigCompaniaEnvioSoportesRespuesta;
  /** `null` = nueva programación (POST). */
  programacion: ConfigEnvioSoportesDto | null;
  usuarioSesionId: number | null;
  enfocarEstado: boolean;
  onCancelar: () => void;
  onGuardado: (r: ConfigCompaniaEnvioSoportesRespuesta) => void;
  onSucio: (sucio: boolean) => void;
  onVerVigente: () => void;
}) {
  const v = programacion;
  const nueva = v === null;
  const nombreCompania = datos.compania.nombre;
  const nCompania = datos.correosCompania.length;
  const [nombreProg, setNombreProg] = useState(v?.nombre ?? '');
  const [soportes, setSoportes] = useState<TipoSoporteEnvio[]>(v?.tiposSoporte ?? ['soat', 'impuesto']);
  const [comprador, setComprador] = useState<Uso>(v ? usoDe('comprador', v.paraOrigenes, v.ccOrigenes) : 'para');
  const [compania, setCompania] = useState<Uso>(v ? usoDe('compania', v.paraOrigenes, v.ccOrigenes) : nCompania ? 'cc' : 'no');
  const [organismo, setOrganismo] = useState<Uso>(v ? usoDe('organismo', v.paraOrigenes, v.ccOrigenes) : 'no');
  const [organismosCodigos, setOrganismosCodigos] = useState<string[]>(v?.organismosCodigos ?? []);
  const [para, setPara] = useState((v?.paraLibres ?? []).join(', '));
  const [cc, setCc] = useState((v?.ccLibres ?? []).join(', '));
  const [asunto, setAsunto] = useState(v?.asuntoPlantilla ?? 'Soportes {placa} · {compania}');
  const [horas, setHoras] = useState<number[]>(v?.horas ?? [8]);
  const [empaquetado, setEmpaquetado] = useState<EmpaquetadoEnvioSoportes>(v?.empaquetadoManualDefecto ?? 'un_correo_por_tramite');
  const [usuarioId, setUsuarioId] = useState<number | null>(v ? v.usuarioPrueba?.id ?? null : usuarioSesionId);
  const [estado, setEstado] = useState<EstadoConfigEnvioSoportes>(v?.estado ?? 'en_prueba');
  const [usuarios, setUsuarios] = useState<UsuarioPruebaEnvioSoportes[] | null>(null);
  const [estadoUsuarios, setEstadoUsuarios] = useState<EstadoBuscable>('cargando');
  const [organismos, setOrganismos] = useState<OrganismoOpcion[] | null>(null);
  const [estadoOrg, setEstadoOrg] = useState<'cargando' | 'lista' | 'error' | 'vacio'>('cargando');
  const [nonceOrg, setNonceOrg] = useState(0);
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
        if (nueva && usuarioSesionId !== null && !r.usuarios.some((u) => u.id === usuarioSesionId)) setUsuarioId(null);
      })
      .catch(() => { if (vivo) setEstadoUsuarios('error'); });
    return () => { vivo = false; };
  }, [nonceUsuarios, nueva, usuarioSesionId]);

  useEffect(() => {
    let vivo = true;
    setEstadoOrg('cargando');
    api.get<OrganismoOpcion[]>('/transito/organismos-config')
      .then((lista) => {
        if (!vivo) return;
        const xs = Array.isArray(lista) ? lista : [];
        setOrganismos(xs);
        setEstadoOrg(xs.length === 0 ? 'vacio' : 'lista');
      })
      .catch(() => { if (vivo) { setOrganismos(null); setEstadoOrg('error'); } });
    return () => { vivo = false; };
  }, [nonceOrg]);

  useEffect(() => { if (enfocarEstado) legendEstado.current?.focus(); }, [enfocarEstado]);

  const cambiar = <T,>(set: (x: T) => void) => (x: T) => {
    set(x);
    if (!tocado.current) { tocado.current = true; onSucio(true); }
  };

  const paraLibres = partirCorreos(para);
  const ccLibres = partirCorreos(cc);
  const usuarioElegido = usuarios?.find((u) => u.id === usuarioId) ?? (v?.usuarioPrueba?.id === usuarioId ? v?.usuarioPrueba ?? null : null);
  const ejemplo = asunto.replace(/\{placa\}/g, 'ZZA101').replace(/\{compania\}/g, nombreCompania).replace(/\{tramite\}/g, 'FL2-48211')
    .replace(/\{tipoTramite\}/g, 'Traspaso');

  const alternarOrganismo = (codigo: string) => {
    cambiar(setOrganismosCodigos)(
      organismosCodigos.includes(codigo)
        ? organismosCodigos.filter((c) => c !== codigo)
        : [...organismosCodigos, codigo],
    );
  };

  const guardar = async (ev: FormEvent) => {
    ev.preventDefault();
    setConflicto(false);
    setFalloRed(null);
    const errs = validar({
      soportes, comprador, compania, organismo, organismosCodigos, paraLibres, ccLibres, asunto, horas, usuarioId, estado,
      nombre: nombreProg,
    });
    setErrores(errs);
    if (Object.keys(errs).length) { requestAnimationFrame(() => resumenRef.current?.focus()); return; }
    const origenes = (rol: Uso, libres: string[]): OrigenDestinatarioEnvio[] => [
      ...(comprador === rol ? ['comprador' as const] : []),
      ...(compania === rol ? ['compania' as const] : []),
      ...(organismo === rol ? ['organismo' as const] : []),
      ...(libres.length ? ['libre' as const] : []),
    ];
    const campos = {
      tiposSoporte: TIPOS_SOPORTE_ENVIO.filter((t) => soportes.includes(t)),
      horas: [...horas].sort((a, b) => a - b),
      paraOrigenes: origenes('para', paraLibres),
      ccOrigenes: origenes('cc', ccLibres),
      paraLibres,
      ccLibres,
      organismosCodigos: organismo === 'no' ? [] : organismosCodigos,
      nombre: nombreProg.trim() || null,
      asuntoPlantilla: asunto.trim(),
      empaquetadoManualDefecto: empaquetado,
      usuarioPruebaId: usuarioId,
      estado,
    };
    setGuardando(true);
    try {
      let r: ConfigCompaniaEnvioSoportesRespuesta;
      if (nueva) {
        r = await envioSoportesApi.crearProgramacion(datos.compania.id, campos);
      } else {
        const body: GuardarConfigEnvioSoportesBody = { ...campos, versionBaseId: v.id };
        try {
          r = await envioSoportesApi.guardarProgramacion(datos.compania.id, v.id, body);
        } catch (e) {
          // Gap: si el endpoint por línea aún no está, cae al PUT compat (una abierta).
          if (e && typeof e === 'object' && 'status' in e && (e as { status: number }).status === 501) {
            r = await envioSoportesApi.guardarConfig(datos.compania.id, body);
          } else throw e;
        }
      }
      onSucio(false);
      onGuardado(r);
    } catch (e) {
      setGuardando(false);
      if (esConflicto(e)) { setConflicto(true); return; }
      const camposErr = erroresDeCampo(e, CAMPOS_API);
      if (camposErr?.length) {
        const nuevos: Partial<Record<Campo, string>> = {};
        for (const c of camposErr) {
          const destino = CAMPO_API[c.campo] ?? 'estado';
          const lista = c.campo === 'paraLibres' ? paraLibres : c.campo === 'ccLibres' ? ccLibres : null;
          nuevos[destino] ??= lista && c.indice !== null && lista[c.indice] ? `«${lista[c.indice]}» ${conPunto(c.mensaje)}` : c.mensaje;
        }
        setErrores(nuevos);
        requestAnimationFrame(() => resumenRef.current?.focus());
        return;
      }
      setFalloRed(copyErrorEnvios(e, 'No se pudo guardar la programación.'));
    }
  };

  const cancelar = () => {
    if (tocado.current && !window.confirm(`Tienes cambios sin guardar en la programación de ${nombreCompania}. ¿Salir y perderlos?`)) return;
    onSucio(false);
    onCancelar();
  };

  const radios = (fila: 'comprador' | 'compania' | 'organismo', valor: Uso, set: (u: Uso) => void, sinUso: boolean) =>
    (['para', 'cc', 'no'] as const).map((o) => (
      <td key={o} className="px-3 py-2 text-center">
        <input type="radio" name={`origen-${fila}`} checked={valor === o} onChange={() => cambiar(set)(o)}
          disabled={sinUso && o !== 'no'}
          aria-label={`${fila === 'comprador' ? 'Correo del trámite' : fila === 'compania' ? 'Correos de la compañía' : 'Organismos de tránsito'} ${o === 'para' ? 'en Para' : o === 'cc' ? 'en CC' : 'no se usa'}`} />
      </td>
    ));
  const listaErrores = Object.values(errores);
  const describe = (campo: Campo, ayuda?: string) => [ayuda, errores[campo] ? `error-${campo}` : null].filter(Boolean).join(' ') || undefined;
  const titulo = nueva ? 'Nueva programación' : (v.nombre?.trim() || 'Editar programación');

  return (
    <FlitCard>
      <h2 className="text-base font-bold text-[color:var(--color-text-primary)]">{nombreCompania} — {titulo}</h2>
      <form className="mt-4 space-y-6" onSubmit={guardar} noValidate>
        {conflicto && (
          <InlineAlert tono="danger" titulo="Alguien guardó otra versión de esta programación mientras editabas.">
            <p className="m-0">Tus cambios no se guardaron.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={flitBtnSecondary} onClick={() => { onSucio(false); onVerVigente(); }}>Ver las programaciones</button>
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

        <div>
          <FlitField label="Nombre de la programación (opcional)" inputId="nombre-prog">
            <input id="nombre-prog" className={flitInp} maxLength={LIMITES_ENVIO_SOPORTES.maxNombreProgramacion}
              value={nombreProg} aria-invalid={!!errores.nombre || undefined} aria-describedby={describe('nombre', 'ayuda-nombre')}
              onChange={(e) => cambiar(setNombreProg)(e.target.value)} placeholder="p. ej. Derechos a OT" />
          </FlitField>
          <p id="ayuda-nombre" className={`m-0 mt-1 text-xs ${secundario}`}>Sirve para distinguir varias programaciones de la misma compañía.</p>
          {errores.nombre && <ErrorCampo id="error-nombre">{errores.nombre}</ErrorCampo>}
        </div>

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
              <FlitTr>
                <th scope="row" className="px-3 py-2 text-left text-sm font-medium">
                  Organismos de tránsito
                  <span className={`block text-xs font-normal ${secundario}`}>Lista fija al guardar; sin correo no bloquea</span>
                </th>
                {radios('organismo', organismo, setOrganismo, estadoOrg === 'vacio')}
              </FlitTr>
            </tbody>
          </FlitTable>
          {errores.para && <ErrorCampo id="error-para">{errores.para}</ErrorCampo>}

          {organismo !== 'no' && (
            <div className="space-y-2" aria-describedby={describe('organismos', 'ayuda-org')}>
              <p className="m-0 text-sm font-semibold text-[color:var(--color-text-primary)]">Organismos incluidos</p>
              {estadoOrg === 'cargando' && (
                <div role="status" aria-label="Cargando organismos" className="space-y-2">
                  {[0, 1, 2].map((i) => <div key={i} className="kit-esqueleto h-8 w-full" />)}
                </div>
              )}
              {estadoOrg === 'error' && (
                <div role="alert" className="flex flex-wrap items-center gap-2">
                  <p className={`m-0 text-sm font-semibold ${rojo}`}>No se pudo cargar la lista de organismos.</p>
                  <button type="button" className={flitBtnSecondary} onClick={() => setNonceOrg((x) => x + 1)}>Reintentar</button>
                </div>
              )}
              {estadoOrg === 'vacio' && (
                <p className={`m-0 text-sm ${secundario}`}>No hay organismos configurados. Créalos en Tránsito → Organismos.</p>
              )}
              {estadoOrg === 'lista' && organismos && (
                <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto rounded-[9px] border border-[color:var(--color-border)] p-2">
                  {organismos.map((o) => {
                    const etiqueta = o.alias?.trim() || o.nombre;
                    const sinCorreo = !o.correoEnvioSoportes;
                    return (
                      <label key={o.codigo} className="flex min-h-9 cursor-pointer items-start gap-2 text-sm">
                        <input type="checkbox" className="mt-1" checked={organismosCodigos.includes(o.codigo)}
                          onChange={() => alternarOrganismo(o.codigo)} />
                        <span className="min-w-0">
                          <span className="font-medium">{etiqueta}</span>
                          <span className={`block text-xs ${secundario}`}>
                            {o.codigo}{sinCorreo ? ' · sin correo (no bloquea)' : ''}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              <p id="ayuda-org" className={`m-0 text-xs ${secundario}`}>
                Se fijan al guardar. Un organismo sin correo se omite al enviar; el manual permite escribir Para a mano.
              </p>
              {errores.organismos && <ErrorCampo id="error-organismos">{errores.organismos}</ErrorCampo>}
            </div>
          )}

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
          <p id="ayuda-usuario" className={`m-0 mt-1 text-xs ${secundario}`}>Recibe los correos cuando la programación está en prueba y los de «Probar envío».</p>
          {errores.usuario && <ErrorCampo id="error-usuario">{errores.usuario}</ErrorCampo>}
        </div>

        <fieldset className="space-y-2">
          <legend ref={legendEstado} tabIndex={-1} className="rounded text-sm font-bold text-[color:var(--color-text-primary)] outline-none focus-visible:outline-2 focus-visible:outline-[color:var(--kit-azul)]">Estado</legend>
          {([
            ['activa', 'Envía a los destinatarios reales a las horas elegidas.'],
            ['en_prueba', 'Envía todo, pero solo al usuario de prueba, con «[PRUEBA]» en el asunto.'],
            ['pausada', 'No sale ningún correo de esta programación: ni automático ni a mano.'],
          ] as Array<[EstadoConfigEnvioSoportes, string]>).map(([e, desc]) => (
            <label key={e} className={`flex items-start gap-2 text-sm ${nueva && e !== 'en_prueba' ? secundario : ''}`}>
              <input type="radio" name="estado-config" className="mt-1" checked={estado === e} disabled={nueva && e !== 'en_prueba'}
                onChange={() => cambiar(setEstado)(e)} />
              <span><strong className="font-semibold">{ESTADO_CONFIG[e].texto}</strong> <span className={secundario}>{desc}</span></span>
            </label>
          ))}
          {nueva && <p className={`m-0 text-xs ${secundario}`}>Una programación nueva arranca en prueba; actívala cuando estés conforme.</p>}
          {errores.estado && <ErrorCampo id="error-estado">{errores.estado}</ErrorCampo>}
        </fieldset>

        <p className={`m-0 text-sm ${secundario}`}>
          {nueva
            ? 'Al guardar se crea una programación nueva sin tocar las demás.'
            : 'Al guardar, esta versión reemplaza solo esta programación; las hermanas no se tocan.'}
        </p>
        {falloRed && <p role="alert" className={`m-0 text-sm font-semibold ${rojo}`}>{falloRed}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" onClick={cancelar} disabled={guardando}>Cancelar</GradientButton>
          <GradientButton type="submit" className="w-full sm:w-auto" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar configuración'}</GradientButton>
        </div>
      </form>
    </FlitCard>
  );
}
