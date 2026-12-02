// Épica #14821 (ADR-0054) — bloque «Concesión» de la ficha del cliente (solo lectura).
// Diseño: `docs/ux/flito-clientes-concesion-14821-slim.md` («Revisión vigente»).
//
// Lo normal no se anuncia: mientras carga y para un cliente independiente NO se renderiza nada (la ausencia del bloque es
// el estado vacío). Solo hay bloque si el cliente es hijo (con su padre o con el padre aún sin crear), cabeza de una red, o
// si la carga falló. No hay botones de edición ni enlaces; el único botón es «Reintentar» (secundario) del error.
// No muestra el tipo de FLIT 2 ni rotula el rol de «cabeza».

import { useId } from 'react';
import type { CompaniaJerarquiaDto, FichaConcesionDto } from '@operaciones/shared-types';
import { claseBoton } from '../flit/GradientButton';
import { useFichaConcesion } from './concesionDatos';

const TEXTO_ERROR = 'No pudimos cargar la concesión de este cliente. Puede seguir editando.';
const TEXTO_SIN_HIJOS = 'Todavía no tiene hijos creados como cliente.';

const primario = { color: 'var(--color-text-primary)' } as const;
const secundario = { color: 'var(--color-text-secondary)' } as const;

const textoPadre = (p: CompaniaJerarquiaDto) => (p.nit ? `${p.nombre} · NIT ${p.nit}` : p.nombre);
const conteoHijos = (n: number) => `${n} ${n === 1 ? 'hijo vinculado' : 'hijos vinculados'} como cliente`;

function Hijo({ padre, etiqueta }: { padre: CompaniaJerarquiaDto; etiqueta: string }) {
  return (
    <div data-testid="concesion-lleno" data-rol="hijo" className="mt-2 space-y-2">
      <p className="break-words text-sm" style={primario}>
        Pertenece a la concesión de <strong>{padre.nombre}</strong>
      </p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        <div>
          <dt className="text-[11px] font-semibold" style={secundario}>Nombre en la concesión</dt>
          <dd className="break-words text-sm" style={primario} data-testid="concesion-etiqueta">{etiqueta}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold" style={secundario}>Padre</dt>
          <dd className="break-words text-sm" style={primario} data-testid="concesion-padre">{textoPadre(padre)}</dd>
        </div>
      </dl>
    </div>
  );
}

function PadrePendiente({ nombre, nit }: { nombre: string | null; nit: string | null }) {
  return (
    <p className="kit-alerta mt-2 break-words text-sm" data-tono="warn" role="status" data-testid="concesion-padre-pendiente">
      <span>
        Esta compañía es hija de <strong>{nombre ?? 'una compañía'}</strong>{nit ? ` (NIT ${nit})` : ''} que aún no es cliente en FLITO.
        {' '}Créela con «Nuevo cliente» para ver el vínculo aquí.
      </span>
    </p>
  );
}

function Cabeza({ hijos }: { hijos: CompaniaJerarquiaDto[] }) {
  if (hijos.length === 0) {
    return (
      <div data-testid="concesion-lleno" data-rol="cabeza" className="mt-2">
        <p className="text-sm" style={secundario} data-testid="concesion-hijos-ninguno">{TEXTO_SIN_HIJOS}</p>
      </div>
    );
  }
  return (
    <div data-testid="concesion-lleno" data-rol="cabeza" className="mt-2 space-y-2">
      <p className="text-sm" style={primario} data-testid="concesion-hijos-conteo">{conteoHijos(hijos.length)}</p>
      <div
        role="region" aria-label="Hijos de la concesión" tabIndex={0} data-testid="concesion-hijos"
        className="flit-focus max-h-56 overflow-y-auto rounded-lg border px-3"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <ul>
          {hijos.map((h) => (
            <li
              key={h.clienteId} data-testid={`concesion-hijo-${h.clienteId}`}
              className="border-b py-2 last:border-b-0" style={{ borderColor: 'var(--color-border)' }}
            >
              <p className="break-words text-sm font-semibold" style={primario}>{h.etiqueta}</p>
              {h.nit && <p className="break-words text-xs" style={secundario}>NIT {h.nit}</p>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Contenido({ ficha }: { ficha: FichaConcesionDto }) {
  if (ficha.posicion === 'hijo') {
    if (ficha.padre) return <Hijo padre={ficha.padre} etiqueta={ficha.etiqueta} />;
    if (ficha.padrePendiente) return <PadrePendiente nombre={ficha.padrePendiente.nombre} nit={ficha.padrePendiente.nit} />;
    return null;
  }
  if (ficha.posicion === 'cabeza') return <Cabeza hijos={ficha.hijos} />;
  return null;
}

export default function BloqueConcesion({ clienteId }: { clienteId: number }) {
  const idTitulo = useId();
  const carga = useFichaConcesion(clienteId);
  if (carga.estado === 'cargando') return null;
  if (carga.estado === 'ok' && carga.ficha.posicion === 'independiente') return null;
  return (
    <section aria-labelledby={idTitulo} data-testid="concesion">
      <h3 id={idTitulo} className="text-sm font-semibold" style={primario}>Concesión</h3>
      {carga.estado === 'error' ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p role="status" className="text-sm" style={secundario} data-testid="concesion-error">{TEXTO_ERROR}</p>
          <button
            type="button" onClick={carga.recargar} data-testid="concesion-reintentar"
            className={claseBoton('secondary', 'sm')} data-variante="secundario"
          >
            Reintentar
          </button>
        </div>
      ) : <Contenido ficha={carga.ficha} />}
    </section>
  );
}
