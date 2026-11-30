import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import type { Group } from "@/lib/generate";
import { createStandardTicketArt, STANDARD_TICKET_LAYOUT } from "@/lib/render";

type EventDetails = {
  id: string;
  name: string;
  event_date: string | null;
  event_time: string | null;
  venue: string | null;
  city: string | null;
  category: string | null;
  cover_url: string | null;
};

type SourceGroup = Group & {
  archived_at?: string | null;
  source_filename?: string | null;
};

export function ReplaceTicketGroupsButton({
  eventId,
  event,
  groups,
  onDone,
}: {
  eventId: string;
  event: EventDetails;
  groups: SourceGroup[];
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);

  const replace = async () => {
    if (groups.length !== 2) {
      toast.error("A substituição está preparada para os dois grupos actuais do Fórum. Foram encontrados " + groups.length + ".");
      return;
    }
    const groupIds = groups.map((group) => group.id);
    const { data: tickets, error: ticketReadError } = await supabase
      .from("tickets")
      .select("id,order_id,status,used_at")
      .in("group_id", groupIds);
    if (ticketReadError) return toast.error("Não foi possível verificar os bilhetes antigos: " + ticketReadError.message);
    if ((tickets ?? []).some((ticket) => ticket.status === "used" || ticket.used_at)) {
      toast.error("Há bilhetes já utilizados. A substituição foi bloqueada para preservar os acessos já validados.");
      return;
    }

    const { data: orderItems, error: itemReadError } = await supabase
      .from("order_items")
      .select("order_id,group_id")
      .in("group_id", groupIds);
    if (itemReadError) return toast.error("Não foi possível verificar as encomendas: " + itemReadError.message);

    const orderIds = [...new Set([
      ...(orderItems ?? []).map((item) => item.order_id),
      ...(tickets ?? []).map((ticket) => ticket.order_id).filter((id): id is string => Boolean(id)),
    ])];
    if (orderIds.length) {
      const { data: allOrderItems, error: fullItemsError } = await supabase
        .from("order_items")
        .select("order_id,group_id")
        .in("order_id", orderIds);
      if (fullItemsError) return toast.error("Não foi possível validar os itens das encomendas: " + fullItemsError.message);
      if ((allOrderItems ?? []).some((item) => !groupIds.includes(item.group_id))) {
        toast.error("Uma encomenda inclui outros grupos além destes dois. Não a vou cancelar automaticamente.");
        return;
      }
    }

    let oldOrders: { id: string; status: string }[] = [];
    if (orderIds.length) {
      const { data, error } = await supabase.from("orders").select("id,status").in("id", orderIds);
      if (error) return toast.error("Não foi possível ler o estado das encomendas: " + error.message);
      oldOrders = data ?? [];
    }

    const validTicketIds = (tickets ?? []).filter((ticket) => ticket.status === "valid").map((ticket) => ticket.id);
    const confirmText = [
      "Vou substituir os dois grupos de ingresso pelo modelo oficial MY Tickets.ao.",
      "",
      "• Serão criados dois grupos novos, mantendo nomes, datas, quantidades e preços.",
      "• Os " + validTicketIds.length + " bilhete(s) antigo(s) serão anulados.",
      "• As " + orderIds.length + " encomenda(s) associada(s) serão canceladas.",
      "• Os grupos, bilhetes e encomendas antigos ficarão preservados no histórico; não serão apagados.",
      "",
      "Os compradores terão de efectuar uma nova inscrição. Continuar?",
    ].join("\n");
    if (!window.confirm(confirmText)) return;

    setBusy(true);
    const uploadedPaths: string[] = [];
    const newGroupIds: string[] = [];
    let ticketsVoided = false;
    let ordersCancelled = false;
    let groupsArchived = false;

    try {
      for (const group of groups) {
        const art = await createStandardTicketArt({
          eventName: event.name,
          eventDate: group.valid_on ?? event.event_date,
          eventTime: event.event_time,
          venue: event.venue,
          city: event.city,
          category: event.category,
          coverUrl: event.cover_url,
          groupName: group.name,
          ticketType: group.ticket_type,
          price: Number(group.price ?? 0),
        });
        const path = `${eventId}/official-standard-${group.id}-${crypto.randomUUID()}.png`;
        const { error: uploadError } = await supabase.storage
          .from("arts")
          .upload(path, art, { contentType: "image/png", upsert: false });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);

        const { data: created, error: insertError } = await supabase
          .from("ticket_groups")
          .insert({
            event_id: eventId,
            name: group.name,
            ticket_type: group.ticket_type,
            recipient: group.recipient,
            quantity: group.quantity,
            price: Number(group.price ?? 0),
            for_sale: group.for_sale ?? true,
            valid_on: group.valid_on ?? null,
            source_filename: "Modelo padrão MY Tickets.ao — logótipo oficial",
            art_path: path,
            art_width: 900,
            art_height: 1600,
            width_cm: 9,
            height_cm: 16,
            layout: STANDARD_TICKET_LAYOUT as never,
          })
          .select("id")
          .single();
        if (insertError) throw insertError;
        newGroupIds.push(created.id);
      }

      if (validTicketIds.length) {
        const { data: voided, error } = await supabase
          .from("tickets")
          .update({ status: "void" })
          .in("id", validTicketIds)
          .eq("status", "valid")
          .select("id");
        if (error) throw error;
        ticketsVoided = true;
        if ((voided ?? []).length !== validTicketIds.length) {
          throw new Error("O estado de alguns bilhetes mudou durante a substituição. Nenhuma alteração antiga será mantida.");
        }
      }

      if (orderIds.length) {
        const { data: cancelled, error } = await supabase
          .from("orders")
          .update({ status: "cancelled" })
          .in("id", orderIds)
          .select("id");
        if (error) throw error;
        ordersCancelled = true;
        if ((cancelled ?? []).length !== orderIds.length) throw new Error("Não foi possível cancelar todas as encomendas antigas.");
      }

      const { data: archived, error: archiveError } = await supabase
        .from("ticket_groups")
        .update({ archived_at: new Date().toISOString(), for_sale: false })
        .in("id", groupIds)
        .eq("event_id", eventId)
        .is("archived_at", null)
        .select("id");
      if (archiveError) throw archiveError;
      groupsArchived = true;
      if ((archived ?? []).length !== groups.length) throw new Error("Não foi possível arquivar os dois grupos antigos.");

      toast.success(`Substituição concluída: 2 grupos novos, ${validTicketIds.length} bilhetes antigos anulados e ${orderIds.length} encomendas canceladas. Histórico preservado.`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["groups", eventId] }),
        qc.invalidateQueries({ queryKey: ["tickets", eventId] }),
        qc.invalidateQueries({ queryKey: ["ticket-distribution", eventId] }),
        qc.invalidateQueries({ queryKey: ["orders"] }),
        qc.invalidateQueries({ queryKey: ["admin-dispatch", eventId] }),
      ]);
      onDone();
    } catch (error) {
      if (groupsArchived) {
        for (const group of groups) {
          await supabase.from("ticket_groups").update({
            archived_at: null,
            for_sale: group.for_sale ?? true,
          }).eq("id", group.id);
        }
      }
      if (ordersCancelled) {
        for (const order of oldOrders) {
          await supabase.from("orders").update({ status: order.status }).eq("id", order.id);
        }
      }
      if (ticketsVoided && validTicketIds.length) {
        await supabase.from("tickets").update({ status: "valid" }).in("id", validTicketIds).eq("status", "void");
      }
      if (newGroupIds.length) {
        await supabase.from("ticket_groups").delete().in("id", newGroupIds);
      }
      if (uploadedPaths.length) {
        await supabase.storage.from("arts").remove(uploadedPaths);
      }
      toast.error("A substituição não foi concluída: " + (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-orange-500/30 bg-orange-500/5 p-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Actualizar os dois grupos para o modelo oficial</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Recria os ingressos com os logótipos oficiais, preserva o histórico antigo e prepara os grupos novos para inscrições.
        </p>
      </div>
      <Button variant="destructive" onClick={() => void replace()} disabled={busy}>
        <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
        {busy ? "A substituir…" : "Recriar grupos"}
      </Button>
    </div>
  );
}
