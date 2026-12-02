import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { sendTicketEmail } from "@/lib/order-email.functions";
import { createTicketEmailAttachment } from "@/lib/ticket-files";
import { deliveryLabel, kz, methodLabel, STATUS_LABEL } from "@/lib/payments";import { COMMISSION_STANDARD } from "@/lib/company";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_app/encomendas")({
  head: () => ({
    meta: [
      { title: "Vendas — MY Tickets" },
      { name: "description", content: "Encomendas de ingressos e confirmação de pagamentos." },
      { property: "og:title", content: "Vendas — MY Tickets" },
      { property: "og:description", content: "Encomendas e pagamentos." },
    ],
  }),
  component: Orders,
});

function Orders() {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({
    queryKey: ["orders"],
    queryFn: async () => {
      const { data: orders, error } = await supabase
        .from("orders")
        .select("*, events(name, commission_pct)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      if (!orders?.length) return [];
      const { data: tickets, error: ticketError } = await supabase
        .from("tickets")
        .select("id,order_id,email_delivery_status,email_delivery_error")
        .in("order_id", orders.map((order) => order.id));
      if (ticketError) throw ticketError;
      return orders.map((order) => ({
        ...order,
        email_tickets: (tickets ?? []).filter((ticket) => ticket.order_id === order.id),
      }));
    },
  });
  const confirm = async (id: string) => {
    const { error } = await supabase.rpc("confirm_order", { p_order: id });
    if (error) return toast.error(error.message);
    const order = data.find((item) => item.id === id);
    if (order?.delivery_channel === "email" && !order.buyer_email) {
      toast.warning("Pagamento confirmado, mas esta encomenda não tem um e-mail de entrega válido.");
    } else if (order?.delivery_channel === "email" && order.buyer_email) {
      const { data: ticketRows, error: ticketError } = await supabase
        .from("tickets")
        .select("id")
        .eq("order_id", id);
      if (ticketError) {
        toast.warning("Pagamento confirmado; não foi possível preparar o e-mail automático.");
      } else {
        try {
          const ticketIds = (ticketRows ?? []).map((ticket) => ticket.id);
          const attachment = await createTicketEmailAttachment(order.event_id, ticketIds, (order.events as { name: string } | null)?.name ?? "MY Tickets");
          const delivery = await sendTicketEmail({
            data: { eventId: order.event_id, ticketIds, recipient: order.buyer_email, attachment },
          });
          toast.success(
            delivery.status === "sent"
              ? "Pagamento confirmado — ingressos enviados por e-mail."
              : "Pagamento confirmado — consulte o estado da entrega de e-mail.",
          );
        } catch (deliveryError) {
          toast.warning(
            `Pagamento confirmado; e-mail não enviado. ${((deliveryError as Error).message ?? "").slice(0, 180)}`,
          );
        }
      }
    } else {
      toast.success("Pagamento confirmado — ingressos emitidos");
    }
    qc.invalidateQueries({ queryKey: ["orders"] });
  };
  const retryEmail = async (order: (typeof data)[number]) => {
    if (!order.buyer_email || !order.email_tickets.length) return;
    try {
      const ticketIds = order.email_tickets.map((ticket) => ticket.id);
      const attachment = await createTicketEmailAttachment(order.event_id, ticketIds, (order.events as { name: string } | null)?.name ?? "MY Tickets");
      const result = await sendTicketEmail({
        data: { eventId: order.event_id, ticketIds, recipient: order.buyer_email, attachment },
      });
      toast.success(`Ingressos enviados para ${result.recipient}`);
      qc.invalidateQueries({ queryKey: ["orders"] });
    } catch (error) {
      toast.error("O reenvio falhou: " + (error as Error).message);
      qc.invalidateQueries({ queryKey: ["orders"] });
    }
  };
  const cancel = async (id: string) => {
    const { error } = await supabase.from("orders").update({ status: "cancelled" }).eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["orders"] });
  };
  const effectiveStatus = (o: (typeof data)[number]) =>
    o.status === "pending" && o.expires_at && new Date(o.expires_at).getTime() < Date.now()
      ? "expired"
      : o.status;
  const paid = data.filter((o) => o.status === "paid");
  const total = paid.reduce((s, o) => s + Number(o.total), 0);
  const fee = paid.reduce(
    (s, o) =>
      s +
      (Number(o.total) *
        Number((o.events as { commission_pct: number } | null)?.commission_pct ?? COMMISSION_STANDARD)) /
        100,
    0,
  );

  const eventSales = [...paid.reduce((map, order) => {
    const eventId = order.event_id;
    const current = map.get(eventId) ?? {
      id: eventId,
      name: (order.events as { name: string } | null)?.name ?? "Evento sem nome",
      total: 0,
      orders: 0,
    };
    current.total += Number(order.total);
    current.orders += 1;
    map.set(eventId, current);
    return map;
  }, new Map<string, { id: string; name: string; total: number; orders: number }>()).values()]
    .sort((a, b) => b.total - a.total);
  const highestEventSales = Math.max(...eventSales.map((event) => event.total), 1);

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-primary">Desempenho financeiro</p>
          <h1 className="mt-1 text-3xl font-bold">Vendas e receitas</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Acompanhe os valores recebidos, as comissões e o desempenho financeiro de cada evento.
          </p>
        </div>
        <Badge variant="outline">{paid.length} encomendas pagas</Badge>
      </header>
      <div className="grid grid-cols-3 gap-3">
        {[
          ["Vendido", kz(total)],
          ["Comissão plataforma", kz(fee)],
          ["Para o promotor", kz(total - fee)],
        ].map(([l, v]) => (
          <div key={l} className="rounded-2xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">{l}</p>
            <p className="text-lg font-bold">{v}</p>
          </div>
        ))}
      </div>
      {!isLoading && eventSales.length > 0 && (
        <section className="rounded-2xl border bg-card p-5">
          <div className="mb-5">
            <h2 className="font-bold">Receita por evento</h2>
            <p className="text-xs text-muted-foreground">Comparação dos valores de encomendas já pagas.</p>
          </div>
          <div className="space-y-5">
            {eventSales.map((event) => (
              <div key={event.id}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{event.name}</span>
                  <span className="text-right text-sm font-bold tabular-nums">{kz(event.total)} <span className="font-normal text-muted-foreground">· {event.orders} encomendas</span></span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full rounded-full bg-primary" style={{ width: Math.max(3, event.total / highestEventSales * 100) + "%" }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      {isLoading ? (
        <p className="text-muted-foreground">A carregar…</p>
      ) : data.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-12 text-center text-muted-foreground">
          Ainda não há encomendas.
        </div>
      ) : (
        <div className="rounded-2xl border bg-card divide-y">
          {data.map((o) => {
            const eff = effectiveStatus(o);
            return (
            <div key={o.id} className="p-4 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[200px]">
                <p className="font-semibold">
                  {o.buyer_name} · {kz(Number(o.total))}
                </p>
                <p className="text-xs text-muted-foreground">
                  {(o.events as { name: string } | null)?.name} · {methodLabel(o.payment_method)} ·
                  Entrega: {deliveryLabel(o.delivery_channel)} · {o.buyer_phone}
                  {o.buyer_email ? ` · ${o.buyer_email}` : ""} ·{" "}
                  {new Date(o.created_at).toLocaleString("pt-PT")}
                </p>
                {o.payment_reference && (
                  <p className="text-xs">Comprovativo: {o.payment_reference}</p>
                )}
                {eff === "pending" && o.expires_at && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    Expira {new Date(o.expires_at).toLocaleString("pt-AO")}
                  </p>
                )}
              </div>
              <Badge variant={eff === "paid" ? "default" : "secondary"}>
                {STATUS_LABEL[eff] ?? eff}
              </Badge>
              {o.delivery_channel === "email" && o.status === "paid" && (
                <Badge variant={o.email_tickets.length > 0 && o.email_tickets.every((ticket) => ticket.email_delivery_status === "sent") ? "default" : "secondary"}>
                  {o.email_tickets.length > 0 && o.email_tickets.every((ticket) => ticket.email_delivery_status === "sent")
                    ? "E-mail enviado"
                    : o.email_tickets.some((ticket) => ticket.email_delivery_status === "failed")
                      ? "E-mail falhou"
                      : "A enviar por e-mail"}
                </Badge>
              )}
              {o.delivery_channel === "email" && o.status === "paid" && o.email_tickets.some((ticket) => ticket.email_delivery_status === "failed") && o.buyer_email && (
                <Button size="sm" variant="secondary" onClick={() => void retryEmail(o)}>
                  Tentar e-mail novamente
                </Button>
              )}
              {eff === "pending" && (
                <div className="flex gap-1">
                  <Button size="sm" onClick={() => confirm(o.id)}>
                    Confirmar pagamento
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => cancel(o.id)}>
                    Cancelar
                  </Button>
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
