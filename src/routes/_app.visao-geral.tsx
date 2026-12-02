import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { BarChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const Route = createFileRoute("/_app/visao-geral")({
  head: () => ({
    meta: [
      { title: "Visão geral dos ingressos — MY Tickets" },
      { name: "description", content: "Controlo de todos os ingressos: planeados, gerados, impressos, entregues e entradas." },
      { property: "og:title", content: "Visão geral dos ingressos — MY Tickets" },
      { property: "og:description", content: "Controlo de todos os ingressos da plataforma." },
    ],
  }),
  component: Overview,
});

type Row = {
  event_id: string; event_name: string; event_date: string | null; group_id: string; group_name: string;
  ticket_type: string; planned: number; generated: number; printed: number; digital_sent: number;
  sold: number; used: number; voided: number;
};
const COLS = [
  ["planned", "Planeados"], ["generated", "Gerados"], ["printed", "Impressos"], ["digital_sent", "Enviados digital"],
  ["sold", "Vendidos"], ["used", "Entraram"], ["voided", "Anulados"],
] as const;

function Overview() {
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["ticket-overview"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("ticket_overview");
      if (error) throw error;
      return (data ?? []) as unknown as Row[];
    },
  });
  const rows = useMemo(() => data.filter((r) =>
    (!type || r.ticket_type === type) &&
    (!q || `${r.event_name} ${r.group_name}`.toLowerCase().includes(q.toLowerCase()))), [data, q, type]);
  const types = [...new Set(data.map((r) => r.ticket_type))];
  const sum = (k: (typeof COLS)[number][0], list: Row[]) => list.reduce((s, r) => s + Number(r[k]), 0);
  const events = [...new Map(rows.map((r) => [r.event_id, r])).values()];
  const chartData = useMemo(() => {
    const totals = new Map<string, { name: string; generated: number; used: number; sold: number }>();
    for (const row of rows) {
      const current = totals.get(row.event_id) ?? {
        name: row.event_name.length > 22 ? row.event_name.slice(0, 22) + "…" : row.event_name,
        generated: 0, used: 0, sold: 0,
      };
      current.generated += Number(row.generated ?? 0);
      current.used += Number(row.used ?? 0);
      current.sold += Number(row.sold ?? 0);
      totals.set(row.event_id, current);
    }
    return [...totals.values()].sort((a, b) => b.generated - a.generated).slice(0, 8);
  }, [rows]);
  const headlineStats = [
    { label: "Planeados", value: sum("planned", rows), color: "bg-slate-400" },
    { label: "Gerados", value: sum("generated", rows), color: "bg-primary" },
    { label: "Impressos", value: sum("printed", rows), color: "bg-sky-500" },
    { label: "Enviados digital", value: sum("digital_sent", rows), color: "bg-violet-500" },
    { label: "Vendidos", value: sum("sold", rows), color: "bg-emerald-500" },
    { label: "Entradas", value: sum("used", rows), color: "bg-amber-500" },
    { label: "Anulados", value: sum("voided", rows), color: "bg-rose-500" },
  ];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-display font-extrabold">Visão geral dos ingressos</h1>
        <p className="text-muted-foreground text-sm">Todos os grupos, por evento, com o estado de cada ingresso.</p>
      </header>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7">
        {headlineStats.map((stat) => (
          <article key={stat.label} className="relative overflow-hidden rounded-2xl border bg-card p-4 shadow-sm">
            <span className={"absolute inset-x-0 top-0 h-1 " + stat.color} />
            <p className="text-xs font-medium text-muted-foreground">{stat.label}</p>
            <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums">{stat.value.toLocaleString("pt-AO")}</p>
          </article>
        ))}
      </section>
      <div className="flex flex-wrap gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar evento ou grupo…" className="max-w-xs" />
        <select value={type} onChange={(e) => setType(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
          <option value="">Todos os tipos</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      {!isLoading && !error && (
        <section className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
          <article className="rounded-2xl border bg-card p-5">
            <div className="mb-5">
              <h2 className="font-bold">Desempenho por evento</h2>
              <p className="text-xs text-muted-foreground">Comparação de ingressos gerados, vendidos e entradas validadas.</p>
            </div>
            {chartData.length === 0 ? <p className="py-12 text-center text-sm text-muted-foreground">Sem dados para representar.</p> : (
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-12} textAnchor="end" height={54} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(value) => Number(value).toLocaleString("pt-AO")} />
                    <Bar dataKey="generated" name="Gerados" fill="hsl(var(--primary))" radius={[5,5,0,0]} />
                    <Bar dataKey="sold" name="Vendidos" fill="#16a34a" radius={[5,5,0,0]} />
                    <Bar dataKey="used" name="Entradas" fill="#f59e0b" radius={[5,5,0,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </article>
          <article className="rounded-2xl border bg-card p-5">
            <h2 className="font-bold">Distribuição dos ingressos</h2>
            <p className="text-xs text-muted-foreground">Visão consolidada dos estados registados.</p>
            <div className="mt-6 space-y-4">
              {headlineStats.slice(1).map((stat) => {
                const maximum = Math.max(sum("generated", rows), 1);
                const percentage = Math.min(100, stat.value / maximum * 100);
                return (
                  <div key={stat.label}>
                    <div className="mb-1.5 flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">{stat.label}</span>
                      <strong className="tabular-nums">{stat.value.toLocaleString("pt-AO")}</strong>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-secondary">
                      <div className={"h-full rounded-full " + stat.color} style={{ width: percentage + "%" }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </article>
        </section>
      )}
      {isLoading ? <p className="text-muted-foreground">A carregar…</p> : error ? <p className="text-destructive text-sm">{(error as Error).message}</p> :
        events.length === 0 ? <p className="text-muted-foreground">Sem ingressos para mostrar.</p> : (
        <div className="space-y-6">
          {events.map((ev) => {
            const list = rows.filter((r) => r.event_id === ev.event_id);
            return (
              <section key={ev.event_id} className="rounded-2xl border bg-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b">
                  <Link to="/eventos/$eventId" params={{ eventId: ev.event_id }} className="font-bold hover:text-primary">{ev.event_name}</Link>
                  <span className="text-xs text-muted-foreground">{ev.event_date ? new Date(ev.event_date).toLocaleDateString("pt-AO") : "Sem data"}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs text-muted-foreground">
                      <tr className="border-b">
                        <th className="text-left px-4 py-2 font-medium">Grupo</th>
                        <th className="text-left px-2 py-2 font-medium">Tipo</th>
                        {COLS.map(([k, l]) => <th key={k} className="text-right px-2 py-2 font-medium">{l}</th>)}
                        <th className="text-right px-4 py-2 font-medium">Por entregar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((r) => {
                        const left = Number(r.generated) - Number(r.printed) - Number(r.digital_sent) - Number(r.sold) - Number(r.voided);
                        return (
                          <tr key={r.group_id} className="border-b last:border-0">
                            <td className="px-4 py-2 font-medium">{r.group_name}</td>
                            <td className="px-2 py-2 text-muted-foreground">{r.ticket_type}</td>
                            {COLS.map(([k]) => <td key={k} className="px-2 py-2 text-right tabular-nums">{Number(r[k])}</td>)}
                            <td className="px-4 py-2 text-right tabular-nums font-semibold text-primary">{Math.max(left, 0)}</td>
                          </tr>
                        );
                      })}
                      <tr className="bg-secondary/50 font-semibold">
                        <td className="px-4 py-2" colSpan={2}>Total</td>
                        {COLS.map(([k]) => <td key={k} className="px-2 py-2 text-right tabular-nums">{sum(k, list)}</td>)}
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
