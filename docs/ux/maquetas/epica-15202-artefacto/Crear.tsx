// SOLO MAQUETA (Épica #15202): crear ticket desde FLITO. Cinco obligatorios; lo demás, plegado.
import { useState } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import FlitUploadBox from '@/components/flit/FlitUploadBox';
import { flitInp } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import { useSearchParams } from 'react-router-dom';
import { AREAS, MODULOS, PERSONAS, SISTEMAS, TIPOS } from './datos';
import { Campo, Pie, Selector, area, tenue } from './piezas';

export default function ModalCrear({ onCerrar }: { onCerrar: () => void }) {
  const [q] = useSearchParams();
  const [v, setV] = useState({ sistema: '', titulo: '', detalle: '', nombre: '', correo: '' });
  const [enviado, setEnviado] = useState(q.has('errores'));
  const [mas, setMas] = useState(q.has('mas'));
  const pon = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const falta = (k: keyof typeof v, m: string) => (enviado && !v[k].trim() ? m : undefined);
  const correoMal = enviado && v.correo && !/^\S+@\S+\.\S+$/.test(v.correo) ? 'Revisa el correo: debe tener la forma nombre@dominio.com.' : undefined;
  const crear = () => {
    setEnviado(true);
    if (Object.values(v).some((x) => !x.trim()) || !/^\S+@\S+\.\S+$/.test(v.correo)) return;
    toastOk(`Creaste el ticket 100078. Ya le avisamos a ${v.nombre.split(' ')[0]} por correo.`); onCerrar();
  };
  return (
    <FlitModal title="Crear ticket" icono="log-mensajes" wide onClose={onCerrar}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); crear(); }} className="flex flex-col gap-4">
        <Campo rotulo="Sistema" error={falta('sistema', 'Elige el sistema donde pasó.')}>{(a) => <select {...a} required className={flitInp} value={v.sistema} onChange={pon('sistema')}><option value="">Elegir…</option>{SISTEMAS.map((s) => <option key={s}>{s}</option>)}</select>}</Campo>
        <Campo rotulo="Título" error={falta('titulo', 'Escribe un título.')} ayuda="Qué pasa, en una frase.">{(a) => <input {...a} required className={flitInp} maxLength={120} value={v.titulo} onChange={pon('titulo')} />}</Campo>
        <Campo rotulo="Detalle" error={falta('detalle', 'Cuenta qué pasó.')} ayuda="Qué estaba haciendo la persona, qué esperaba y qué vio.">{(a) => <textarea {...a} required className={area} value={v.detalle} onChange={pon('detalle')} />}</Campo>
        <fieldset className="m-0 border-0 p-0">
          <legend className="float-left mb-1.5 w-auto text-sm font-semibold">¿Quién lo reporta?</legend>
          <button type="button" className="btn ghost sm float-right !h-7 !min-h-0 !px-0" onClick={() => setV((p) => ({ ...p, nombre: 'Marta Demo', correo: 'marta.demo@ejemplo.com' }))}>Lo reporto yo</button>
          <div className="clear-both grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Nombre" error={falta('nombre', 'Escribe el nombre.')}>{(a) => <input {...a} required className={flitInp} value={v.nombre} onChange={pon('nombre')} />}</Campo>
            <Campo rotulo="Correo" error={falta('correo', 'Escribe el correo.') ?? correoMal}>{(a) => <input {...a} required type="email" className={flitInp} value={v.correo} onChange={pon('correo')} />}</Campo>
          </div>
          <p className={`m-0 mt-1.5 text-[0.8125rem] ${tenue}`}>Le llega un correo con el número del ticket y otro cuando se resuelva.</p>
        </fieldset>
        <FlitAcordeon titulo="Agregar más datos" resumen="Módulo, tipo, prioridad, responsable, trámite y adjuntos. Todo es opcional." abierto={mas} onToggle={() => setMas((x) => !x)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Selector rotulo="Módulo" opcional opciones={['Elegir…', ...(MODULOS[v.sistema] ?? [])]} ayuda={v.sistema ? undefined : 'Primero elige el sistema.'} />
            <Campo rotulo="Submódulo" opcional>{(a) => <select {...a} className={flitInp} disabled><option>Elegir…</option></select>}</Campo>
            <Selector rotulo="Tipo" opcional opciones={['Elegir…', ...TIPOS]} />
            <Selector rotulo="Prioridad" opciones={['Media', 'Alta', 'Baja']} />
            <Selector rotulo="Área" opcional opciones={['Según el módulo', ...AREAS]} />
            <Selector rotulo="Responsable" opcional opciones={['Sin asignar', ...PERSONAS.filter((p) => p.activa).map((p) => p.nombre)]} />
            <div className="sm:col-span-2"><Campo rotulo="Trámite relacionado" opcional ayuda="ID FLIT o placa.">{(a) => <input {...a} className={flitInp} />}</Campo></div>
            <div className="sm:col-span-2"><FlitUploadBox label="Adjuntar archivos" hint="PDF, JPG o PNG · hasta 5 archivos de 10 MB" state="idle" multiple onFile={() => undefined} /></div>
          </div>
        </FlitAcordeon>
        <Pie><GradientButton type="button" variant="secondary" onClick={onCerrar}>Volver</GradientButton><GradientButton type="submit">Crear ticket</GradientButton></Pie>
      </form>
    </FlitModal>
  );
}
