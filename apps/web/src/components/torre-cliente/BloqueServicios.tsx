// «SOAT, impuestos y derechos de tránsito»: tres tarjetas, cada una con su propio sobre (RN-11). Sin dinero.
import type { ReactNode } from 'react';
import {
  CATALOGO_ORIGENES_TORRE_CLIENTE,
  type BloqueTorreCliente,
  type CifraTorreCliente,
  type DerechosTorreCliente,
  type ImpuestosTorreCliente,
  type SoatTorreCliente,
} from '@operaciones/shared-types';
import { BarraApilada, ChipHoy, CifraBoton, ContenidoBloque, Leyenda, Tarjeta, fmt, semanaCorta } from './piezas';

interface PropsBloque<T> { bloque: BloqueTorreCliente<T> | undefined; cargando: boolean; alReintentar: () => void }

function CifraGrande({ cifra, sufijo, contexto }: { cifra: CifraTorreCliente; sufijo: string; contexto: string }) {
  return (
    <span className="inline-flex items-baseline gap-1 text-[2rem] font-bold text-[color:var(--color-text-primary)]">
      <CifraBoton cifra={cifra} contexto={contexto} className="min-w-0 px-1 text-[2rem]" />
      <small className="text-xs font-medium text-[color:var(--color-text-secondary)]">{sufijo}</small>
    </span>
  );
}

function SubTitulo({ children }: { children: ReactNode }) {
  return <h3 className="m-0 text-sm font-semibold text-[color:var(--color-heading)]">{children}</h3>;
}

function FilaLista({ titulo, nota, cifra, contexto }: { titulo: string; nota: string; cifra: CifraTorreCliente; contexto: string }) {
  return (
    <li className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] py-2 last:border-b-0">
      <span className="flex min-w-0 flex-col text-sm">
        <strong className="font-semibold text-[color:var(--color-text-primary)]">{titulo}</strong>
        <small className="text-xs text-[color:var(--color-text-secondary)]">{nota}</small>
      </span>
      <CifraBoton cifra={cifra} contexto={contexto} />
    </li>
  );
}

