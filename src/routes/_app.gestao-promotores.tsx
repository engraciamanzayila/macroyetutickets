import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_app/gestao-promotores")({
  head: () => ({ meta: [{ title: "Promotores — MY Tickets" }, { name: "description", content: "Candidaturas, actividade e levantamentos dos promotores." }] }),
  component: PromoterManagement,
});

function PromoterManagement() {
  const { session, isSuperAdmin } = useAuth();
  const qc = useQueryClient();
  const [notes, setNotes] = useState<Record<string,string>>({});
  const [replies, setReplies] = useState<Record<string,string>>({});
  const [payoutNotes, setPayoutNotes] = useState<Record<string,string>>({});
  const [references, setReferences] = useState<Record<string,string>>({});
  const applicationsQuery = useQuery({
    queryKey: ["promoter-applications"], enabled: isSuperAdmin,
    queryFn: async () => {
      const {data,error}=await (supabase as any).from("promoter_applications").select("*").order("created_at",{ascending:false});
      if(error) throw error; return data ?? [];
    },
  });
  const payoutsQuery = useQuery({
    queryKey: ["promoter-payout-requests"], enabled: isSuperAdmin,
    queryFn: async () => {
      const {data,error}=await (supabase as any).from("promoter_payout_requests").select("*").order("created_at",{ascending:false});
      if(error) throw error; return data ?? [];
    },
  });
  const messagesQuery = useQuery({
    queryKey: ["promoter-messages-admin"], enabled: isSuperAdmin,
    queryFn: async () => {
      const {data,error}=await (supabase as any).from("promoter_messages").select("id,application_id,sender_id,body,created_at").order("created_at",{ascending:true});
      if(error) throw error; return data ?? [];
    },
  });
  const applications = applicationsQuery.data ?? [];
  const payouts = payoutsQuery.data ?? [];
  const messages = messagesQuery.data ?? [];

  const reviewApplication = async (id:string, decision:string) => {
    const {error}=await (supabase as any).rpc("review_promoter_application",{
      p_application:id,p_decision:decision,p_note:notes[id]??"",
      p_admin_name:session?.user.user_metadata?.full_name??session?.user.email??"MY Tickets",
    });
    if(error) return toast.error(error.message);
    toast.success(decision==="approved"?"Promotor aprovado e acesso activado.":"Candidatura actualizada.");
    await applicationsQuery.refetch();
    await qc.invalidateQueries({queryKey:["team"]});
  };
  const reviewPayout = async (id:string, decision:string) => {
    const {error}=await (supabase as any).rpc("review_promoter_payout",{
      p_request:id,p_decision:decision,p_note:payoutNotes[id]??"",p_reference:references[id]??"",
    });
    if(error) return toast.error(error.message);
    toast.success(decision==="paid"?"Pagamento registado.":"Pedido actualizado.");
    await payoutsQuery.refetch();
  };
  const sendReply = async (applicationId:string) => {
    const body=(replies[applicationId]??"").trim();
    if(!body||!session) return;
    const {error}=await (supabase as any).from("promoter_messages").insert({application_id:applicationId,sender_id:session.user.id,body});
    if(error) return toast.error(error.message);
    setReplies(v=>({...v,[applicationId]:""}));
    await messagesQuery.refetch();
    toast.success("Mensagem enviada ao promotor.");
  };
  const openDocument = async (path:string) => {
    const {data,error}=await supabase.storage.from("promoter-documents").createSignedUrl(path,60);
    if(error) return toast.error(error.message);
    window.open(data.signedUrl,"_blank","noopener,noreferrer");
  };

  if(!isSuperAdmin) return <p className="text-muted-foreground">Esta área é exclusiva do Administrador Máximo da MY Tickets.</p>;
  const pending = applications.filter((app:any)=>app.status==="pending"||app.status==="under_review"||app.status==="changes_requested");
  const paidOut = payouts.filter((p:any)=>p.status==="paid").length;

  return (
    <div className="space-y-7">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[.16em] text-primary">Gestão comercial</p>
        <h1 className="mt-1 text-3xl font-bold">Promotores</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Área independente para candidaturas, documentos, contratos, comunicação, comissões e levantamentos dos promotores.</p>
      </header>
      <section className="grid gap-3 sm:grid-cols-3">
        {[{label:"Candidaturas",value:applications.length},{label:"Por acompanhar",value:pending.length},{label:"Levantamentos pagos",value:paidOut}].map(item=>(
          <article key={item.label} className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">{item.label}</p><p className="mt-2 text-3xl font-bold tabular-nums">{item.value.toLocaleString("pt-AO")}</p></article>
        ))}
      </section>
      {applicationsQuery.isLoading||payoutsQuery.isLoading||messagesQuery.isLoading ? <p className="text-sm text-muted-foreground">A carregar dados dos promotores…</p> : null}
      {applicationsQuery.error ? <p role="alert" className="text-sm text-destructive">{(applicationsQuery.error as Error).message}</p> : null}
      <section className="space-y-4">
        <div><h2 className="text-xl font-bold">Candidaturas e contratos</h2><p className="text-sm text-muted-foreground">Verifique os dados e documentos antes de aprovar. O acesso só é activado depois da assinatura do candidato.</p></div>
        {applications.length===0 ? <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">Ainda não existem candidaturas.</p> : applications.map((app:any)=>{
          const d=app.application_data??{};
          const thread=messages.filter((m:any)=>m.application_id===app.id);
          return <article key={app.id} className="space-y-4 rounded-2xl border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h3 className="font-bold">{d.full_name||d.company_name||"Candidato"}</h3><p className="text-xs text-muted-foreground">{d.email} · {d.phone} · {d.promoter_type==="company"?"Empresa":"Pessoa singular"}</p></div>
              <Badge variant="outline">{app.status}</Badge>
            </div>
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              {([["BI / Passaporte",d.bi_number],["NIF",d.nif],["Morada",d.address],["Empresa",d.company_name],["NIF da empresa",d.company_nif],["Representante legal",d.legal_representative],["Banco",d.bank_name],["Titular",d.account_holder],["IBAN",d.iban],["Multicaixa Express",d.express_phone],["Actividade",d.business_activity]] as const).filter(([,v])=>!!v).map(([label,value])=><p key={label}><span className="text-muted-foreground">{label}: </span><b>{value}</b></p>)}
            </div>
            <div className="flex flex-wrap gap-2">{(app.document_paths??[]).map((path:string,index:number)=><Button key={path} size="sm" variant="outline" onClick={()=>void openDocument(path)}>Documento {index+1} · abrir</Button>)}</div>
            <div className="space-y-2 rounded-xl border p-3">
              <p className="text-sm font-semibold">Conversa com o candidato</p>
              <div className="max-h-52 space-y-2 overflow-y-auto">
                {thread.length===0?<p className="text-xs text-muted-foreground">Sem mensagens ainda.</p>:thread.map((m:any)=><div key={m.id} className={m.sender_id===app.user_id?"rounded-md bg-muted p-2":"rounded-md bg-primary/10 p-2"}><p className="text-xs font-semibold">{m.sender_id===app.user_id?"Promotor":"MY Tickets"} · {new Date(m.created_at).toLocaleString("pt-AO")}</p><p className="whitespace-pre-wrap text-sm">{m.body}</p></div>)}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row"><textarea className="min-h-16 flex-1 rounded-md border bg-background p-2 text-sm" value={replies[app.id]??""} onChange={e=>setReplies(v=>({...v,[app.id]:e.target.value}))} placeholder="Responder ao promotor…"/><Button size="sm" disabled={!(replies[app.id]??"").trim()} onClick={()=>void sendReply(app.id)}>Enviar resposta</Button></div>
            </div>
            <p className="text-xs text-muted-foreground">Assinatura do promotor: {app.promoter_signed_name||"Em falta"}{app.promoter_signed_at?" · "+new Date(app.promoter_signed_at).toLocaleString("pt-AO"):""}</p>
            {app.admin_signed_at&&<p className="text-xs text-muted-foreground">Aprovado e assinado por {app.admin_signed_name} · {new Date(app.admin_signed_at).toLocaleString("pt-AO")}</p>}
            {app.admin_note&&<p className="rounded-md bg-secondary p-2 text-sm">Nota anterior: {app.admin_note}</p>}
            <textarea className="min-h-20 w-full rounded-md border bg-background p-3 text-sm" placeholder="Nota para o candidato / correcções necessárias" value={notes[app.id]??app.admin_note??""} onChange={e=>setNotes(v=>({...v,[app.id]:e.target.value}))}/>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={()=>void reviewApplication(app.id,"under_review")}>Marcar em análise</Button>
              <Button size="sm" variant="secondary" onClick={()=>void reviewApplication(app.id,"changes_requested")}>Pedir correcções</Button>
              <Button size="sm" variant="destructive" onClick={()=>void reviewApplication(app.id,"rejected")}>Rejeitar</Button>
              <Button size="sm" disabled={!app.promoter_signed_at} onClick={()=>void reviewApplication(app.id,"approved")}>Aprovar e activar promotor</Button>
            </div>
          </article>;
        })}
      </section>
      <section className="space-y-4">
        <div><h2 className="text-xl font-bold">Pedidos de levantamento</h2><p className="text-sm text-muted-foreground">Acompanhe pedidos e registe a transferência quando efectivamente realizada.</p></div>
        {payouts.length===0?<p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">Ainda não existem pedidos.</p>:payouts.map((p:any)=><article key={p.id} className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-bold">{Number(p.amount).toLocaleString("pt-AO")} Kz</h3><p className="text-xs text-muted-foreground">Promotor: {applications.find((a:any)=>a.user_id===p.promoter_id)?.application_data?.full_name??p.promoter_id} · {p.payment_method==="bank_transfer"?"Transferência bancária":"Multicaixa Express"} · {new Date(p.created_at).toLocaleString("pt-AO")}</p></div><Badge variant="outline">{p.status}</Badge></div>
          <div className="rounded-lg bg-muted/40 p-3 text-sm">{p.payment_method==="bank_transfer"?<><p>Banco: {p.destination_snapshot?.bank_name||"—"}</p><p>Titular: {p.destination_snapshot?.account_holder||"—"}</p><p>IBAN: {p.destination_snapshot?.iban||"—"}</p></>:<><p>Multicaixa Express: {p.destination_snapshot?.phone||"—"}</p><p>Titular: {p.destination_snapshot?.holder||"—"}</p></>}</div>
          {p.admin_note&&<p className="text-sm text-muted-foreground">Nota: {p.admin_note}</p>}
          <textarea className="min-h-16 w-full rounded-md border bg-background p-2 text-sm" placeholder="Nota administrativa" value={payoutNotes[p.id]??p.admin_note??""} onChange={e=>setPayoutNotes(v=>({...v,[p.id]:e.target.value}))}/>
          {p.status==="approved"&&<Input placeholder="Referência da transferência efectuada" value={references[p.id]??""} onChange={e=>setReferences(v=>({...v,[p.id]:e.target.value}))}/>}
          <div className="flex flex-wrap gap-2">{p.status==="pending"&&<><Button size="sm" onClick={()=>void reviewPayout(p.id,"approved")}>Aprovar pedido</Button><Button size="sm" variant="destructive" onClick={()=>void reviewPayout(p.id,"rejected")}>Recusar</Button></>}{p.status==="approved"&&<Button size="sm" disabled={!(references[p.id]??"").trim()} onClick={()=>void reviewPayout(p.id,"paid")}>Registar como pago</Button>}</div>
        </article>)}
      </section>
    </div>
  );
}
