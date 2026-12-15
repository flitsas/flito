// Épica #15055 B3 PR 2 — lectura del mes del proveedor: dos POSTs (proveedor elegido + terceros). El mes y el
// proveedor no van en la URL. El último pedido manda; un 403 quita solo el mes (regla 2).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MesProveedorDto } from '@operaciones/shared-types';
import { buscarMesProveedor, errorDeMes, mesActual } from '../../../../lib/mesProveedor';

export type FaseGrupo = 'cargando' | 'error' | 'ok';
export interface GrupoMes { fase: FaseGrupo; datos: MesProveedorDto | null }

type ProveedorOpcion = MesProveedorDto['proveedores'][number];

export function useMesProveedor(onSinAcceso: () => void) {
  const [mes, setMes] = useState(mesActual);
  const [proveedorId, setProveedorId] = useState<string | null>(null);
  const [proveedores, setProveedores] = useState<ProveedorOpcion[]>([]);
  const [pagProv, setPagProv] = useState(1);
  const [pagTerc, setPagTerc] = useState(1);
  const [prov, setProv] = useState<GrupoMes>({ fase: 'cargando', datos: null });
  const [terc, setTerc] = useState<GrupoMes>({ fase: 'cargando', datos: null });
  /** Fallo al entrar (sin lista de proveedores): ocupa toda la vista. */
  const [errorVista, setErrorVista] = useState<string | null>(null);

  const pedido = useRef(0);
  const sinAcceso = useRef(onSinAcceso);
  useEffect(() => { sinAcceso.current = onSinAcceso; }, [onSinAcceso]);

  const aplicarProveedores = (lista: ProveedorOpcion[], idActual: string | null) => {
    setProveedores(lista);
    if (lista.length === 0) return null;
    if (idActual && lista.some((p) => p.id === idActual)) return idActual;
    return lista[0]!.id;
  };

  const cargar = useCallback(async (o: {
    mes: string; proveedorId: string | null; pagProv: number; pagTerc: number; bootstrap: boolean;
  }) => {
    const id = ++pedido.current;
    setErrorVista(null);
    if (o.bootstrap || !o.proveedorId) {
      setProv({ fase: 'cargando', datos: null });
      setTerc({ fase: 'cargando', datos: null });
    } else {
      setProv((g) => ({ ...g, fase: 'cargando' }));
      setTerc((g) => ({ ...g, fase: 'cargando' }));
    }

    // Bootstrap: primero terceros (trae `proveedores[]`); luego el proveedor elegido.
    if (o.bootstrap || !o.proveedorId) {
      try {
        const t = await buscarMesProveedor({ gestor: 'tercero', mes: o.mes, pagina: o.pagTerc });
        if (id !== pedido.current) return;
        const elegido = aplicarProveedores(t.proveedores, o.proveedorId);
        setProveedorId(elegido);
        setTerc({ fase: 'ok', datos: t });
        if (!elegido) {
          setProv({ fase: 'ok', datos: null });
          return;
        }
        try {
          const p = await buscarMesProveedor({
            gestor: 'proveedor', proveedorId: elegido, mes: o.mes, pagina: o.pagProv,
          });
          if (id !== pedido.current) return;
          setProveedores(p.proveedores);
          setProv({ fase: 'ok', datos: p });
        } catch (e) {
          if (id !== pedido.current) return;
          const err = errorDeMes(e);
          if (err.sinAcceso) { sinAcceso.current(); return; }
          setProv({ fase: 'error', datos: null });
        }
      } catch (e) {
        if (id !== pedido.current) return;
        const err = errorDeMes(e);
        if (err.sinAcceso) { sinAcceso.current(); return; }
        setErrorVista(err.mensaje);
        setProv({ fase: 'error', datos: null });
        setTerc({ fase: 'error', datos: null });
      }
      return;
    }

    // Con proveedor ya elegido: los dos en paralelo.
    const [rProv, rTerc] = await Promise.allSettled([
      buscarMesProveedor({ gestor: 'proveedor', proveedorId: o.proveedorId, mes: o.mes, pagina: o.pagProv }),
      buscarMesProveedor({ gestor: 'tercero', mes: o.mes, pagina: o.pagTerc }),
    ]);
    if (id !== pedido.current) return;

    if (rProv.status === 'fulfilled') {
      setProveedores(rProv.value.proveedores);
      setProv({ fase: 'ok', datos: rProv.value });
    } else {
      const err = errorDeMes(rProv.reason);
      if (err.sinAcceso) { sinAcceso.current(); return; }
      setProv({ fase: 'error', datos: null });
    }
    if (rTerc.status === 'fulfilled') {
      if (rProv.status !== 'fulfilled') setProveedores(rTerc.value.proveedores);
      setTerc({ fase: 'ok', datos: rTerc.value });
    } else {
      const err = errorDeMes(rTerc.reason);
      if (err.sinAcceso) { sinAcceso.current(); return; }
      setTerc({ fase: 'error', datos: null });
    }
  }, []);

  useEffect(() => {
    void cargar({ mes: mesActual(), proveedorId: null, pagProv: 1, pagTerc: 1, bootstrap: true });
    return () => { pedido.current += 1; };
  }, [cargar]);

  const cambiarMes = useCallback((siguiente: string) => {
    setMes(siguiente);
    setPagProv(1);
    setPagTerc(1);
    void cargar({
      mes: siguiente, proveedorId, pagProv: 1, pagTerc: 1, bootstrap: !proveedorId,
    });
  }, [cargar, proveedorId]);

  const cambiarProveedor = useCallback((id: string) => {
    setProveedorId(id);
    setPagProv(1);
    setProv({ fase: 'cargando', datos: null });
    void (async () => {
      const n = ++pedido.current;
      try {
        const p = await buscarMesProveedor({ gestor: 'proveedor', proveedorId: id, mes, pagina: 1 });
        if (n !== pedido.current) return;
        setProveedores(p.proveedores);
        setProv({ fase: 'ok', datos: p });
      } catch (e) {
        if (n !== pedido.current) return;
        const err = errorDeMes(e);
        if (err.sinAcceso) { sinAcceso.current(); return; }
        setProv({ fase: 'error', datos: null });
      }
    })();
  }, [mes]);

  const irPaginaProv = useCallback((pagina: number) => {
    if (!proveedorId) return;
    setPagProv(pagina);
    setProv((g) => ({ ...g, fase: 'cargando' }));
    void (async () => {
      const n = ++pedido.current;
      try {
        const p = await buscarMesProveedor({ gestor: 'proveedor', proveedorId, mes, pagina });
        if (n !== pedido.current) return;
        setProv({ fase: 'ok', datos: p });
      } catch (e) {
        if (n !== pedido.current) return;
        const err = errorDeMes(e);
        if (err.sinAcceso) { sinAcceso.current(); return; }
        setProv({ fase: 'error', datos: null });
      }
    })();
  }, [mes, proveedorId]);

  const irPaginaTerc = useCallback((pagina: number) => {
    setPagTerc(pagina);
    setTerc((g) => ({ ...g, fase: 'cargando' }));
    void (async () => {
      const n = ++pedido.current;
      try {
        const t = await buscarMesProveedor({ gestor: 'tercero', mes, pagina });
        if (n !== pedido.current) return;
        setTerc({ fase: 'ok', datos: t });
      } catch (e) {
        if (n !== pedido.current) return;
        const err = errorDeMes(e);
        if (err.sinAcceso) { sinAcceso.current(); return; }
        setTerc({ fase: 'error', datos: null });
      }
    })();
  }, [mes]);

  const reintentar = useCallback(() => {
    void cargar({
      mes, proveedorId, pagProv, pagTerc, bootstrap: !proveedorId || !!errorVista,
    });
  }, [cargar, mes, proveedorId, pagProv, pagTerc, errorVista]);

  const reintentarProv = useCallback(() => {
    if (!proveedorId) { reintentar(); return; }
    irPaginaProv(pagProv);
  }, [proveedorId, pagProv, irPaginaProv, reintentar]);

  const reintentarTerc = useCallback(() => { irPaginaTerc(pagTerc); }, [irPaginaTerc, pagTerc]);

  const proveedor = proveedores.find((p) => p.id === proveedorId) ?? null;

  return {
    mes, proveedorId, proveedor, proveedores, prov, terc, errorVista, pagProv, pagTerc,
    cambiarMes, cambiarProveedor, irPaginaProv, irPaginaTerc, reintentar, reintentarProv, reintentarTerc,
  };
}
