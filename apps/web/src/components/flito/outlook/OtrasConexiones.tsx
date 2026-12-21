// Épica #15147 — Admin · «Otras conexiones» (solo con `editar_ajena`, misma página: UX §2.7-E). Lista los buzones de
// los demás con su estado y deja editar SOLO sus remitentes: ni tokens, ni desconectar ajeno (fuera de v1).
import { useCallback, useEffect, useRef, useState } from 'react';
import { ADMIN_CONEXIONES_OUTLOOK_LIMITE_DEFECTO, type ConexionAdminOutlookDto } from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import Paginacion from '../../flit/Paginacion';
import StatusChip from '../../flit/StatusChip';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { FlitCard, FlitEmpty, FlitTable, FlitTh, FlitTr, flitBtnSecondarySm, flitBtnSecondaryStyle } from '../../flit/flitPageKit';
import { outlookApi } from '../../../lib/outlookApi';
import { ETIQUETA_ESTADO, TONO_ESTADO, indicesInvalidos } from '../../../lib/outlook';
import RemitentesEditor from './RemitentesEditor';

const LIMITE = ADMIN_CONEXIONES_OUTLOOK_LIMITE_DEFECTO;
const td = 'px-3 py-2 align-top text-sm';

export default function OtrasConexiones() {
  const [desde, setDesde] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const [filas, setFilas] = useState<ConexionAdminOutlookDto[]>([]);
  const [total, setTotal] = useState(0);
  const [edicion, setEdicion] = useState<ConexionAdminOutlookDto | null>(null);
  const botonEdicion = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let vivo = true;
    setCargando(true); setError(false);
    outlookApi.conexionesAdmin(LIMITE, desde)
      .then((r) => { if (vivo) { setFilas(r.conexiones); setTotal(r.total); } })
      .catch(() => { if (vivo) setError(true); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [desde, nonce]);

  const alGuardar = useCallback(() => { setEdicion(null); setNonce((n) => n + 1); }, []);
  const totalPaginas = Math.max(1, Math.ceil(total / LIMITE));
  const page = Math.floor(desde / LIMITE) + 1;

  return (
    <section aria-labelledby="titulo-otras" className="space-y-3">
      <h2 id="titulo-otras" className="m-0 text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>Otras conexiones</h2>
      {error ? (
        <InlineAlert tono="danger" titulo="No se pudieron cargar las otras conexiones."
          accion={<GradientButton variant="secondary" size="sm" onClick={() => setNonce((n) => n + 1)}>Reintentar</GradientButton>} />
      ) : cargando ? (
        <FlitCard><div role="status" aria-busy="true" aria-label="Cargando otras conexiones" data-kit="esqueleto" className="space-y-3">
          {[0, 1, 2].map((i) => <div key={i} className="kit-esqueleto h-10 w-full" />)}
        </div></FlitCard>
      ) : filas.length === 0 ? (
        <FlitEmpty><p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>Nadie más ha conectado un buzón.</p></FlitEmpty>
      ) : (
        <>
          <FlitTable label="Otras conexiones de Outlook">
            <thead><tr><FlitTh>Buzón</FlitTh><FlitTh>Dueño</FlitTh><FlitTh>Estado</FlitTh><FlitTh><span className="sr-only">Acción</span></FlitTh></tr></thead>
            <tbody>
              {filas.map((f) => (
                <FlitTr key={f.id}>
                  <td className={`${td} break-all`} style={{ color: 'var(--color-text-primary)' }}>{f.mailbox ?? '—'}</td>
                  <td className={td} style={{ color: 'var(--color-text-secondary)' }}>{f.usuarioNombre}</td>
                  <td className={td}><StatusChip tone={TONO_ESTADO[f.estado]}>{ETIQUETA_ESTADO[f.estado]}</StatusChip></td>
                  <td className={`${td} text-right`}>
                    <button type="button" className={flitBtnSecondarySm} style={flitBtnSecondaryStyle}
                      aria-label={`Editar remitentes de ${f.mailbox ?? f.usuarioNombre}`}
                      onClick={(e) => { botonEdicion.current = e.currentTarget; setEdicion(f); }}>
                      Editar remitentes
                    </button>
                  </td>
                </FlitTr>
              ))}
            </tbody>
          </FlitTable>
          {total > LIMITE && (
            <Paginacion total={total} page={page} totalPaginas={totalPaginas} sustantivo="conexiones"
              onPrev={() => setDesde((d) => Math.max(0, d - LIMITE))} onNext={() => setDesde((d) => d + LIMITE)} />
          )}
        </>
      )}
      {edicion && <ModalRemitentesAjenos conexion={edicion} restoreFocusRef={botonEdicion} onClose={() => setEdicion(null)} onGuardado={alGuardar} />}
    </section>
  );
}

function ModalRemitentesAjenos({ conexion, onClose, onGuardado, restoreFocusRef }: {
  conexion: ConexionAdminOutlookDto; onClose: () => void; onGuardado: () => void; restoreFocusRef: React.RefObject<HTMLElement | null>;
}) {
  const [patrones, setPatrones] = useState<string[]>(() => conexion.remitentes.map((r) => r.patron));
  const [invalidos, setInvalidos] = useState<number[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const guardar = async () => {
    setGuardando(true); setAviso(null);
    try {
      await outlookApi.guardarRemitentesAjenos(conexion.id, patrones);
      toastOk('Remitentes guardados.');
      onGuardado();
    } catch (e) {
      const malos = indicesInvalidos(e);
      if (malos) { setInvalidos(malos); setAviso('Hay remitentes que no son válidos. Revisa los marcados y quítalos.'); }
      else { toastError('No se pudo guardar. Inténtalo de nuevo.', () => void guardar()); }
    } finally { setGuardando(false); }
  };

  return (
    <FlitModal title="Editar remitentes" antetitulo={conexion.usuarioNombre} onClose={onClose} wide cierreBloqueado={guardando} restoreFocusRef={restoreFocusRef}>
      <div className="flex flex-col gap-4 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
        <p className="m-0">Remitentes permitidos del buzón <strong style={{ color: 'var(--color-text-primary)' }}>{conexion.mailbox ?? 'sin buzón'}</strong>. Sin remitentes, FLITO toma los PDF de cualquier remitente.</p>
        {aviso && <InlineAlert tono="danger">{aviso}</InlineAlert>}
        <RemitentesEditor patrones={patrones} invalidos={invalidos} deshabilitado={guardando}
          onChange={(p) => { setPatrones(p); setInvalidos([]); setAviso(null); }} />
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton variant="secondary" onClick={onClose} disabled={guardando}>Cancelar</GradientButton>
          <GradientButton ocupado={guardando} onClick={() => void guardar()}>Guardar</GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
