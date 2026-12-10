// Épica #14706 — paso 1 de 2 de vincular la app autenticadora (spec UX §2 V1/P1, componente
// `VincularAutenticador`): QR que entrega el servidor (data URI; sin librería de QR en la web),
// clave de configuración copiable y el primer código para confirmar.
//
// Un mismo componente con dos envolturas: el ingreso (F3, voz «tú», dentro de la tarjeta) y Perfil
// (F5/F6, voz «usted», dentro de un `FlitModal`). Lo carga `Login.tsx` con `lazy()`: solo lo
// necesita quien tiene «Por vincular» y así no pesa en el chunk de /login (`check:bundle`).
//
// La clave y el QR viven solo en el estado de este componente: nunca en almacenamiento, URL ni consola.

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { VinculacionMfa as DatosVinculacion } from '@operaciones/shared-types';
import GradientButton from '../flit/GradientButton';
import { flitInp } from '../flit/flitPageKit';
import CampoCodigoMfa, { codigoCompleto, type ResultadoPaso } from './CampoCodigoMfa';

export type VozMfa = 'tu' | 'usted';

const COPY: Record<VozMfa, {
  titulo: string; abrir: string; escanear: string; sinEscanear: string; escribir: string; qrAlt: string;
  noCoincide: string; errorQr: string; falloCopia: string;
}> = {
  tu: {
    titulo: 'Vincula tu app de autenticación',
    abrir: 'Abre Google Authenticator o Microsoft Authenticator.',
    escanear: 'Agrega una cuenta y escanea este código QR.',
    sinEscanear: '¿No puedes escanearlo? Escribe esta clave de configuración en la app:',
    escribir: 'Escribe el código de 6 dígitos que muestra la app.',
    qrAlt: 'Código QR para vincular FLITO en tu app de autenticación. Si no puedes escanearlo, usa la clave de configuración que aparece debajo.',
    noCoincide: 'El código no coincide. Revisa que escaneaste el código de esta pantalla y escribe el código que muestra la app ahora.',
    errorQr: 'No pudimos generar el código QR.',
    falloCopia: 'No se pudo copiar. Selecciona la clave y cópiala a mano.',
  },
  usted: {
    titulo: 'Vincule su app de autenticación',
    abrir: 'Abra Google Authenticator o Microsoft Authenticator.',
    escanear: 'Agregue una cuenta y escanee este código QR.',
    sinEscanear: '¿No puede escanearlo? Escriba esta clave de configuración en la app:',
    escribir: 'Escriba el código de 6 dígitos que muestra la app.',
    qrAlt: 'Código QR para vincular FLITO en su app de autenticación. Si no puede escanearlo, use la clave de configuración que aparece debajo.',
    noCoincide: 'El código no coincide. Revise que escaneó el código de esta pantalla y escriba el código que muestra la app ahora.',
    errorQr: 'No pudimos generar el código QR.',
    falloCopia: 'No se pudo copiar. Seleccione la clave y cópiela a mano.',
  },
};

/** La clave Base32 agrupada de 4 en 4, como la muestran las apps autenticadoras. */
export function agruparClave(clave: string): string {
  return clave.replace(/\s+/g, '').replace(/(.{4})/g, '$1 ').trim();
}

/** Solo se pinta un QR que sea imagen embebida: el `src` nunca apunta a otro origen. */
const esQrEmbebido = (src: string): boolean => /^data:image\/(png|svg\+xml|gif|jpeg);/.test(src);

type Carga = { estado: 'cargando' } | { estado: 'error' } | { estado: 'listo'; datos: DatosVinculacion };

