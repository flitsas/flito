// FLITO — Trámites: diálogo del REGISTRO MANUAL de contingencia de SOAT o impuesto (Bug #15126).
//
// Desde el Bug #15126 SOAT e impuestos se solicitan SOLO con el trámite en «Asignado». Para los vigentes en Asignado,
// Entregado o Aprobado que se quedaron sin comprobante, esta es la vía de excepción: se adjunta el comprobante y el
// registro queda `pagado`, sin pasar por la solicitud al gestor. Contrato: `ResultadoRegistroManual` /
// `CodigoErrorRegistroManual` de shared-types; la UI decide SIEMPRE por `codigo`, nunca muestra el error crudo.
//
// SOAT: un PDF protegido se resuelve como en la carga del gestor (`DetalleSoat`): se manda sin clave; si el API
// contesta `PDF_CIFRADO`/`PDF_CONTRASENA_INCORRECTA` se ofrece el nombre del archivo o una contraseña. La clave solo
// vive en este estado y en el cuerpo multipart.

import { useId, useState } from 'react';
import { CodigoErrorRegistroManual, type ConceptoRegistroManual } from '@operaciones/shared-types';
import { ApiError, codigoDeError, registroManualApi } from '../../../lib/api';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import { flitInp } from '../../flit/flitPageKit';
import { toastOk } from '../../flit/ToastFlito';
import CampoContrasenaPdf from '../soat/CampoContrasenaPdf';
import { AYUDA_NOMBRE_NO_ABRE } from '../soat/ReintentoProtegidosSoat';

const ROTULO: Record<ConceptoRegistroManual, { titulo: string; que: string; comprobante: string }> = {
  soat: { titulo: 'Registrar SOAT manualmente', que: 'SOAT', comprobante: 'Factura de la aseguradora' },
  impuesto: { titulo: 'Registrar impuesto manualmente', que: 'impuesto', comprobante: 'Recibo de pago del impuesto' },
};

const PROTEGIDO = { cifrado: 'PDF_CIFRADO', incorrecta: 'PDF_CONTRASENA_INCORRECTA' } as const;

/** Copy por `codigo` del API (nunca el texto crudo). Los marcados `refresca` dejaron la tabla desactualizada. */
function copyError(codigo: string | null, que: string): { texto: string; refresca: boolean } {
  switch (codigo) {
    case CodigoErrorRegistroManual.ARCHIVO_INVALIDO:
      return { texto: 'El archivo no es válido. Adjunta un PDF, JPEG o PNG que se pueda abrir.', refresca: false };
    case CodigoErrorRegistroManual.NO_ENCONTRADO:
      return { texto: 'Este trámite ya no está disponible o quedó fuera de tu alcance. Cierra esta ventana y actualiza la tabla.', refresca: true };
    case CodigoErrorRegistroManual.ESTADO_NO_PERMITIDO:
      return { texto: 'Este trámite ya no admite el registro manual: se anuló o cambió de estado en FLIT. La tabla ya se actualizó.', refresca: true };
    case CodigoErrorRegistroManual.NO_EMPAREJADO:
      return { texto: 'El trámite no tiene empresa o su secretaría no está emparejada. Complétalo antes de registrar el comprobante.', refresca: true };
    case CodigoErrorRegistroManual.AUTOGESTIONADO:
      return { texto: `La compañía o el organismo gestiona este ${que} por su cuenta: no se registra desde FLITO.`, refresca: true };
    case CodigoErrorRegistroManual.YA_REGISTRADO:
      return { texto: `Este trámite ya tiene su ${que} en gestión o pagado, así que no se puede registrar de nuevo. La tabla ya se actualizó.`, refresca: true };
    case CodigoErrorRegistroManual.DUPLICADO:
      return { texto: 'Este comprobante ya se cargó antes. Adjunta el del trámite que corresponde.', refresca: false };
    case CodigoErrorRegistroManual.IMPUESTO_VEHICULO_ANIO:
      return { texto: 'Otro trámite de este vehículo ya tiene el impuesto de este año. Cada vehículo paga un solo impuesto por año.', refresca: true };
    case CodigoErrorRegistroManual.COMPROBANTE_OTRO_VEHICULO:
      return { texto: 'El comprobante parece ser de otro vehículo. Revisa que sea el de este trámite y vuelve a adjuntarlo.', refresca: false };
    case CodigoErrorRegistroManual.COMPROBANTE_SIN_VALOR:
      return { texto: 'No pudimos leer el valor del comprobante, así que no se guardó nada. Adjunta una copia más nítida o el PDF original.', refresca: false };
    case CodigoErrorRegistroManual.OCR_NO_DISPONIBLE:
      return { texto: 'No pudimos leer el comprobante en este momento y no se guardó nada. Intenta de nuevo en unos minutos.', refresca: false };
    default:
      return { texto: `No se pudo registrar el ${que}. Intenta de nuevo.`, refresca: false };
  }
}

interface Protegido { incorrecta: boolean; nombreNoAbre: boolean }

