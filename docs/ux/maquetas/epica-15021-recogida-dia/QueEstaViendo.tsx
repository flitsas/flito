// SOLO EN LA MAQUETA (no es producto, no se implementa): recuadro para quien revisa la maqueta de la Épica #15021.
// Explica el flujo en tres pasos con las decisiones de David del 2026-12-12 (todas tomadas: 17:40 y aprobación de la v2).
import { ROL } from './mocks';

const TINTA_2 = 'text-[color:var(--color-text-secondary)]';

function Paso({ n, titulo, children }: { n: number; titulo: string; children: string }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-dashed border-[color:var(--kit-azul)] text-sm font-bold">
        {n}
      </span>
      <span className="min-w-0">
        <span className="block font-semibold">{titulo}</span>
        <span className={`block text-sm ${TINTA_2}`}>{children}</span>
      </span>
    </li>
  );
}

export default function QueEstaViendo() {
  return (
    <aside aria-label="Explicación de la maqueta" className="rounded-2xl border-2 border-dashed border-[color:var(--kit-azul)] p-4 sm:p-5">
      <p className="m-0 text-xs font-bold uppercase tracking-wide">Solo en la maqueta · Qué está viendo</p>
      {ROL === 'lider' ? (
        <p className={`mb-0 mt-2 text-sm ${TINTA_2}`}>
          El líder de logística no confirma mensajeros: Operaciones los elige al mandar cada recogida (decisión de David).
          La vista anterior del líder quedó archivada aparte.
        </p>
      ) : (
        <ol className="mb-0 mt-3 grid list-none gap-3 p-0 md:grid-cols-3">
          <Paso n={1} titulo="Lo aprobado entra solo">
            Cada trámite aprobado de una compañía con logística activa aparece al momento en «Pendientes».
          </Paso>
          <Paso n={2} titulo="Operaciones manda a recoger">
            Marca lo que se recoge, pulsa «Mandar a recoger» y elige un mensajero para toda la recogida; una OT puede ir con otro como excepción. Cada OT de una compañía de otro proveedor pide un mensajero de ese proveedor, o se desmarcan sus registros. Lo enviado queda arriba, en su tarjeta.
          </Paso>
          <Paso n={3} titulo="Lo demás espera la siguiente">
            Lo que no se envía, o se aprueba después, sigue en «Pendientes» con sus días contados (desde el día 3 hábil, con alerta). Puede enviar varias recogidas en el día.
          </Paso>
        </ol>
      )}
    </aside>
  );
}
