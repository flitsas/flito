// SOLO MAQUETA (Épica #15202): «Pedir soporte», para cualquier persona con sesión. Ocupa el sitio del botón de Dr. Flit.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import FlitUploadBox from '@/components/flit/FlitUploadBox';
import { FlitEmpty, flitInp } from '@/components/flit/flitPageKit';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import { Icono } from '@/components/flit/kit/Icono';
import { Campo, Pie, area } from './piezas';
import { useModal } from './estado';

export function ModalPedir({ onCerrar }: { onCerrar: () => void }) {
  const [q] = useSearchParams(); const [titulo, setTitulo] = useState(''); const [detalle, setDetalle] = useState(''); const [correo, setCorreo] = useState('marta.demo@ejemplo.com');
  const [env, setEnv] = useState(false); const [ok, setOk] = useState(q.has('enviado'));
  if (ok) return (
    <FlitModal title="Recibimos tu ticket" icono="check" onClose={onCerrar}>
      <p className="m-0 text-3xl font-bold tabular-nums">100078</p>
      <p className="m-0 mt-2 text-sm">Es el número de tu ticket. Te escribimos a {correo} cuando esté resuelto o si necesitamos un dato.</p>
      <Pie><GradientButton onClick={onCerrar}>Listo</GradientButton></Pie>
    </FlitModal>);
  return (
    <FlitModal title="Pedir soporte" icono="log-mensajes" onClose={onCerrar}>
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); setEnv(true); if (titulo.trim() && detalle.trim() && /^\S+@\S+\.\S+$/.test(correo)) setOk(true); }}>
        <Campo rotulo="¿Qué pasa?" ayuda="En una frase." error={env && !titulo.trim() ? 'Escribe qué pasa.' : undefined}>{(a) => <input {...a} required maxLength={120} className={flitInp} value={titulo} onChange={(e) => setTitulo(e.target.value)} />}</Campo>
        <Campo rotulo="Cuéntanos más" ayuda="Qué estabas haciendo, qué esperabas y qué viste." error={env && !detalle.trim() ? 'Cuéntanos qué pasó.' : undefined}>{(a) => <textarea {...a} required className={area} value={detalle} onChange={(e) => setDetalle(e.target.value)} />}</Campo>
        <Campo rotulo="¿A qué correo te respondemos?" error={env && !/^\S+@\S+\.\S+$/.test(correo) ? 'Escribe un correo válido.' : undefined}>{(a) => <input {...a} required type="email" className={flitInp} value={correo} onChange={(e) => setCorreo(e.target.value)} />}</Campo>
        <FlitUploadBox label="Adjuntar una captura (opcional)" hint="PDF, JPG o PNG · hasta 5 archivos de 10 MB" state="idle" multiple onFile={() => undefined} />
        <Pie><GradientButton type="button" variant="secondary" onClick={onCerrar}>Volver</GradientButton><GradientButton type="submit">Enviar</GradientButton></Pie>
      </form>
    </FlitModal>
  );
}
export default function PaginaPedir() {
  const [modal, abrir, cerrar] = useModal();
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
      <PageHeaderCard title="Trámites" icono="documento" miga={[]} subtitle="Cualquier página de FLITO, vista por alguien que no atiende soporte." />
      <FlitEmpty><p className="m-0">El botón «Pedir soporte» está abajo a la derecha, donde hoy está Dr. Flit.</p></FlitEmpty>
      <button type="button" className="btn secondary fixed bottom-6 right-6 z-30 shadow-lg" onClick={() => abrir('pedir')}><Icono nombre="log-mensajes" size={18} />Pedir soporte</button>
      {modal === 'pedir' && <ModalPedir onCerrar={cerrar} />}
    </div>
  );
}
