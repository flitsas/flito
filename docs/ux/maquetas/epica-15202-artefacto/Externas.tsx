// SOLO MAQUETA (Épica #15202): las dos páginas externas. Sin menú, sin sesión y sin más datos que los necesarios.
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import LayoutPublico from '@/components/flit/LayoutPublico';
import GradientButton from '@/components/flit/GradientButton';
import FlitUploadBox from '@/components/flit/FlitUploadBox';
import { Cargador, ErrorVista } from '@/components/flit/Cargador';
import { flitBtnSecondarySm } from '@/components/flit/flitPageKit';
import { Icono, type NombreIcono } from '@/components/flit/kit/Icono';
import { ticket } from './datos';
import { Campo, ChipAns, ChipEstado, area, tenue } from './piezas';

function Mensaje({ icono, titulo, children, accion }: { icono: NombreIcono; titulo: string; children: ReactNode; accion?: ReactNode }) {
  return <div className="card flex flex-col items-center gap-3 !py-10 text-center"><Icono nombre={icono} disco size={64} /><h1 className="m-0 text-xl font-semibold">{titulo}</h1><div className="max-w-[46ch] text-sm">{children}</div>{accion}</div>;
}
const useCaso = () => useSearchParams()[0].get('estado') ?? 'lleno';

export function Asignado() {
  const caso = useCaso(); const t = ticket(100042)!; const [texto, setTexto] = useState(''); const [ok, setOk] = useState(false); const [pedido, setPedido] = useState(false);
  return (
    <LayoutPublico producto="Soporte" ancho={760}>
      {caso === 'cargando' ? <Cargador texto="Abriendo su ticket…" /> : caso === 'error' ? <div className="card"><ErrorVista texto="No pudimos abrir el ticket. Revise su conexión e intente de nuevo." onReintentar={() => undefined} /></div>
        : caso === 'vencido' ? <Mensaje icono="vencido" titulo={pedido ? 'Revise su correo' : 'Este enlace venció'} accion={pedido ? undefined : <GradientButton onClick={() => setPedido(true)}>Enviarme un enlace nuevo</GradientButton>}><p className="m-0">{pedido ? 'Si el ticket sigue asignado a usted, en unos minutos le llega un enlace nuevo.' : 'Por seguridad, cada enlace dura 30 días. Le enviamos uno nuevo al mismo correo donde recibió este.'}</p></Mensaje>
          : caso === 'no-sirve' ? <Mensaje icono="candado" titulo="Este enlace no sirve"><p className="m-0">Puede que el ticket ya esté resuelto o que ahora lo tenga otra persona. Si le llegó un correo más reciente, abra el enlace de ese correo.</p></Mensaje>
          : <div className="flex flex-col gap-4">
            <section className="card"><p className={`m-0 text-[0.8125rem] font-semibold ${tenue}`}>Ticket {t.n}</p><h1 className="m-0 mt-0.5 text-xl font-semibold">{t.titulo}</h1>
              <div className="mt-2.5 flex flex-wrap gap-2"><ChipEstado e="gestion" /><ChipAns t={t} /></div>
              <p className="m-0 mt-4 text-sm leading-relaxed">{t.detalle}</p>
              <dl className="dl-lateral mt-4"><dt>Dónde pasó</dt><dd>{t.sistema} · {t.modulo}</dd><dt>Prioridad</dt><dd>{t.prioridad}</dd><dt>Le escribió</dt><dd>Marta Demo: «¿Puede revisar por qué el PDF sale sin la segunda firma?»</dd></dl>
              <ul className="m-0 mt-4 flex list-none flex-wrap gap-2 p-0" aria-label="Adjuntos">{t.adjuntos!.map((a) => <li key={a}><button type="button" className={flitBtnSecondarySm}><Icono nombre="documento" size={14} />{a}</button></li>)}</ul></section>
            <section className="card !mt-0">{ok ? <div role="status" className="flex items-start gap-3"><Icono nombre="check" disco size={40} /><div><h2 className="m-0 text-base font-semibold">Recibimos su respuesta</h2><p className="m-0 mt-1 text-sm">El equipo de Soporte ya la puede ver. Con este mismo enlace puede escribir de nuevo.</p><button type="button" className="btn ghost sm !px-0" onClick={() => { setOk(false); setTexto(''); }}>Escribir otra respuesta</button></div></div>
              : <form onSubmit={(e) => { e.preventDefault(); if (texto.trim()) setOk(true); }} className="flex flex-col gap-4"><Campo rotulo="Su respuesta" ayuda="La lee el equipo de Soporte. Al cliente no le llega.">{(a) => <textarea {...a} className={area} value={texto} onChange={(e) => setTexto(e.target.value)} />}</Campo>
                <FlitUploadBox label="Adjuntar un archivo (opcional)" hint="PDF, JPG o PNG · máximo 10 MB" state="idle" onFile={() => undefined} /><div className="flex justify-end"><GradientButton type="submit" disabled={!texto.trim()} className="w-full sm:w-auto">Enviar respuesta</GradientButton></div></form>}</section>
          </div>}
    </LayoutPublico>
  );
}

