// Épica #14548, bloque C1 — Campos del panel «Filtros» del visor de consumo de IA y sus chips (spec UX, Pantalla 1,
// «Campos del panel Filtros»). Los filtros viven en memoria de la página: ni en la URL ni en `localStorage`.
import { useId } from 'react';
import type { IaCatalogos, IaFiltros } from '@operaciones/shared-types';
import FlitSelect, { type FlitSelectOpcion } from '../flit/FlitSelect';
import type { FiltroAplicado } from '../flit/PanelFiltros';
import {
  ETIQUETA_ORIGEN, ETIQUETA_PROVEEDOR, ETIQUETA_TIPO_TAREA, RESULTADO, legible,
} from '../../lib/ia-consumo';

/** Campos del panel (todo `IaFiltros` salvo `usuario`, que va en el buscador). */
export type BorradorFiltros = Omit<IaFiltros, 'usuario'>;

const MODELO_RE = /^[a-z0-9.-]{1,60}$/;
export const USUARIO_MAX = 80;
const ENTIDAD_MAX = 64;

export interface ErroresBorrador { entidad?: string; modelo?: string }

/** Validación local del panel (mensajes de la spec). Sin errores, «Aplicar filtros» se habilita. */
export function validarBorrador(b: BorradorFiltros): ErroresBorrador {
  const e: ErroresBorrador = {};
  if ((b.entidad ?? '').trim().length > ENTIDAD_MAX) e.entidad = 'El id de entidad admite hasta 64 caracteres.';
  const modelo = (b.modelo ?? '').trim().toLowerCase();
  if (modelo && !MODELO_RE.test(modelo)) {
    e.modelo = 'Usa solo minúsculas, números, punto y guion (p. ej. claude-haiku-4-5).';
  }
  return e;
}

/** Normaliza al aplicar: placa en mayúsculas y sin espacios, modelo en minúsculas, vacíos fuera. */
export function normalizarBorrador(b: BorradorFiltros): BorradorFiltros {
  const n: BorradorFiltros = {};
  const placa = (b.placa ?? '').replace(/\s+/g, '').toUpperCase();
  if (placa) n.placa = placa;
  const entidad = (b.entidad ?? '').trim();
  if (entidad) n.entidad = entidad;
  const modelo = (b.modelo ?? '').trim().toLowerCase();
  if (modelo) n.modelo = modelo;
  for (const k of ['origen', 'modulo', 'proceso', 'tipoTarea', 'proveedor', 'resultado'] as const) {
    if (b[k]) n[k] = b[k];
  }
  return n;
}

const ROTULO: Record<keyof IaFiltros, string> = {
  usuario: 'Usuario', placa: 'Placa', entidad: 'Entidad', origen: 'Origen', modulo: 'Módulo', proceso: 'Proceso',
  tipoTarea: 'Tipo de tarea', proveedor: 'Proveedor', modelo: 'Modelo', resultado: 'Resultado',
};
const ORDEN: Array<keyof IaFiltros> = [
  'usuario', 'placa', 'entidad', 'origen', 'modulo', 'proceso', 'tipoTarea', 'proveedor', 'modelo', 'resultado',
];

/** Chips de los filtros aplicados, con el nombre legible (los slugs de módulo, proceso y modelo van tal cual). */
export function chipsDe(f: IaFiltros): FiltroAplicado[] {
  const valor = (k: keyof IaFiltros, v: string): string => {
    if (k === 'origen') return legible(ETIQUETA_ORIGEN, v);
    if (k === 'tipoTarea') return legible(ETIQUETA_TIPO_TAREA, v);
    if (k === 'proveedor') return legible(ETIQUETA_PROVEEDOR, v);
    if (k === 'resultado') return RESULTADO[v]?.texto ?? v;
    return v;
  };
  return ORDEN.filter((k) => f[k]).map((k) => ({ id: k, etiqueta: `${ROTULO[k]}: ${valor(k, f[k] as string)}` }));
}

const TODOS: FlitSelectOpcion = { valor: '', etiqueta: 'Todos' };
const opciones = (valores: string[], mapa?: Record<string, string>): FlitSelectOpcion[] =>
  [TODOS, ...valores.map((v) => ({ valor: v, etiqueta: mapa ? legible(mapa, v) : v }))];

function CampoTexto({ etiqueta, valor, onCambio, error, placeholder, maxLength }: {
  etiqueta: string; valor: string; onCambio: (v: string) => void; error?: string; placeholder?: string; maxLength?: number;
}) {
  const id = useId();
  const idError = `${id}-error`;
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <input id={id} className="control" type="text" value={valor} placeholder={placeholder} maxLength={maxLength}
        autoComplete="off" spellCheck={false}
        aria-invalid={error ? true : undefined} aria-describedby={error ? idError : undefined}
        onChange={(e) => onCambio(e.target.value)} />
      {error && <small id={idError} role="alert" className="!text-[color:var(--flit-danger-ink)]">{error}</small>}
    </div>
  );
}

export default function FiltrosIaConsumo({ catalogos, borrador, onCambio, errores }: {
  catalogos: IaCatalogos;
  borrador: BorradorFiltros;
  onCambio: (b: BorradorFiltros) => void;
  errores: ErroresBorrador;
}) {
  const set = (k: keyof BorradorFiltros, v: string) => onCambio({ ...borrador, [k]: v || undefined });
  const procesos = catalogos.procesos
    .filter((p) => !borrador.modulo || p.modulo === borrador.modulo)
    .map((p) => p.proceso);
  const cambiarModulo = (modulo: string) => {
    const sigue = !borrador.proceso || catalogos.procesos.some((p) => p.proceso === borrador.proceso && (!modulo || p.modulo === modulo));
    onCambio({ ...borrador, modulo: modulo || undefined, proceso: sigue ? borrador.proceso : undefined });
  };

  return (
    <>
      <CampoTexto etiqueta="Placa" valor={borrador.placa ?? ''} onCambio={(v) => set('placa', v)} maxLength={12} />
      <CampoTexto etiqueta="Id de entidad" valor={borrador.entidad ?? ''} onCambio={(v) => set('entidad', v)} error={errores.entidad} />
      <FlitSelect label="Origen" value={borrador.origen ?? ''} onChange={(v) => set('origen', v)}
        opciones={opciones(catalogos.origenes, ETIQUETA_ORIGEN)} />
      <FlitSelect label="Módulo" value={borrador.modulo ?? ''} onChange={cambiarModulo} opciones={opciones(catalogos.modulos)} />
      <FlitSelect label="Proceso" value={borrador.proceso ?? ''} onChange={(v) => set('proceso', v)} opciones={opciones(procesos)} />
      <FlitSelect label="Tipo de tarea" value={borrador.tipoTarea ?? ''} onChange={(v) => set('tipoTarea', v)}
        opciones={opciones(catalogos.tiposTarea, ETIQUETA_TIPO_TAREA)} />
      <FlitSelect label="Proveedor" value={borrador.proveedor ?? ''} onChange={(v) => set('proveedor', v)}
        opciones={opciones(catalogos.proveedores, ETIQUETA_PROVEEDOR)} />
      <CampoTexto etiqueta="Modelo" valor={borrador.modelo ?? ''} onCambio={(v) => set('modelo', v)} error={errores.modelo}
        placeholder="p. ej. claude-haiku-4-5" />
      <FlitSelect label="Resultado" value={borrador.resultado ?? ''} onChange={(v) => set('resultado', v)}
        opciones={[TODOS, ...catalogos.resultados.map((r) => ({ valor: r, etiqueta: RESULTADO[r]?.texto ?? r }))]} />
    </>
  );
}
