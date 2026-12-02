import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Activity, ArrowRight, CalendarDays, CheckCircle2, CircleDollarSign, ClipboardCheck, Ticket, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type DashboardMode = "admin" | "promoter";
type EventRow = {
  id: string;
  name: string;
  event_date: string | null;
  approval_status: string | null;
  published: boolean | null;
  owner_id: string | null;
};
type TicketRow = {
  event_id: string;
  event_name: string;
  event_date: string | null;
  group_id: string;
  group_name: string;
  ticket_type: string;
  planned: number;
  generated: number;
  printed: number;
  digital_sent: number;
  sold: number;
  used: number;
  voided: number;
};

const number = (value: number) => Number(value || 0).toLocaleString("pt-AO");

export function WorkspaceDashboard({ mode }: { mode: DashboardMode }) {
  const { session, isSuperAdmin } = useAuth();
  const isAdmin = mode === "admin";
  const { data, isLoading, error } = useQuery({
    queryKey: ["workspace-dashboard", mode, session?.user.id],
    enabled: Boolean(session?.user.id),
    queryFn: async () => {
      if (!session?.user.id) throw new Error("Sessão não encontrada.");
      let eventQuery = supabase
        .from("events")
        .select("id,name,event_date,approval_status,published,owner_id")
        .order("event_date", { ascending: true, nullsFirst: false });
      if (!isAdmin) eventQuery = eventQuery.eq("owner_id", session.user.id);
      const [{ data: eventRows, error: eventError }, { data: ticketRows, error: ticketError }] = await Promise.all([
        eventQuery,
        supabase.rpc("ticket_overview"),
      ]);
      if (eventError) throw eventError;
      if (ticketError) throw ticketError;
      const events = (eventRows ?? []) as EventRow[];
      const eventIds = new Set(events.map((event) => event.id));
      const tickets = ((ticketRows ?? []) as unknown as TicketRow[]).filter((row) => eventIds.has(row.event_id));
      return { events, tickets };
    },
  });

  const events = data?.events ?? [];
  const tickets = data?.tickets ?? [];
  const sum = (field: "planned" | "generated" | "sold" | "used" | "voided") =>
    tickets.reduce((total, row) => total + Number(row[field] ?? 0), 0);
  const pending = events.filter((event) => event.approval_status !== "approved" && event.approval_status !== "rejected");
  const approvedNotPublished = events.filter((event) => event.approval_status === "approved" && !event.published);
  const active = events.filter((event) => event.published);
  const eventTotals = new Map<string, { generated: number; sold: number; used: number }>();
  for (const row of tickets) {
    const current = eventTotals.get(row.event_id) ?? { generated: 0, sold: 0, used: 0 };
    current.generated += Number(row.generated ?? 0);
    current.sold += Number(row.sold ?? 0);
    current.used += Number(row.used ?? 0);
    eventTotals.set(row.event_id, current);
  }
  const recentEvents = [...events]
    .sort((a, b) => (b.event_date ?? "").localeCompare(a.event_date ?? ""))
    .slice(0, 5);
  const performanceData = recentEvents.map((event) => {
    const totals = eventTotals.get(event.id) ?? { generated: 0, sold: 0, used: 0 };
    return { name: event.name.length > 20 ? event.name.slice(0, 20) + "…" : event.name, generated: totals.generated, sold: totals.sold, used: totals.used };
  });

  const stats = isAdmin
    ? [
        { label: "Eventos registados", value: number(events.length), icon: CalendarDays },
        { label: "Por analisar", value: number(pending.length), icon: ClipboardCheck },
        { label: "Ingressos gerados", value: number(sum("generated")), icon: Ticket },
        { label: "Ingressos utilizados", value: number(sum("used")), icon: CheckCircle2 },
      ]
    : [
        { label: "Os meus eventos", value: number(events.length), icon: CalendarDays },
        { label: "Eventos publicados", value: number(active.length), icon: Activity },
        { label: "Ingressos vendidos", value: number(sum("sold")), icon: CircleDollarSign },
        { label: "Entradas validadas", value: number(sum("used")), icon: CheckCircle2 },
      ];

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-display font-extrabold">{isAdmin ? "Painel de Administração" : "Painel do Promotor"}</h1>
            {isAdmin && isSuperAdmin && <Badge variant="default">Administrador Máximo</Badge>}
          </div>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {isAdmin
              ? "Acompanhe a operação global, as aprovações e a actividade da plataforma MY Tickets."
              : "Acompanhe os seus eventos, vendas, ingressos e entradas num espaço dedicado à sua actividade."}
          </p>
        </div>
        <Button asChild>
          <Link to="/eventos">{isAdmin ? "Gerir eventos" : "Os meus eventos"} <ArrowRight className="ml-2 h-4 w-4" /></Link>
        </Button>
      </header>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">A carregar os indicadores…</p>
      ) : error ? (
        <div role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">
          Não foi possível carregar o painel: {(error as Error).message}
        </div>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map(({ label, value, icon: Icon }) => (
              <Card key={label}>
                <CardContent className="flex items-center justify-between gap-3 p-5">
                  <div><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-display font-extrabold tabular-nums">{value}</p></div>
                  <span className="rounded-xl bg-primary/10 p-3 text-primary"><Icon className="h-5 w-5" /></span>
                </CardContent>
              </Card>
            ))}
          </section>

          <section className="grid gap-4 xl:grid-cols-[1.4fr_.6fr]">
            <Card>
              <CardHeader>
                <CardTitle>Movimento dos eventos</CardTitle>
                <CardDescription>Comparação de ingressos gerados, vendidos e entradas validadas nos eventos recentes.</CardDescription>
              </CardHeader>
              <CardContent>
                {performanceData.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">Os dados dos eventos aparecerão aqui.</p>
                ) : (
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={performanceData} margin={{ top: 8, right: 8, left: -18, bottom: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-10} textAnchor="end" height={48} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(value) => Number(value).toLocaleString("pt-AO")} />
                        <Bar dataKey="generated" name="Gerados" fill="hsl(var(--primary))" radius={[5,5,0,0]} />
                        <Bar dataKey="sold" name="Vendidos" fill="#16a34a" radius={[5,5,0,0]} />
                        <Bar dataKey="used" name="Entradas" fill="#f59e0b" radius={[5,5,0,0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Estado da operação</CardTitle>
                <CardDescription>Indicadores consolidados da sua área.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {[
                  { label: "Eventos publicados", value: active.length, total: Math.max(events.length, 1), color: "bg-emerald-500" },
                  { label: "Por analisar", value: pending.length, total: Math.max(events.length, 1), color: "bg-amber-500" },
                  { label: "Aprovados não publicados", value: approvedNotPublished.length, total: Math.max(events.length, 1), color: "bg-sky-500" },
                ].map((item) => (
                  <div key={item.label}>
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                      <span className="text-muted-foreground">{item.label}</span>
                      <strong className="tabular-nums">{number(item.value)}</strong>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-secondary">
                      <div className={"h-full rounded-full " + item.color} style={{ width: Math.min(100, item.value / item.total * 100) + "%" }} />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </section>

          {isAdmin ? (
            <section className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /> Aprovações e publicação</CardTitle>
                  <CardDescription>Itens que precisam de acompanhamento administrativo.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center justify-between rounded-lg bg-secondary/60 p-3"><span className="text-sm">Eventos por analisar</span><Badge variant={pending.length ? "destructive" : "secondary"}>{pending.length}</Badge></div>
                  <div className="flex items-center justify-between rounded-lg bg-secondary/60 p-3"><span className="text-sm">Aprovados ainda não publicados</span><Badge variant="secondary">{approvedNotPublished.length}</Badge></div>
                  <Button asChild variant="outline" className="w-full"><Link to="/eventos">Abrir gestão de eventos <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2"><Users className="h-5 w-5 text-primary" /> Operação da plataforma</CardTitle><CardDescription>Acesso às áreas de controlo e acompanhamento.</CardDescription></CardHeader>
                <CardContent className="grid gap-2 sm:grid-cols-2">
                  <Button asChild variant="outline"><Link to="/equipa">Gerir equipa</Link></Button>
                  <Button asChild variant="outline"><Link to="/encomendas">Vendas da plataforma</Link></Button>
                  <Button asChild variant="outline"><Link to="/visao-geral">Visão dos ingressos</Link></Button>
                </CardContent>
              </Card>
            </section>
          ) : (
            <section className="grid gap-4 lg:grid-cols-[1.25fr_.75fr]">
              <Card>
                <CardHeader><CardTitle>Desempenho dos meus eventos</CardTitle><CardDescription>Indicadores consolidados apenas dos eventos atribuídos à sua conta.</CardDescription></CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg bg-secondary/60 p-4"><p className="text-xs text-muted-foreground">Planeados</p><p className="mt-2 text-2xl font-bold tabular-nums">{number(sum("planned"))}</p></div>
                  <div className="rounded-lg bg-secondary/60 p-4"><p className="text-xs text-muted-foreground">Gerados</p><p className="mt-2 text-2xl font-bold tabular-nums">{number(sum("generated"))}</p></div>
                  <div className="rounded-lg bg-secondary/60 p-4"><p className="text-xs text-muted-foreground">Anulados</p><p className="mt-2 text-2xl font-bold tabular-nums">{number(sum("voided"))}</p></div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Acesso rápido</CardTitle><CardDescription>Ferramentas para gerir a operação dos seus eventos.</CardDescription></CardHeader>
                <CardContent className="grid gap-2">
                  <Button asChild variant="outline"><Link to="/encomendas">Consultar vendas</Link></Button>
                  <Button asChild variant="outline"><Link to="/portaria">Abrir portaria</Link></Button>
                  <Button asChild variant="outline"><Link to="/livre-transito">Livre-trânsito</Link></Button>
                  <Button asChild variant="outline"><Link to="/visao-geral">Relatório de ingressos</Link></Button>
                </CardContent>
              </Card>
            </section>
          )}

          <Card>
            <CardHeader><CardTitle>{isAdmin ? "Eventos recentes da plataforma" : "Os meus eventos"}</CardTitle><CardDescription>{isAdmin ? "Amostra dos eventos visíveis à administração." : "Lista limitada aos eventos associados ao seu perfil de promotor."}</CardDescription></CardHeader>
            <CardContent>
              {recentEvents.length === 0 ? (
                <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{isAdmin ? "Ainda não existem eventos." : "Ainda não tem eventos associados à sua conta."}</p>
              ) : (
                <div className="divide-y">
                  {recentEvents.map((event) => {
                    const totals = eventTotals.get(event.id) ?? { generated: 0, sold: 0, used: 0 };
                    return (
                      <div key={event.id} className="flex flex-wrap items-center gap-3 py-3">
                        <div className="min-w-[180px] flex-1">
                          <Link to="/eventos/$eventId" params={{ eventId: event.id }} className="font-semibold hover:text-primary">{event.name}</Link>
                          <p className="mt-1 text-xs text-muted-foreground">{event.event_date ? new Date(event.event_date).toLocaleDateString("pt-AO") : "Data por definir"}</p>
                        </div>
                        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                          <span>{number(totals.generated)} gerados</span><span>{number(totals.sold)} vendidos</span><span>{number(totals.used)} entradas</span>
                        </div>
                        <Badge variant={event.approval_status === "approved" ? "default" : "secondary"}>{event.approval_status === "approved" ? (event.published ? "Publicado" : "Aprovado") : event.approval_status === "rejected" ? "Recusado" : "Por analisar"}</Badge>
                        <Button asChild size="sm" variant="ghost"><Link to="/eventos/$eventId" params={{ eventId: event.id }}>Abrir <ArrowRight className="ml-1 h-4 w-4" /></Link></Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