export function Cliente() {
  const caso = useCaso(); const t = ticket(100042)!; const [texto, setTexto] = useState(''); const [ok, setOk] = useState(false); const [pedido, setPedido] = useState(false);
  const c = ok ? 'enviado' : caso;
  return (
    <LayoutPublico producto="Soporte" ancho={600}>
      {c === 'cargando' ? <Cargador texto="Abriendo la pregunta…" /> : c === 'error' ? <div className="card"><ErrorVista texto="No pudimos abrir la pregunta. Revise su conexión e intente de nuevo." onReintentar={() => undefined} /></div>
        : c === 'enviado' ? <Mensaje icono="check" titulo="Gracias, ya recibimos su respuesta"><p className="m-0">Seguimos con su ticket {t.n}. Le escribimos cuando esté resuelto. Ya puede cerrar esta página.</p></Mensaje>
          : c === 'usado' ? <Mensaje icono="doble-check" titulo="Esta pregunta ya se respondió"><p className="m-0">El enlace servía una sola vez. Le escribimos cuando su ticket esté resuelto.</p></Mensaje>
            : c === 'vencido' ? <Mensaje icono="vencido" titulo={pedido ? 'Revise su correo' : 'Este enlace venció'} accion={pedido ? undefined : <GradientButton onClick={() => setPedido(true)}>Enviarme un enlace nuevo</GradientButton>}><p className="m-0">{pedido ? 'Si todavía necesitamos su respuesta, en unos minutos le llega un enlace nuevo.' : 'Duraba 7 días. Si todavía quiere respondernos, le enviamos uno nuevo al mismo correo.'}</p></Mensaje>
              : c === 'no-sirve' ? <Mensaje icono="candado" titulo="Este enlace no sirve"><p className="m-0">Puede que ya hayamos resuelto su ticket. Si le llegó un correo más reciente, abra el enlace de ese correo.</p></Mensaje>
              : <form className="card flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) setOk(true); }}><div><p className={`m-0 text-[0.8125rem] font-semibold ${tenue}`}>Ticket {t.n}</p><h1 className="m-0 mt-0.5 text-xl font-semibold">Necesitamos un dato</h1></div>
                <p className="m-0 rounded-[9px] bg-[var(--kit-hover)] px-3.5 py-3 text-base font-medium">¿Nos puede enviar el PDF que le devolvió el organismo?</p>
                <Campo rotulo="Su respuesta">{(a) => <textarea {...a} className={area} value={texto} onChange={(e) => setTexto(e.target.value)} />}</Campo>
                <FlitUploadBox label="Adjuntar un archivo (opcional)" hint="PDF, JPG o PNG · máximo 10 MB" state="idle" onFile={() => undefined} />
                <p className={`m-0 text-[0.8125rem] ${tenue}`}>Puede responder una sola vez. Revise antes de enviar.</p>
                <div className="flex justify-end"><GradientButton type="submit" disabled={!texto.trim()} className="w-full sm:w-auto">Enviar respuesta</GradientButton></div></form>}
    </LayoutPublico>
  );
}
