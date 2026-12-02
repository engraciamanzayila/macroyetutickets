import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Ticket } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { StoreHeader } from "@/components/store/StoreHeader";
import { SelfServiceCasePanel } from "@/components/support/SelfServiceCasePanel";
import { Button } from "@/components/ui/button";
import { kz, STATUS_LABEL } from "@/lib/payments";

export const Route = createFileRoute("/meus-ingressos")({
  head: () => ({
    meta: [
      { title: "Os meus ingressos — MY Tickets" },
      { name: "description", content: "Consulte as suas encomendas e ingressos digitais." },
      { property: "og:title", content: "Os meus ingressos — MY Tickets" },
      { property: "og:description", content: "As suas próximas experiências." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MyTickets,
});

function MyTickets() {
  const { session } = useAuth();
  const [saved, setSaved] = useState<string[]>([]);
  useEffect(() => {
    try {
      setSaved(JSON.parse(localStorage.getItem("myt-orders") || "[]"));
    } catch {
      setSaved([]);
    }
  }, []);

  const { data: orders = [], isLoading, error } = useQuery({
    queryKey: ["my-orders", session?.user.id],
    enabled: Boolean(session),
    queryFn: async () => {
      if (!session) return [];
      const { data, error } = await supabase
        .from("orders")
        .select("id,access_token,total,status,events(name)")
        .eq("buyer_user_id", session.user.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const savedOnly = saved.filter((token) => !orders.some((order) => order.access_token === token));

  return (
    <>
      <StoreHeader />
      <main className="mx-auto max-w-3xl space-y-5 px-5 py-10">
        <header>
          <h1 className="text-3xl font-bold">Os meus ingressos</h1>
          <p className="mt-3 text-muted-foreground">As suas encomendas e próximos momentos.</p>
        </header>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">A carregar as suas encomendas…</p>
        ) : error ? (
          <p role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
            Não foi possível carregar as encomendas: {(error as Error).message}
          </p>
        ) : orders.map((order) => (
          <section key={order.id} className="space-y-3">
            <Link
              to="/encomenda/$token"
              params={{ token: order.access_token }}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-5 transition-colors hover:border-primary/50"
            >
              <div>
                <h2 className="font-bold">{order.events?.name ?? "Evento"}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{STATUS_LABEL[order.status] ?? order.status}</p>
              </div>
              <span className="font-semibold">{kz(order.total)}</span>
            </Link>
            {session && <SelfServiceCasePanel caseType="customer_order" referenceId={order.id} />}
          </section>
        ))}

        {savedOnly.map((token, index) => (
          <Button asChild key={token} variant="secondary" className="w-full justify-start">
            <Link to="/encomenda/$token" params={{ token }}>
              <Ticket className="size-4" /> Encomenda guardada neste dispositivo {index + 1}
            </Link>
          </Button>
        ))}

        {!orders.length && !savedOnly.length && !isLoading && !error && (
          <div className="my-10 border-y py-10 text-center">
            <Ticket className="mx-auto size-10 text-primary" />
            <h2 className="mt-4 text-xl font-bold">Ainda não tem ingressos</h2>
            <Button asChild className="mt-5"><Link to="/">Descobrir eventos</Link></Button>
          </div>
        )}
        {!session && <Button asChild variant="ghost"><Link to="/login">Entrar na minha conta</Link></Button>}
      </main>
    </>
  );
}