export default function VinculacionMfa({ voz, variante, cargar, confirmar, salida }: {
  voz: VozMfa;
  variante: 'ingreso' | 'kit';
  /** Pide (o entrega ya pedidos) el QR y la clave. Si falla, se ofrece «Reintentar». */
  cargar: () => Promise<DatosVinculacion>;
  /** Envía el primer código. `null` = confirmado: quien llama pasa a los códigos de respaldo. */
  confirmar: (codigo: string) => Promise<ResultadoPaso>;
  /** Acción de salida: «Cerrar sesión» (ingreso) o «Cancelar» (Perfil). */
  salida: ReactNode;
}) {
  const c = COPY[voz];
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [copiada, setCopiada] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const campoRef = useRef<HTMLInputElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const pasosId = useId();
  const intento = useRef(0);
  // Por ref: un `cargar` nuevo en cada render del padre no debe volver a pedir el QR.
  const cargarRef = useRef(cargar);
  cargarRef.current = cargar;

  const pedir = useCallback(() => {
    const yo = ++intento.current;
    setCarga({ estado: 'cargando' });
    cargarRef.current()
      .then((datos) => { if (yo === intento.current) setCarga({ estado: 'listo', datos }); })
      .catch(() => { if (yo === intento.current) setCarga({ estado: 'error' }); });
  }, []);

  useEffect(() => {
    pedir();
    return () => { intento.current += 1; };
  }, [pedir]);

  // Foco: al campo cuando el QR terminó de cargar; al título si falló (spec §4).
  useEffect(() => {
    if (carga.estado === 'listo') campoRef.current?.focus();
    else if (carga.estado === 'error') tituloRef.current?.focus();
  }, [carga.estado]);

  useEffect(() => {
    if (!copiada) return undefined;
    const t = window.setTimeout(() => setCopiada(false), 2000);
    return () => window.clearTimeout(t);
  }, [copiada]);

  const copiarClave = async (clave: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(clave);
      setCopiada(true);
      setAnuncio('Clave copiada');
    } catch {
      setAnuncio(c.falloCopia);
    }
  };

  const onSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (enviando || !codigoCompleto('app', codigo)) return;
    setEnviando(true);
    setError(null);
    const r = await confirmar(codigo);
    if (r === null) return;
    setEnviando(false);
    setError(r.tipo === 'invalido' ? c.noCoincide : r.mensaje);
    if (r.tipo === 'invalido' || !r.conservar) setCodigo('');
    requestAnimationFrame(() => campoRef.current?.focus());
  };

  const ingreso = variante === 'ingreso';
  const anchoBoton = ingreso ? 'ingreso__boton w-full justify-center' : 'w-full justify-center sm:w-auto';

  return (
    <div className="grid gap-4 text-left">
      <div>
        <p className="m-0 mb-1 text-xs font-semibold text-[color:var(--color-text-tertiary)]">Paso 1 de 2</p>
        <h2 ref={tituloRef} tabIndex={-1} className={ingreso ? 'outline-none' : 'm-0 text-xl font-medium text-[color:var(--color-text-primary)] outline-none'}>
          {c.titulo}
        </h2>
      </div>

      {carga.estado === 'cargando' && (
        <div className="grid justify-items-center gap-3">
          <div className="kit-esqueleto h-[176px] w-[176px] rounded-[9px]" aria-hidden="true" />
          <p role="status" className="m-0 text-sm text-[color:var(--color-text-secondary)]">Generando el código…</p>
        </div>
      )}

      {carga.estado === 'error' && (
        <div className="grid gap-3">
          <p role="alert" className="m-0 text-sm font-medium text-[color:var(--kit-naranja-texto)]">{c.errorQr}</p>
          <div>
            <GradientButton type="button" variant="secondary" onClick={pedir} className={anchoBoton}>Reintentar</GradientButton>
          </div>
        </div>
      )}

      {carga.estado === 'listo' && (
        <>
          <ol id={pasosId} className="m-0 grid list-decimal gap-1 pl-5 text-sm text-[color:var(--color-text-primary)]">
            <li>{c.abrir}</li>
            <li>{c.escanear}</li>
          </ol>
          <div className="flex justify-center">
            {esQrEmbebido(carga.datos.qrDataUrl) ? (
              // Lienzo blanco en los dos temas: el QR se lee como sobre papel.
              <img src={carga.datos.qrDataUrl} alt={c.qrAlt} width={176} height={176}
                className="h-[176px] w-[176px] rounded-[9px] border border-[color:var(--color-border)] bg-white p-2.5" />
            ) : (
              <p role="alert" className="m-0 text-sm font-medium text-[color:var(--kit-naranja-texto)]">{c.errorQr}</p>
            )}
          </div>
          <div className="grid gap-2">
            <p className="m-0 text-sm text-[color:var(--color-text-primary)]">{c.sinEscanear}</p>
            <div className="flex flex-wrap items-center gap-2">
              <code aria-label="Clave de configuración"
                className="min-w-0 flex-[1_1_14rem] break-words rounded-[9px] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] px-3 py-2.5 font-mono text-base tracking-[0.08em] text-[color:var(--color-text-primary)]">
                {agruparClave(carga.datos.clave)}
              </code>
              <GradientButton type="button" variant="secondary" size="sm" onClick={() => void copiarClave(carga.datos.clave)}
                className="w-full justify-center sm:w-auto">
                {copiada ? 'Copiada' : 'Copiar clave'}
              </GradientButton>
            </div>
            <p aria-live="polite" className="m-0 min-h-[1rem] text-xs text-[color:var(--color-text-tertiary)]">{anuncio}</p>
          </div>
          <form onSubmit={onSubmit} noValidate className="grid gap-4">
            <p className="m-0 text-sm text-[color:var(--color-text-primary)]">3. {c.escribir}</p>
            <CampoCodigoMfa
              id={`vincular-codigo-${voz}`}
              modo="app"
              valor={codigo}
              onCambio={(v) => { setCodigo(v); if (error) setError(null); }}
              error={error}
              readOnly={enviando}
              inputRef={campoRef}
              describedBy={pasosId}
              variante={variante}
              claseControl={flitInp}
            />
            <div className={ingreso ? 'grid gap-2' : 'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end'}>
              {!ingreso && salida}
              <GradientButton type="submit" ocupado={enviando} disabled={!codigoCompleto('app', codigo)} className={anchoBoton}>
                {enviando ? 'Confirmando…' : 'Confirmar'}
              </GradientButton>
            </div>
          </form>
        </>
      )}

      {(ingreso || carga.estado !== 'listo') && <div className="flex flex-wrap items-start gap-1">{salida}</div>}
    </div>
  );
}
