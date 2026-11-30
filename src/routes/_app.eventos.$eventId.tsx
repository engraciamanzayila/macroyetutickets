import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Copy, Download, PenTool, Printer, Share2, Trash2 } from "lucide-react";
import { PrintDialog } from "@/components/event/PrintDialog";
import { EventFlyersPanel } from "@/components/event/EventFlyersPanel";
import { supabase } from "@/integrations/supabase/client";
import {
  artUrl,
  ensureTickets,
  fetchAllTickets,
  generate,
  type Group,
  type OutputFormat,
} from "@/lib/generate";
import { UploadPanel } from "@/components/event/UploadPanel";
import { TicketsPanel } from "@/components/event/TicketsPanel";
import { ReportPanel } from "@/components/event/ReportPanel";
import { SharesPanel } from "@/components/event/SharesPanel";
import { AdminDispatchPanel } from "@/components/event/AdminDispatchPanel";
import { TablesPanel } from "@/components/event/TablesPanel";
import { TableIdCardsPanel } from "@/components/event/TableIdCardsPanel";
import { FreeTransitPanel } from "@/components/event/FreeTransitPanel";
import { PrintHistoryPanel } from "@/components/event/PrintHistoryPanel";
import { CredentialingPanel } from "@/components/event/CredentialingPanel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ContractPanel } from "@/components/event/ContractPanel";
import { EventAssignmentPanel } from "@/components/event/EventAssignmentPanel";
import { EventPublicationPanel } from "@/components/event/EventPublicationPanel";
import { EventDetailsPanel } from "@/components/event/EventDetailsPanel";
import { ReplaceTicketGroupsButton } from "@/components/event/ReplaceTicketGroupsButton";
import { useAuth } from "@/lib/auth";
import { APPROVAL_LABEL } from "@/lib/company";
import { kz } from "@/lib/payments";
import { createStandardTicketArt, STANDARD_TICKET_LAYOUT } from "@/lib/render";

export const Route = createFileRoute("/_app/eventos/$eventId")({
  head: () => ({
    meta: [
      { title: "Evento — MY Tickets" },
      { name: "description", content: "Grupos de ingressos, geração e relatórios do evento." },
      { property: "og:title", content: "Evento — MY Tickets" },
      {
        property: "og:description",
        content: "Grupos de ingressos, geração e relatórios do evento.",
      },
    ],
  }),
  component: EventPage,
});

function Thumb({ path }: { path: string | null }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (path) artUrl(path).then(setUrl);
  }, [path]);
  return (
    <div className="h-16 w-24 rounded-md checker grid place-items-center overflow-hidden shrink-0">
      {url && <img src={url} alt="" className="max-h-full max-w-full object-contain" />}
    </div>
  );
}

