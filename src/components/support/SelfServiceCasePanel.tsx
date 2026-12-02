import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type CaseType = "customer_order" | "promoter_application";
type CaseRow = { id: string; subject: string; description: string; status: string; created_at: string; updated_at: string };
type MessageRow = { id: string; case_id: string; sender_id: string; body: string; created_at: string };

const statusLabels: Record<string, string> = {
  open: "Aberto",
  in_progress: "Em tratamento",
  waiting_customer: "À espera da sua resposta",
  waiting_internal: "Em análise pela equipa",
  resolved: "Resolvido",
  closed: "Fechado",
};

export function SelfServiceCasePanel({
  caseType,
  referenceId,
}: {
  caseType: CaseType;
  referenceId: string;
}) {
  const { session } = useAuth();
  const qc = useQueryClient();
  const db = supabase as any;
  const [expanded, setExpanded] = useState(false);
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const ownerColumn = caseType === "customer_order" ? "order_id" : "application_id";

  const casesQuery = useQuery({
    queryKey: ["my-support-cases", caseType, referenceId, session?.user.id],
    enabled: Boolean(session?.user.id && expanded),
    queryFn: async () => {
      const { data, error } = await db
        .from("support_cases")
        .select("id,subject,description,status,created_at,updated_at")
        .eq(ownerColumn, referenceId)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as CaseRow[];
    },
  });
  const caseIds = (casesQuery.data ?? []).map((item) => item.id);
  const messagesQuery = useQuery({
    queryKey: ["my-support-case-messages", caseIds],
    enabled: Boolean(session?.user.id && expanded && caseIds.length),
    queryFn: async () => {
      const { data, error } = await db
        .from("support_case_messages")
        .select("id,case_id,sender_id,body,created_at")
        .in("case_id", caseIds)
        .eq("visibility", "public")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as MessageRow[];
    },
  });

  const openCase = async () => {
    if (!session?.user.id) return toast.error("Entre na sua conta para contactar o apoio.");
    if (subject.trim().length < 3 || !description.trim()) return toast.error("Indique um assunto e descreva a situação.");
    setBusy(true);
    const payload = {
      case_type: caseType,
      subject: subject.trim(),
      description: description.trim(),
      created_by: session.user.id,
      ...(caseType === "customer_order"
        ? { customer_user_id: session.user.id, order_id: referenceId }
        : { promoter_user_id: session.user.id, application_id: referenceId }),
    };
    const { error } = await db.from("support_cases").insert(payload);
    setBusy(false);
    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") {
        return toast.error("O canal de atendimento ainda está a ser activado neste ambiente. As suas informações não foram perdidas.");
      }
      return toast.error(error.message);
    }
    setSubject("");
    setDescription("");
    await qc.invalidateQueries({ queryKey: ["my-support-cases", caseType, referenceId] });
    toast.success("O seu pedido foi enviado à equipa MY Tickets.");
  };

  const sendMessage = async (caseId: string) => {
    if (!session?.user.id) return;
    const body = (drafts[caseId] ?? "").trim();
    if (!body) return;
    const { error } = await db.from("support_case_messages").insert({
      case_id: caseId,
      sender_id: session.user.id,
      body,
      visibility: "public",
    });
    if (error) return toast.error(error.message);
    setDrafts((current) => ({ ...current, [caseId]: "" }));
    await qc.invalidateQueries({ queryKey: ["my-support-case-messages"] });
    toast.success("Mensagem enviada.");
  };

  const unavailable = casesQuery.error as (Error & { code?: string }) | null;
  const tableMissing = unavailable?.code === "42P01" || unavailable?.code === "PGRST205";

  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">Apoio MY Tickets</h3>
          <p className="text-xs text-muted-foreground">
            {caseType === "customer_order"
              ? "Peça ajuda sobre esta encomenda e acompanhe a resposta."
              : "Abra um pedido relacionado com a sua candidatura e acompanhe a resposta."}
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Fechar apoio" : "Ver / pedir apoio"}
        </Button>
      </div>

      {expanded && (
        <div className="mt-4 space-y-4">
          {!session ? (
            <p className="text-sm text-muted-foreground">Entre na sua conta para abrir e acompanhar pedidos de apoio.</p>
          ) : (
            <>
              <div className="space-y-2 rounded-lg bg-muted/40 p-3">
                <p className="text-sm font-medium">Novo pedido</p>
                <Input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={180} placeholder="Assunto do pedido" aria-label="Assunto do pedido de apoio" />
                <Textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={5000} rows={3} placeholder="Explique como podemos ajudar…" aria-label="Descrição do pedido de apoio" />
                <Button type="button" size="sm" disabled={busy || subject.trim().length < 3 || !description.trim()} onClick={() => void openCase()}>
                  {busy ? "A enviar…" : "Enviar pedido"}
                </Button>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-semibold">Os seus pedidos anteriores</h4>
                {casesQuery.isLoading ? (
                  <p className="text-xs text-muted-foreground">A carregar pedidos…</p>
                ) : tableMissing ? (
                  <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">O atendimento directo ficará disponível assim que o módulo de apoio for activado neste ambiente.</p>
                ) : casesQuery.error ? (
                  <p role="alert" className="text-xs text-destructive">Não foi possível consultar os pedidos: {unavailable?.message}</p>
                ) : (casesQuery.data ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground">Ainda não abriu pedidos de apoio para este registo.</p>
                ) : (
                  (casesQuery.data ?? []).map((item) => {
                    const messages = (messagesQuery.data ?? []).filter((message) => message.case_id === item.id);
                    return (
                      <article key={item.id} className="space-y-3 rounded-lg border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div><p className="text-sm font-semibold">{item.subject}</p><p className="text-[11px] text-muted-foreground">Aberto em {new Date(item.created_at).toLocaleString("pt-AO")}</p></div>
                          <Badge variant={item.status === "resolved" || item.status === "closed" ? "default" : "secondary"}>{statusLabels[item.status] ?? item.status}</Badge>
                        </div>
                        <p className="whitespace-pre-wrap text-sm">{item.description}</p>
                        <div className="space-y-2 border-t pt-3">
                          {messages.map((message) => (
                            <div key={message.id} className={message.sender_id === session.user.id ? "ml-5 rounded-lg bg-primary/10 p-2" : "mr-5 rounded-lg bg-muted p-2"}>
                              <p className="mb-1 text-[10px] text-muted-foreground">{message.sender_id === session.user.id ? "Você" : "Equipa MY Tickets"} · {new Date(message.created_at).toLocaleString("pt-AO")}</p>
                              <p className="whitespace-pre-wrap text-sm">{message.body}</p>
                            </div>
                          ))}
                          <Textarea value={drafts[item.id] ?? ""} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))} rows={2} maxLength={5000} placeholder="Responder à equipa MY Tickets…" />
                          <Button type="button" size="sm" variant="outline" disabled={!(drafts[item.id] ?? "").trim()} onClick={() => void sendMessage(item.id)}>Enviar resposta</Button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