export default function DialogoRegistroManual({ concepto, tramiteId, idFlit, onCerrar, onRegistrado, onDesactualizado }: {
  concepto: ConceptoRegistroManual;
  tramiteId: string;
  idFlit: string;
  onCerrar: () => void;
  /** Registro hecho: la página cierra el diálogo y refresca la tabla y el detalle. */
  onRegistrado: () => void;
  /** El API dijo que el trámite cambió (estado, registro ya hecho…): la página refresca la tabla. */
  onDesactualizado: () => void;
}) {
  const r = ROTULO[concepto];
  const idArchivo = useId();
  const idAyuda = useId();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [protegido, setProtegido] = useState<Protegido | null>(null);
  const [usarNombre, setUsarNombre] = useState(true);
  const [contrasena, setContrasena] = useState('');

  const enviar = async (modo: { clave?: string; porNombre?: boolean } = {}) => {
    if (!archivo) return;
    setEnviando(true); setError(null);
    try {
      await registroManualApi.registrar(concepto, tramiteId, archivo, { contrasena: modo.clave, usarNombreComoClave: modo.porNombre });
      setContrasena('');
      toastOk(`${concepto === 'soat' ? 'SOAT' : 'Impuesto'} de ${idFlit} registrado: quedó pagado.`);
      onRegistrado();
    } catch (e) {
      const codigo = codigoDeError(e);
      if (concepto === 'soat' && (codigo === PROTEGIDO.cifrado || codigo === PROTEGIDO.incorrecta)) {
        const reintento = !!modo.clave || !!modo.porNombre;
        setProtegido({ incorrecta: codigo === PROTEGIDO.incorrecta, nombreNoAbre: !!modo.porNombre });
        setUsarNombre(!reintento); setContrasena('');
      } else {
        const c = copyError(codigo, r.que);
        // Sin respuesta del API (corte de red, 5xx sin código): frase propia de la conexión.
        const sinRed = e instanceof ApiError && e.status === 0;
        setError(sinRed ? 'No hay conexión con el servidor. Revisa tu red e intenta de nuevo.' : c.texto);
        if (c.refresca) onDesactualizado();
      }
    } finally { setEnviando(false); }
  };

  const protegidoListo = !protegido || usarNombre || contrasena.length > 0;
  const alEnviar = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (protegido) void enviar(usarNombre ? { porNombre: true } : { clave: contrasena });
    else void enviar();
  };
  const elegir = (f: File | null) => { setArchivo(f); setProtegido(null); setContrasena(''); setError(null); };

  return (
    <FlitModal title={`${r.titulo} · ${idFlit}`} onClose={onCerrar} cierreBloqueado={enviando}>
      <form className="space-y-3" onSubmit={alEnviar} noValidate>
        <p id={idAyuda} className="m-0 text-sm text-[color:var(--color-text-secondary)]">
          Es una carga de contingencia para un trámite que quedó sin {r.que}. Queda pagado y no se solicita al gestor;
          descuenta de la bolsa de la compañía como un pago normal.
        </p>
        <div>
          <label htmlFor={idArchivo} className="mb-1 block text-[11px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
            {r.comprobante} (PDF, JPEG o PNG)
          </label>
          <input id={idArchivo} type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
            className={`${flitInp} flit-focus`} disabled={enviando} aria-describedby={idAyuda}
            aria-invalid={error && !protegido ? true : undefined}
            onChange={(e) => elegir(e.target.files?.[0] ?? null)} />
        </div>

        {protegido && (
          <div className="space-y-3 rounded-[9px] border p-3" style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)' }}>
            <p className="m-0 text-sm" role="status" style={{ color: 'var(--color-text-primary)' }}>Este PDF está protegido con contraseña.</p>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[9px] px-1 text-sm transition-colors hover:bg-[color:var(--kit-hover)] lg:min-h-10"
              style={{ color: 'var(--color-text-primary)' }}>
              <input type="checkbox" className="flit-focus size-4 shrink-0 cursor-pointer accent-[var(--kit-azul)]" checked={usarNombre}
                disabled={enviando} onChange={(e) => { setUsarNombre(e.target.checked); setContrasena(''); }} />
              Usar el nombre del archivo como contraseña
            </label>
            {!usarNombre && (
              <CampoContrasenaPdf label="Contraseña del PDF" rotulo="Contraseña" valor={contrasena}
                onCambio={setContrasena} disabled={enviando} autoFocus
                ayuda={protegido.nombreNoAbre ? AYUDA_NOMBRE_NO_ABRE : protegido.incorrecta ? 'La contraseña no abre este PDF.' : null} />
            )}
          </div>
        )}

        {error && <p role="alert" className="m-0 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{error}</p>}

        <div className="flex flex-wrap gap-2">
          <GradientButton type="submit" disabled={!archivo || enviando || !protegidoListo}>
            {enviando ? 'Registrando…' : `Registrar ${r.que}`}
          </GradientButton>
          <GradientButton type="button" variant="ghost" disabled={enviando} onClick={onCerrar}>Cancelar</GradientButton>
        </div>
      </form>
    </FlitModal>
  );
}