function EventPage() {
  const { eventId } = Route.useParams();
  const { isAdmin, isSuperAdmin, isPromoter, session } = useAuth();
  const qc = useQueryClient();
  const { data: event } = useQuery({
    queryKey: ["event", eventId],
    queryFn: async () =>
      (await supabase.from("events").select("*").eq("id", eventId).single()).data,
  });
  const { data: groups = [] } = useQuery({
    queryKey: ["groups", eventId],
    queryFn: async () => {
      const { data } = await supabase
        .from("ticket_groups")
        .select("*, tickets(count)")
        .eq("event_id", eventId)
        .order("created_at");
      return (data ?? []) as unknown as (Group & {
        tickets: { count: number }[];
        source_filename: string | null;
      })[];
    },
  });
  const { data: ticketDistribution = {} } = useQuery({
    queryKey: ["ticket-distribution", eventId],
    queryFn: async () => {
      const tickets = await fetchAllTickets({ event_id: eventId });
      return tickets.reduce<
        Record<string, { free: number; distributed: number; printed: number; sending: number }>
      >((counts, ticket) => {
        const current = counts[ticket.group_id] ?? {
          free: 0,
          distributed: 0,
          printed: 0,
          sending: 0,
        };
        if (ticket.printed_at) current.printed++;
        else if (ticket.sent_at || ticket.share_id || ticket.email_delivery_status === "sent")
          current.distributed++;
        else if (ticket.email_delivery_status === "sending") current.sending++;
        else if (ticket.status === "valid") current.free++;
        counts[ticket.group_id] = current;
        return counts;
      }, {});
    },
  });
  const activeGroups = useMemo(() => groups.filter((group) => !group.archived_at), [groups]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [genOpen, setGenOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [additionalGroupId, setAdditionalGroupId] = useState("");
  const [additionalQuantity, setAdditionalQuantity] = useState("1");
  const [addingTickets, setAddingTickets] = useState(false);
  const [creatingStandardArt, setCreatingStandardArt] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [preparingShare, setPreparingShare] = useState(false);
  const [formats, setFormats] = useState<OutputFormat[]>(["pdf"]);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(
    null,
  );
  const selectedGroupIds = useMemo(
    () => activeGroups.filter((group) => selected.has(group.id)).map((group) => group.id),
    [activeGroups, selected],
  );

  const refresh = () => qc.invalidateQueries({ queryKey: ["groups", eventId] });

  const createStandardArtForGroup = async (group: Group) => {
    if (!event?.cover_url) return toast.error("Carrega primeiro a arte oficial em Flyers para divulgação → Capa principal do evento / loja.");
    if (group.art_path) return toast.error("Este grupo já tem uma arte associada.");
    if (!confirm(`Criar o modelo padrão MY Tickets para "${group.name}"? A arte oficial ficará num painel próprio e o QR terá uma área branca separada.`)) return;
    setCreatingStandardArt(group.id);
    let path: string | null = null;
    try {
      const art = await createStandardTicketArt({
        eventName: event.name,
        eventDate: event.event_date,
        eventTime: event.event_time,
        venue: event.venue,
        city: event.city,
        category: event.category,
        coverUrl: event.cover_url,
        groupName: group.name,
        ticketType: group.ticket_type,
        price: Number(group.price ?? 0),
      });
      path = `${eventId}/standard-${group.id}-${crypto.randomUUID()}.png`;
      const { error: uploadError } = await supabase.storage.from("arts").upload(path, art, { contentType: "image/png", upsert: false });
      if (uploadError) throw uploadError;
      const { error } = await supabase.from("ticket_groups").update({
        art_path: path, art_width: 900, art_height: 1600,
        width_cm: 9, height_cm: 16, layout: STANDARD_TICKET_LAYOUT as never,
      }).eq("id", group.id).eq("event_id", eventId);
      if (error) throw error;
      toast.success(`Modelo padrão criado para "${group.name}". Abre agora o Editor para posicionar o QR.`);
      await qc.invalidateQueries({ queryKey: ["groups", eventId] });
      await qc.invalidateQueries({ queryKey: ["group", group.id] });
    } catch (error) {
      if (path) await supabase.storage.from("arts").remove([path]);
      toast.error("Não foi possível criar o modelo padrão: " + (error as Error).message);
    } finally {
      setCreatingStandardArt(null);
    }
  };

  const updateGroup = async (id: string, patch: Partial<Group>) => {
    const { error } = await supabase
      .from("ticket_groups")
      .update(patch as never)
      .eq("id", id);
    if (error) toast.error(error.message);
    refresh();
  };
  const deleteGroup = async (g: Group) => {
    if (!confirm(`Apagar o grupo "${g.name}" e todos os seus ingressos?`)) return;
    await supabase.from("ticket_groups").delete().eq("id", g.id);
    if (g.art_path) await supabase.storage.from("arts").remove([g.art_path]);
    refresh();
  };
  const copyLayoutToSameSize = async (g: Group) => {
    if (!g.layout) return toast.error("Este grupo ainda não tem QR posicionado.");
    const targets = activeGroups.filter(
      (x) =>
        x.id !== g.id &&
        x.art_width &&
        g.art_width &&
        Math.abs(x.art_width / (x.art_height ?? 1) - g.art_width / (g.art_height ?? 1)) < 0.01,
    );
    for (const t of targets)
      await supabase
        .from("ticket_groups")
        .update({ layout: g.layout as never })
        .eq("id", t.id);
    toast.success(`Posição aplicada a ${targets.length} grupo(s) com o mesmo formato`);
    refresh();
  };

  const runGenerate = async () => {
    const chosen = activeGroups.filter((g) => selected.has(g.id));
    const noLayout = chosen.filter((g) => !g.layout);
    if (noLayout.length)
      return toast.error(`Posicione o QR primeiro em: ${noLayout.map((g) => g.name).join(", ")}`);
    try {
      setProgress({ done: 0, total: 1, label: "A iniciar…" });
      const n = await generate(
        chosen,
        formats,
        `${event?.name ?? "evento"}${chosen.length === 1 ? "_" + chosen[0].name : ""}`,
        (done, total, label) => setProgress({ done, total, label }),
      );
      toast.success(`${n} ingressos gerados`);
      setGenOpen(false);
      refresh();
      qc.invalidateQueries({ queryKey: ["tickets", eventId] });
      qc.invalidateQueries({ queryKey: ["ticket-distribution", eventId] });
    } catch (e) {
      console.error(e);
      toast.error("Falha ao gerar: " + (e as Error).message);
    } finally {
      setProgress(null);
    }
  };

  const generateGroupTickets = async (g: Group) => {
    if (!g.layout) return toast.error(`Posicione o QR do grupo "${g.name}" antes de gerar.`);
    try {
      const n = await ensureTickets(g);
      toast.success(`${n.length} ingressos criados para ${g.name}`);
      refresh();
      qc.invalidateQueries({ queryKey: ["tickets", eventId] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const prepareSelectedGroupsForSharing = async () => {
    const chosen = activeGroups.filter((group) => selected.has(group.id));
    if (!chosen.length) return toast.error("Selecione pelo menos um grupo");
    const invalidGroups = chosen.filter((group) => !group.layout || !group.art_path);
    if (invalidGroups.length) {
      return toast.error(
        `Configure a arte e posicione o QR primeiro em: ${invalidGroups.map((group) => group.name).join(", ")}`,
      );
    }

    setPreparingShare(true);
    try {
      for (const group of chosen) await ensureTickets(group);
      await qc.invalidateQueries({ queryKey: ["admin-dispatch", eventId] });
      await qc.invalidateQueries({ queryKey: ["ticket-distribution", eventId] });
      setShareOpen(true);
    } catch (error) {
      toast.error(`Não foi possível preparar os ingressos: ${(error as Error).message}`);
    } finally {
      setPreparingShare(false);
    }
  };

  const addAdditionalTickets = async () => {
    const group = activeGroups.find((item) => item.id === additionalGroupId);
    const amount = Number(additionalQuantity);
    if (!isAdmin)
      return toast.error("Só a administração pode aumentar a quantidade de um grupo já gerado.");
    if (!group || !Number.isSafeInteger(amount) || amount < 1 || amount > 10000) {
      return toast.error("Indique uma quantidade inteira entre 1 e 10 000.");
    }
    if (!group.layout)
      return toast.error(`Posicione o QR do grupo "${group.name}" antes de gerar.`);
    setAddingTickets(true);
    let quantityUpdated = false;
    let targetQuantity = group.quantity;
    try {
      const currentTickets = await fetchAllTickets({ group_id: group.id });
      const currentTotal = Math.max(group.quantity, currentTickets.length);
      targetQuantity = currentTotal + amount;
      if (!Number.isSafeInteger(targetQuantity)) {
        throw new Error("A quantidade total de ingressos excede o limite permitido.");
      }
      const { error } = await supabase
        .from("ticket_groups")
        .update({ quantity: targetQuantity })
        .eq("id", group.id)
        .eq("event_id", eventId);
      if (error) throw error;
      quantityUpdated = true;
      const tickets = await ensureTickets({ ...group, quantity: targetQuantity });
      toast.success(
        `${tickets.length - currentTickets.length} ingresso(s) criado(s); ${tickets.length} no total para ${group.name}`,
      );
      setAdditionalGroupId("");
      setAdditionalQuantity("1");
    } catch (error) {
      if (quantityUpdated) setAdditionalGroupId("");
      toast.error(
        quantityUpdated
          ? `A quantidade foi aumentada para ${targetQuantity}, mas a criação de todos os códigos falhou: ${(error as Error).message}. Pode terminar a geração pela distribuição direta.`
          : `Não foi possível aumentar a quantidade: ${(error as Error).message}`,
      );
    } finally {
      setAddingTickets(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["groups", eventId] }),
        qc.invalidateQueries({ queryKey: ["tickets", eventId] }),
        qc.invalidateQueries({ queryKey: ["table-tickets", eventId] }),
        qc.invalidateQueries({ queryKey: ["ticket-distribution", eventId] }),
        qc.invalidateQueries({ queryKey: ["admin-dispatch", eventId] }),
      ]);
    }
  };
  const totalPlanned = activeGroups.reduce((s, g) => s + g.quantity, 0);
  const additionalGroup = activeGroups.find((group) => group.id === additionalGroupId);

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/eventos"
          className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          <ArrowLeft className="h-4 w-4" /> Eventos
        </Link>
        <h1 className="text-3xl font-bold mt-2">{event?.name}</h1>
        <p className="text-muted-foreground text-sm">
          {activeGroups.length} grupos · {totalPlanned} ingressos planeados
          {event && (
            <>
              {" "}
              ·{" "}
              <Badge variant="secondary">
                {APPROVAL_LABEL[event.approval_status] ?? event.approval_status}
              </Badge>
            </>
          )}
        </p>
      </div>

      <Tabs defaultValue="grupos">
        <TabsList className="max-w-full overflow-x-auto justify-start">
          {(isAdmin || isPromoter) && <TabsTrigger value="dados">Dados do evento</TabsTrigger>}
          <TabsTrigger value="grupos">Grupos & geração</TabsTrigger>
          <TabsTrigger value="livre-transito">Livre-trânsito</TabsTrigger>
          {activeGroups.some((g) => g.ticket_type.toUpperCase().includes("MESA")) && (
            <TabsTrigger value="mesas">Mesas</TabsTrigger>
          )}
          {activeGroups.some((g) =>
            g.ticket_type.toUpperCase().includes("MESA") ||
            g.ticket_type.toUpperCase().includes("BOX") ||
            g.name.toUpperCase().includes("MESA") ||
            g.name.toUpperCase().includes("BOX") ||
            Number(g.price ?? 0) === 1_000_000
          ) && <TabsTrigger value="cartoes-id">Cartões ID de mesa</TabsTrigger>}
          <TabsTrigger value="ingressos">Ingressos</TabsTrigger>
          <TabsTrigger value="credenciamento">Credenciamento</TabsTrigger>
          <TabsTrigger value="impressoes">Impressões</TabsTrigger>
          <TabsTrigger value="relatorio">Relatório</TabsTrigger>
          <TabsTrigger value="partilha">Partilha</TabsTrigger>
          <TabsTrigger value="contrato">Contrato & aprovação</TabsTrigger>
          {isAdmin && <TabsTrigger value="publicacao">Publicação na loja</TabsTrigger>}
          {isAdmin && <TabsTrigger value="responsavel">Responsável</TabsTrigger>}
        </TabsList>
        {(isAdmin || isPromoter) && event && (
          <TabsContent value="dados" className="mt-6">
            <EventDetailsPanel event={event} canEdit={isAdmin || (isPromoter && event.owner_id === session?.user.id)} />
          </TabsContent>
        )}
        <TabsContent value="livre-transito" className="mt-6">
          <FreeTransitPanel eventId={eventId} eventName={event?.name ?? "Evento"} eventCoverUrl={event?.cover_url ?? null} />
        </TabsContent>
        <TabsContent value="cartoes-id" className="mt-6">
          <TableIdCardsPanel eventId={eventId} eventName={event?.name ?? "Evento"} groups={activeGroups} />
        </TabsContent>

        <TabsContent value="credenciamento" className="mt-6">
          <CredentialingPanel eventId={eventId} eventName={event?.name ?? "Evento"} />
        </TabsContent>

        <TabsContent value="responsavel" className="mt-6">
          {isAdmin && event && <EventAssignmentPanel eventId={eventId} ownerId={event.owner_id} createdBy={event.created_by} assignedAt={event.promoter_assigned_at} />}
        </TabsContent>

        <TabsContent value="contrato" className="mt-6">
          {event && <ContractPanel event={event} />}
        </TabsContent>
        {isAdmin && event && (
          <TabsContent value="publicacao" className="mt-6">
            <EventPublicationPanel event={{ id: event.id, name: event.name, slug: event.slug, approval_status: event.approval_status, published: event.published, owner_id: event.owner_id }} />
          </TabsContent>
        )}

        <TabsContent value="grupos" className="space-y-6 mt-6">
          <EventFlyersPanel eventId={eventId} />
          <UploadPanel eventId={eventId} event={event} onDone={refresh} />
          {isAdmin && event?.id === "b0f2ce95-3b5c-4d7c-8e0f-837c618ddc76" && activeGroups.length === 2 && (
            <ReplaceTicketGroupsButton
              eventId={eventId}
              event={{ id: event.id, name: event.name, event_date: event.event_date, event_time: event.event_time, venue: event.venue, city: event.city, category: event.category, cover_url: event.cover_url }}
              groups={activeGroups}
              onDone={refresh}
            />
          )}

          {activeGroups.length > 0 && (
            <div className="rounded-2xl border bg-card">
              <div className="flex flex-wrap items-center gap-3 justify-between p-4 border-b">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={selected.size === activeGroups.length}
                    onCheckedChange={(v) =>
                      setSelected(v ? new Set(activeGroups.map((g) => g.id)) : new Set())
                    }
                  />
                  Selecionar todos
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setPrintOpen(true)}>
                    <Printer className="h-4 w-4" /> Exportar para impressão
                  </Button>
                  <Button disabled={!selected.size} onClick={() => setGenOpen(true)}>
                    <Download className="h-4 w-4" /> Baixar digitais ({selected.size})
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!selected.size || preparingShare}
                    onClick={() => void prepareSelectedGroupsForSharing()}
                  >
                    <Share2 className="h-4 w-4" />{" "}
                    {preparingShare ? "A preparar…" : `Partilhar selecionados (${selected.size})`}
                  </Button>
                </div>
              </div>
              <div className="divide-y">
                {activeGroups.map((g) => {
                  const made = g.tickets[0]?.count ?? 0;
                  return (
                    <div key={g.id} className="p-4 flex flex-wrap items-center gap-4">
                      <Checkbox
                        checked={selected.has(g.id)}
                        onCheckedChange={(v) => {
                          const s = new Set(selected);
                          if (v) s.add(g.id);
                          else s.delete(g.id);
                          setSelected(s);
                        }}
                      />
                      <Thumb path={g.art_path} />
                      <div className="flex-1 min-w-[200px] space-y-1">
                        <Input
                          defaultValue={g.name}
                          disabled={made > 0 && !isAdmin}
                          aria-label={`Nome do grupo ${g.name}`}
                          onBlur={(e) => {
                            const name = e.target.value.trim();
                            if (name && name !== g.name) updateGroup(g.id, { name });
                            else if (!name) e.target.value = g.name;
                          }}
                          className="h-8 font-semibold"
                        />
                        {isAdmin && <label className="flex items-center gap-2 text-xs text-muted-foreground">Válido em <Input type="date" value={g.valid_on ?? ""} onChange={(e) => updateGroup(g.id, { valid_on: e.target.value || null })} className="h-7 w-40 text-xs" aria-label={`Data de validade do grupo ${g.name}`} /></label>}
                        <div className="flex flex-wrap gap-2 items-center text-xs text-muted-foreground">
                          {made > 0 && !isAdmin ? (
                            <Badge
                              variant="secondary"
                              title="O tipo fica bloqueado para utilizadores sem administração após a geração."
                            >
                              🔒 {g.ticket_type}
                            </Badge>
                          ) : (
                            <select
                              value={g.ticket_type}
                              onChange={(e) => {
                                let v = e.target.value;
                                if (v === "__outro") {
                                  v = prompt("Novo tipo de ingresso:")?.trim() ?? "";
                                  if (!v) return;
                                }
                                updateGroup(g.id, { ticket_type: v });
                              }}
                              className="h-7 rounded-md border bg-background px-2 text-xs text-foreground"
                            >
                              {Array.from(
                                new Set([
                                  "Normal",
                                  "VIP",
                                  "VIP em pé",
                                  "Mesa",
                                  "Convite",
                                  "Staff",
                                  g.ticket_type,
                                ]),
                              ).map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                              <option value="__outro">Outro…</option>
                            </select>
                          )}
                          {isAdmin ? (
                            <Input
                              defaultValue={g.recipient ?? ""}
                              aria-label={`Destinatário de ${g.name}`}
                              placeholder="Destinatário"
                              onBlur={(e) => {
                                const recipient = e.target.value.trim();
                                if (recipient !== (g.recipient ?? ""))
                                  updateGroup(g.id, { recipient: recipient || null });
                              }}
                              className="h-7 w-40 text-xs"
                            />
                          ) : g.recipient ? (
                            <span>→ {g.recipient}</span>
                          ) : null}
                          {g.price != null && g.price > 0 && <span>{kz(g.price)}</span>}
                          {g.width_cm && (
                            <span>
                              {g.width_cm}×{g.height_cm} cm
                            </span>
                          )}
                          <span className="font-medium text-foreground">
                            {ticketDistribution[g.id]?.free ?? 0} mesa(s) disponível(is)
                          </span>
                          <span>{ticketDistribution[g.id]?.distributed ?? 0} distribuída(s)</span>
                          <span>{ticketDistribution[g.id]?.printed ?? 0} impressa(s)</span>
                          {(ticketDistribution[g.id]?.sending ?? 0) > 0 ? (
                            <span>{ticketDistribution[g.id]?.sending} em envio</span>
                          ) : null}
                          <span title="Total de códigos já criados">
                            {made} código(s) criados no total
                          </span>
                          {!g.layout && <span className="text-warning">QR por posicionar</span>}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 pt-2">
                          <label className="flex items-center gap-2 text-xs">
                            <Checkbox
                              checked={!!g.for_sale}
                              onCheckedChange={(value) => updateGroup(g.id, { for_sale: !!value })}
                            />
                            À venda na loja pública
                          </label>
                          <Input
                            type="number"
                            min={0}
                            step={1}
                            aria-label={`Preço por ingresso de ${g.name} em Kz`}
                            defaultValue={g.price ?? 0}
                            onBlur={(e) => {
                              const price = Number(e.target.value);
                              if (Number.isFinite(price) && price >= 0 && price !== (g.price ?? 0))
                                updateGroup(g.id, { price });
                            }}
                            className="h-8 w-32"
                            placeholder="Preço Kz"
                          />
                          <span className="text-xs text-muted-foreground">Kz / ingresso</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">Qtd</span>
                        <Input
                          type="number"
                          disabled={made > 0}
                          title={
                            made > 0
                              ? "Quantidade bloqueada depois da geração. Use “Gerar novos ingressos” para acrescentar."
                              : undefined
                          }
                          min={made || 1}
                          defaultValue={g.quantity}
                          className="h-8 w-24"
                          onBlur={(e) => {
                            const q = parseInt(e.target.value);
                            if (made === 0 && q && q !== g.quantity)
                              updateGroup(g.id, { quantity: Math.max(q, made) });
                          }}
                        />
                      </div>
                      <div className="flex gap-1 flex-wrap">
                        {made > 0 && isAdmin && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={addingTickets}
                            onClick={() => {
                              setAdditionalGroupId(g.id);
                              setAdditionalQuantity("1");
                            }}
                          >
                            Gerar novos ingressos
                          </Button>
                        )}
                        {made === 0 && !g.art_path && (
                          <div className="flex flex-col gap-1">
                            <Button size="sm" variant="outline" disabled={!event?.cover_url || creatingStandardArt === g.id} title={!event?.cover_url ? "Carrega primeiro a capa principal do evento." : undefined} onClick={() => void createStandardArtForGroup(g)}>
                              {creatingStandardArt === g.id ? "A criar arte…" : "Criar modelo padrão"}
                            </Button>
                            {!event?.cover_url && <span className="max-w-48 text-[11px] text-muted-foreground">Carrega primeiro a capa oficial do evento.</span>}
                          </div>
                        )}
                        {made === 0 && g.art_path && (
                          <Button asChild variant="secondary" size="sm">
                            <Link to="/editor/$groupId" params={{ groupId: g.id }}>
                              <PenTool className="h-4 w-4" /> Editor
                            </Link>
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Aplicar posição do QR aos grupos com o mesmo formato"
                          onClick={() => copyLayoutToSameSize(g)}
                        >
                          <Copy className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => deleteGroup(g)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </TabsContent>

        {activeGroups.some((g) => g.ticket_type.toUpperCase().includes("MESA")) && (
          <TabsContent value="mesas" className="mt-6">
            <TablesPanel eventId={eventId} eventName={event?.name ?? "Evento"} groups={activeGroups} />
          </TabsContent>
        )}
        <TabsContent value="ingressos" className="mt-6">
          <TicketsPanel eventId={eventId} eventName={event?.name ?? "Evento"} groups={groups} />
        </TabsContent>
        <TabsContent value="impressoes" className="mt-6">
          <PrintHistoryPanel
            eventId={eventId}
            eventName={event?.name ?? "Evento"}
            groups={groups}
          />
        </TabsContent>
        <TabsContent value="partilha" className="mt-6">
          <AdminDispatchPanel
            eventId={eventId}
            eventName={event?.name ?? "evento"}
            groups={activeGroups}
          />
          <SharesPanel eventId={eventId} groups={activeGroups} />
        </TabsContent>
        <TabsContent value="relatorio" className="mt-6">
          <ReportPanel eventId={eventId} eventName={event?.name ?? ""} groups={groups} />
        </TabsContent>
      </Tabs>

      <PrintDialog
        open={printOpen}
        onOpenChange={setPrintOpen}
        eventId={eventId}
        eventName={event?.name ?? "evento"}
        groups={activeGroups}
        initialGroupIds={selectedGroupIds}
        isSuperAdmin={isSuperAdmin}
        onDone={() => {
          setSelected(new Set());
          refresh();
          qc.invalidateQueries({ queryKey: ["tickets", eventId] });
          qc.invalidateQueries({ queryKey: ["ticket-distribution", eventId] });
        }}
      />

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Partilhar ingressos dos grupos selecionados</DialogTitle>
          </DialogHeader>
          <AdminDispatchPanel
            eventId={eventId}
            eventName={event?.name ?? "evento"}
            groups={activeGroups.filter((group) => selected.has(group.id))}
          />
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!additionalGroupId}
        onOpenChange={(open) => {
          if (!open && !addingTickets) {
            setAdditionalGroupId("");
            setAdditionalQuantity("1");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gerar novos ingressos</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Grupo: <strong>{additionalGroup?.name}</strong>. Existem{" "}
            {Math.max(additionalGroup?.quantity ?? 0, additionalGroup?.tickets[0]?.count ?? 0)}{" "}
            ingressos no total. Indique quantos quer acrescentar; o total será aumentado e os novos
            códigos ficarão disponíveis para partilha e distribuição.
          </p>
          <label className="space-y-2 text-sm font-medium">
            Quantidade adicional
            <Input
              type="number"
              min={1}
              max={10000}
              step={1}
              value={additionalQuantity}
              disabled={addingTickets}
              onChange={(event) => setAdditionalQuantity(event.target.value)}
              autoFocus
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setAdditionalGroupId("")}
              disabled={addingTickets}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => void addAdditionalTickets()}
              disabled={addingTickets || !additionalGroup || Number(additionalQuantity) < 1}
            >
              {addingTickets
                ? "A gerar…"
                : `Gerar ${Number(additionalQuantity) || 0} novos ingressos`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={genOpen} onOpenChange={(o) => !progress && setGenOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gerar ingressos</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Códigos já criados são reaproveitados — só criamos os que faltam para chegar à
            quantidade. Ingressos anulados ou já enviados para impressão não são incluídos. Cada
            ficheiro digital inclui evento, grupo, referência e titular no nome; várias entradas são
            entregues num ZIP.
          </p>
          <div className="space-y-3">
            {(
              [
                [
                  "pdf",
                  "PDF por ingresso",
                  "Ficheiros PDF individuais, identificados por referência e titular",
                ],
                ["jpeg", "JPEG", "Uma imagem JPG por ingresso"],
                ["png", "PNG", "Uma imagem PNG por ingresso"],
                ["tiff", "TIFF", "Uma imagem TIFF por ingresso"],
                [
                  "a4",
                  "Folha A4 para impressão (PDF)",
                  "Gera também uma folha A4 paginada para a gráfica",
                ],
              ] as const
            ).map(([v, t, d]) => (
              <label
                key={v}
                className="flex gap-3 items-start rounded-lg border p-3 cursor-pointer has-[:checked]:border-primary"
              >
                <Checkbox
                  checked={formats.includes(v)}
                  onCheckedChange={(c) =>
                    setFormats(c ? [...formats, v] : formats.filter((f) => f !== v))
                  }
                />
                <div>
                  <p className="font-medium text-sm">{t}</p>
                  <p className="text-xs text-muted-foreground">{d}</p>
                </div>
              </label>
            ))}
          </div>
          {progress && (
            <div className="space-y-2">
              <Progress value={(progress.done / Math.max(1, progress.total)) * 100} />
              <p className="text-xs text-muted-foreground">{progress.label}</p>
            </div>
          )}
          <Button onClick={runGenerate} disabled={!formats.length || !!progress}>
            {progress ? "A gerar…" : "Gerar e baixar"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
