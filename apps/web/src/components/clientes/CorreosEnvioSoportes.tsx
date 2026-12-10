// Épica #14712 — «Correos para envío de soportes» en la ficha del cliente (`clients.correos_envio_soportes`, ≤ 10).
// Lectura con `GET /flito/envio-soportes/companias/:id/correos` (función `envio_soportes.config.ver`, lectura de PII
// registrada) y edición con `PUT …/correos` (función `envio_soportes.compania.editar_correos`; el cambio queda en el
// historial del cliente). Cuatro estados; los 400 traen el copy de Zod listo para mostrarse junto al campo.
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LIMITES_ENVIO_SOPORTES } from '@operaciones/shared-types';
import GradientButton from '../flit/GradientButton';
import { FlitEmpty, flitBtnSecondary, flitInp } from '../flit/flitPageKit';
import { toastOk } from '../flit/ToastFlito';
import { envioSoportesApi } from '../../lib/api';
import { conPunto, copyErrorEnvios, correoValido, erroresDeCampo, esDatosInvalidos, partirCorreos } from '../flito/envios/enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';
const rojo = 'text-[color:var(--kit-rojo-texto)]';
const MAX = LIMITES_ENVIO_SOPORTES.maxCorreosCompania;

export default function CorreosEnvioSoportes({ clienteId, clienteNombre, editable }: {
  clienteId: number; clienteNombre: string; editable: boolean;
}) {
  const uid = useId();
  const [correos, setCorreos] = useState<string[] | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState('');
  const [errorCampo, setErrorCampo] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    setErrorCarga(null);
    envioSoportesApi.correosCompania(clienteId)
      .then((r) => { if (vivo) setCorreos(r.correos); })
      .catch((e) => { if (vivo) setErrorCarga(copyErrorEnvios(e, 'No se pudieron cargar los correos.')); });
    return () => { vivo = false; };
  }, [clienteId, nonce]);

  const abrir = () => { setTexto((correos ?? []).join('\n')); setErrorCampo(null); setEditando(true); };

  const guardar = async (ev: FormEvent) => {
    ev.preventDefault();
    const lista = partirCorreos(texto);
    const malo = lista.find((c) => !correoValido(c));
    if (malo) { setErrorCampo(`«${malo}» no es un correo válido.`); return; }
    if (lista.length > MAX) { setErrorCampo(`Máximo ${MAX} correos de la compañía.`); return; }
    setGuardando(true);
    setErrorCampo(null);
    try {
      const r = await envioSoportesApi.guardarCorreosCompania(clienteId, lista);
      setCorreos(r.correos);
      setEditando(false);
      toastOk(`Correos para envío de soportes de ${clienteNombre} guardados.`);
    } catch (e) {
      const c = erroresDeCampo(e, ['correos'])?.[0];
      setErrorCampo(c
        ? (c.indice !== null && lista[c.indice] ? `«${lista[c.indice]}» ${conPunto(c.mensaje)}` : conPunto(c.mensaje))
        : esDatosInvalidos(e)
          ? `Revisa los correos: cada uno con formato nombre@dominio.co y máximo ${MAX}. No se guardó ningún cambio.`
          : copyErrorEnvios(e, 'No se pudieron guardar los correos.'));
    } finally {
      setGuardando(false);
    }
  };

  const idTitulo = `${uid}-titulo`;
  const idAyuda = `${uid}-ayuda`;
  const idError = `${uid}-error`;
  const idCampo = `${uid}-correos`;

  return (
    <section aria-labelledby={idTitulo} className="space-y-3">
      <h3 id={idTitulo} className="m-0 text-sm font-semibold text-[color:var(--color-text-primary)]">Correos para envío de soportes</h3>
      <p id={idAyuda} className={`m-0 text-sm ${secundario}`}>
        Se usan cuando la <Link to={`/flito/envios/config/${clienteId}`} className="flit-focus rounded font-semibold text-[color:var(--color-action)] hover:underline">configuración de envíos</Link> de {clienteNombre} los
        elige en Para o en CC. Máximo {MAX}.
      </p>
      {errorCarga ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className={`m-0 min-w-0 flex-1 text-sm font-semibold ${rojo}`}>{errorCarga}</p>
          <button type="button" className={flitBtnSecondary} onClick={() => setNonce((x) => x + 1)}>Reintentar</button>
        </div>
      ) : correos === null ? (
        <p role="status" className={`m-0 text-sm ${secundario}`}>Cargando los correos…</p>
      ) : editando ? (
        <form onSubmit={guardar} className="space-y-2" noValidate>
          <label htmlFor={idCampo} className="block text-xs font-semibold text-[color:var(--color-text-secondary)]">Correos de la compañía</label>
          <textarea id={idCampo} className={flitInp} rows={4} value={texto} onChange={(e) => setTexto(e.target.value)}
            aria-invalid={!!errorCampo || undefined} aria-describedby={[idAyuda, errorCampo ? idError : null].filter(Boolean).join(' ')} />
          <p className={`m-0 text-xs ${secundario}`}>Uno por línea o separados por coma.</p>
          {errorCampo && <p id={idError} role="alert" className={`m-0 text-xs font-semibold ${rojo}`}>{errorCampo}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" onClick={() => setEditando(false)} disabled={guardando}>Cancelar</GradientButton>
            <GradientButton type="submit" className="w-full sm:w-auto" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar correos'}</GradientButton>
          </div>
        </form>
      ) : (
        <>
          {correos.length === 0 ? (
            <FlitEmpty>{clienteNombre} todavía no tiene correos para el envío de soportes.</FlitEmpty>
          ) : (
            <ul className="m-0 list-disc space-y-1 pl-5 text-sm text-[color:var(--color-text-primary)]" aria-label="Correos para envío de soportes">
              {correos.map((c) => <li key={c} className="break-all">{c}</li>)}
            </ul>
          )}
          {editable && (
            <div className="flex justify-end">
              <GradientButton variant="secondary" className="w-full sm:w-auto" onClick={abrir}>
                {correos.length === 0 ? 'Agregar correos' : 'Editar correos'}
              </GradientButton>
            </div>
          )}
        </>
      )}
    </section>
  );
}