export function TarjetaSoat({ bloque, cargando, alReintentar }: PropsBloque<SoatTorreCliente>) {
  return (
    <Tarjeta titulo="SOAT" frase="Pagados en el periodo y vigencia según el RUNT.">
      <ContenidoBloque bloque={bloque} cargando={cargando} alReintentar={alReintentar} alto={260}
        esVacio={(d) => d.pagados.valor + d.vigencia.vigente.valor + d.vigencia.sinRegistro.valor + d.vigencia.noVerificado.valor + d.porVencer.valor === 0}>
        {(d) => {
          const vig = [
            { t: 'Vigentes', c: 'var(--kit-verde)', cifra: d.vigencia.vigente },
            { t: 'Sin registro', c: 'var(--kit-rojo)', cifra: d.vigencia.sinRegistro },
            { t: 'Sin verificar', c: 'var(--kit-amarillo)', cifra: d.vigencia.noVerificado },
          ];
          const maxSem = Math.max(1, ...d.porVencerPorSemana.map((s) => s.n.valor));
          return (
            <div className="flex flex-col gap-3">
              <CifraGrande cifra={d.pagados} sufijo="pagados" contexto="SOAT pagados en el periodo" />
              <div className="flex items-center gap-2"><SubTitulo>Vigencia en el RUNT</SubTitulo><ChipHoy /></div>
              <BarraApilada partes={vig.map((v) => ({ t: v.t, v: v.cifra.valor, c: v.c }))} />
              <Leyenda items={vig.map((v) => ({ ...v, contexto: `SOAT en el RUNT: ${v.t.toLowerCase()}` }))} />
              <div className="flex items-center gap-2"><SubTitulo>Vencen en las próximas semanas</SubTitulo><ChipHoy /></div>
              {d.porVencerPorSemana.length === 0 ? (
                <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">Ningún SOAT vence en las próximas semanas.</p>
              ) : (
                <div className="grid h-[92px] items-end gap-3" style={{ gridTemplateColumns: `repeat(${d.porVencerPorSemana.length}, minmax(0, 1fr))` }}>
                  {d.porVencerPorSemana.map((s) => (
                    <div key={s.semana} className="grid justify-items-center gap-1 text-[0.72rem] text-[color:var(--color-text-secondary)]">
                      <CifraBoton cifra={s.n} contexto={`SOAT que vencen del ${semanaCorta(s.semana)}`} className="min-w-0 justify-center" />
                      <i className="block w-[70%] rounded-t-[5px] bg-[var(--kit-amarillo)]" style={{ height: Math.max(4, (s.n.valor / maxSem) * 56) }} aria-hidden="true" />
                      <span className="whitespace-nowrap">{semanaCorta(s.semana)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }}
      </ContenidoBloque>
    </Tarjeta>
  );
}

export function TarjetaImpuestos({ bloque, cargando, alReintentar }: PropsBloque<ImpuestosTorreCliente>) {
  return (
    <Tarjeta titulo="Impuestos vehiculares" frase="Estado de las solicitudes y novedades abiertas.">
      <ContenidoBloque bloque={bloque} cargando={cargando} alReintentar={alReintentar} alto={260}
        esVacio={(d) => d.porEstado.every((e) => e.n.valor === 0) && d.novedades.diferenciaValor.valor + d.novedades.direccion.valor === 0}>
        {(d) => {
          const novedades = d.novedades.diferenciaValor.valor + d.novedades.direccion.valor;
          return (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2 min-[420px]:grid-cols-3">
                {d.porEstado.map((e) => (
                  <div key={e.estado} className="grid gap-0.5 rounded-[9px] border border-[var(--color-border)] p-2.5">
                    <CifraBoton cifra={e.n} contexto={`Impuestos: ${e.etiqueta.toLowerCase()}`} className="min-w-0 justify-start px-0 text-[1.4rem] font-bold" />
                    <span className="text-[0.72rem] text-[color:var(--color-text-secondary)]">{e.etiqueta}</span>
                  </div>
                ))}
              </div>
              <SubTitulo>{novedades === 0 ? 'Sin novedades abiertas' : `${fmt(novedades)} con novedad`}</SubTitulo>
              <ul className="m-0 list-none p-0">
                <FilaLista titulo="Diferencia en el valor" nota="El valor liquidado no coincide con el de la secretaría de tránsito."
                  cifra={d.novedades.diferenciaValor} contexto={CATALOGO_ORIGENES_TORRE_CLIENTE.impuestos_con_diferencia.etiqueta} />
                <FilaLista titulo="Dirección por confirmar" nota="No se puede pagar hasta confirmarla."
                  cifra={d.novedades.direccion} contexto={CATALOGO_ORIGENES_TORRE_CLIENTE.impuestos_direccion_pendiente.etiqueta} />
              </ul>
            </div>
          );
        }}
      </ContenidoBloque>
    </Tarjeta>
  );
}

export function TarjetaDerechos({ bloque, cargando, alReintentar }: PropsBloque<DerechosTorreCliente>) {
  return (
    <Tarjeta titulo="Derechos de tránsito" frase="Pagados en el periodo y soporte cargado.">
      <ContenidoBloque bloque={bloque} cargando={cargando} alReintentar={alReintentar} alto={200} esVacio={(d) => d.pagados.valor === 0}>
        {(d) => {
          const pct = (n: number) => `${Math.round((n / d.pagados.valor) * 100)} % de los pagados`;
          return (
            <div className="flex flex-col gap-3">
              <CifraGrande cifra={d.pagados} sufijo="pagados" contexto="Derechos de tránsito pagados en el periodo" />
              <BarraApilada partes={[
                { t: 'Con soporte', v: d.conSoporte.valor, c: 'var(--kit-verde)' },
                { t: 'Sin soporte', v: d.sinSoporte.valor, c: 'var(--kit-naranja)' },
              ]} />
              <ul className="m-0 list-none p-0">
                <FilaLista titulo="Con soporte" nota={pct(d.conSoporte.valor)} cifra={d.conSoporte} contexto="Derechos de tránsito con soporte" />
                <FilaLista titulo="Sin soporte" nota={pct(d.sinSoporte.valor)} cifra={d.sinSoporte} contexto="Derechos de tránsito sin soporte" />
              </ul>
            </div>
          );
        }}
      </ContenidoBloque>
    </Tarjeta>
  );
}

export default function BloqueServicios({ soat, impuestos, derechos, cargando, alReintentar }: {
  soat?: BloqueTorreCliente<SoatTorreCliente>; impuestos?: BloqueTorreCliente<ImpuestosTorreCliente>;
  derechos?: BloqueTorreCliente<DerechosTorreCliente>;
  cargando: (b: 'soat' | 'impuestos' | 'derechos') => boolean; alReintentar: (b: 'soat' | 'impuestos' | 'derechos') => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      <TarjetaSoat bloque={soat} cargando={cargando('soat')} alReintentar={() => alReintentar('soat')} />
      <TarjetaImpuestos bloque={impuestos} cargando={cargando('impuestos')} alReintentar={() => alReintentar('impuestos')} />
      <TarjetaDerechos bloque={derechos} cargando={cargando('derechos')} alReintentar={() => alReintentar('derechos')} />
    </div>
  );
}
