// SOLO MAQUETA: memoria de los tickets y modales por URL (`?modal=`), para poder enlazar y capturar cada vista.
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TICKETS, type Ticket } from './datos';

const Ctx = createContext<{ tickets: Ticket[]; cambiar: (n: number, p: Partial<Ticket>) => void }>({ tickets: TICKETS, cambiar: () => undefined });
export function Memoria({ children }: { children: ReactNode }) {
  const [tickets, setTickets] = useState(TICKETS);
  return <Ctx.Provider value={{ tickets, cambiar: (n, p) => setTickets((l) => l.map((t) => (t.n === n ? { ...t, ...p } : t))) }}>{children}</Ctx.Provider>;
}
export const useTickets = () => useContext(Ctx);
export function useModal(): [string | null, (m: string) => void, () => void] {
  const [q, setQ] = useSearchParams();
  return [q.get('modal'), (m) => setQ((p) => { p.set('modal', m); return p; }), () => setQ((p) => { p.delete('modal'); return p; })];
}
