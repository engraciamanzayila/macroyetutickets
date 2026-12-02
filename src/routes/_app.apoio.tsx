import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { Role } from "@/lib/access";

export const Route = createFileRoute("/_app/apoio")({
  head: () => ({ meta: [{ title: "Centro de apoio — MY Tickets" }] }),
  component: SupportDesk,
});

type CaseType = "customer_order" | "promoter_application";
type SupportCase = {
  id: string; case_type: CaseType; subject: string; description: string;
  customer_user_id: string | null; promoter_user_id: string | null;
  order_id: string | null; application_id: string | null;
  assigned_to: string | null; assigned_role: Role | null;
  status: string; priority: string; created_at: string; updated_at: string;
};
type Message = { id: string; case_id: string; sender_id: string; body: string; visibility: "public" | "internal"; created_at: string };

const STATUS: Record<string,string> = {
  open: "Aberto", in_progress: "Em tratamento", waiting_customer: "À espera do cliente",
  waiting_internal: "À espera interna", resolved: "Resolvido", closed: "Fechado",
};
const ROLE_LABEL: Record<string,string> = {
  consumer_support: "Apoio ao cliente", promoter_support: "Apoio ao promotor",
};

function SupportDesk() {
  const { session, isSuperAdmin, roles } = useAuth();
  const qc = useQueryClient();
  const isCustomerSupport = roles.includes("consumer_support");
  const isPromoterSupport = roles.includes("promoter_support");
  const [caseType,setCaseType] = useState<CaseType>("customer_order");
  const [subject,setSubject] = useState("");
  const [description,setDescription] = useState("");
  const [customerId,setCustomerId] = useState("");
  const [orderId,setOrderId] = useState("");
  const [promoterId,setPromoterId] = useState("");
  const [applicationId,setApplicationId] = useState("");
  const [assignee,setAssignee] = useState("");
  const [messageDrafts,setMessageDrafts] = useState<Record<string,string>>({});
  const [internalNotes,setInternalNotes] = useState<Record<string,boolean>>({});
  const [statusDrafts,setStatusDrafts] = useState<Record<string,string>>({});
  const [assigneeDrafts,setAssigneeDrafts] = useState<Record<string,string>>({});

  const casesQuery = useQuery({
    queryKey:["support-cases"],
    queryFn: async () => {
      const {data,error}=await (supabase as any).from("support_cases").select("*").order("updated_at",{ascending:false});
      if(error) throw error;
      return (data ?? []) as SupportCase[];
    },
  });
  const messagesQuery = useQuery({
    queryKey:["support-case-messages"],
    queryFn: async () => {
      const {data,error}=await (supabase as any).from("support_case_messages").select("*").order("created_at",{ascending:true});
      if(error) throw error;
      return (data ?? []) as Message[];
    },
  });
  const linkedOrdersQuery=useQuery({
    queryKey:["support-linked-orders",casesQuery.data?.map(item=>item.order_id).filter(Boolean)],
    enabled:(casesQuery.data??[]).some(item=>!!item.order_id),
    queryFn:async()=>{
      const ids=(casesQuery.data??[]).map(item=>item.order_id).filter((id):id is string=>!!id);
      if(!ids.length) return [];
      const {data,error}=await supabase.from("orders").select("id,buyer_name,buyer_phone,buyer_email,status,total,delivery_channel,created_at").in("id",ids);
      if(error) throw error;
      return data??[];
    },
  });
  const linkedPromotersQuery=useQuery({
    queryKey:["support-linked-promoters",casesQuery.data?.map(item=>item.promoter_user_id).filter(Boolean)],
    enabled:(casesQuery.data??[]).some(item=>!!item.promoter_user_id),
    queryFn:async()=>{
      const ids=(casesQuery.data??[]).map(item=>item.promoter_user_id).filter((id):id is string=>!!id);
      if(!ids.length) return [];
      const {data,error}=await supabase.from("profiles").select("id,full_name,email,phone").in("id",ids);
      if(error) throw error;
      return data??[];
    },
  });
  const teamQuery = useQuery({
    queryKey:["support-team-options"],
    enabled:isSuperAdmin,
    queryFn:async()=>{
      const [{data:profiles,error:pErr},{data:roleRows,error:rErr}]=await Promise.all([
        supabase.from("profiles").select("id,full_name,email"),
        supabase.from("user_roles").select("user_id,role"),
      ]);
      if(pErr) throw pErr;
      if(rErr) throw rErr;
      return (profiles??[]).flatMap(profile=>{
        const assigned=(roleRows??[]).filter(r=>r.user_id===profile.id && (r.role==="consumer_support"||r.role==="promoter_support"));
        return assigned.map(r=>({...profile,role:r.role as Role}));
      });
    },
  });
  const ordersQuery = useQuery({
    queryKey:["support-order-options"],
    enabled:isSuperAdmin && caseType==="customer_order",
    queryFn:async()=>{
      const {data,error}=await supabase.from("orders").select("id,buyer_user_id,buyer_name,total,created_at").order("created_at",{ascending:false}).limit(200);
      if(error) throw error;
      return data??[];
    },
  });
  const applicationsQuery = useQuery({
    queryKey:["support-application-options"],
    enabled:isSuperAdmin && caseType==="promoter_application",
    queryFn:async()=>{
      const {data,error}=await (supabase as any).from("promoter_applications").select("id,user_id,status,application_data,created_at").order("created_at",{ascending:false}).limit(200);
      if(error) throw error;
      return data??[];
    },
  });

  const visibleCases=useMemo(()=>casesQuery.data??[],[casesQuery.data]);
  const messages=messagesQuery.data??[];
  const supportMembers=teamQuery.data??[];
  const createCase=async()=>{
    if(!subject.trim()||!description.trim()) return toast.error("Preencha o assunto e a descrição.");
    if(caseType==="customer_order" && (!customerId||!orderId)) return toast.error("Seleccione o cliente e a encomenda.");
    if(caseType==="promoter_application" && (!promoterId||!applicationId)) return toast.error("Seleccione o promotor e a candidatura.");
    if(!assignee) return toast.error("Atribua o atendimento a um membro da equipa.");
    const role=(supportMembers.find(m=>m.id===assignee)?.role)??null;
    if(!role || (caseType==="customer_order" && role!=="consumer_support") || (caseType==="promoter_application" && role!=="promoter_support")) {
      return toast.error("A atribuição não corresponde ao tipo de atendimento.");
    }
    const {error}=await (supabase as any).from("support_cases").insert({
      case_type:caseType,subject:subject.trim(),description:description.trim(),
      customer_user_id:caseType==="customer_order"?(customerId||null):null,
      order_id:caseType==="customer_order"?orderId:null,
      promoter_user_id:caseType==="promoter_application"?promoterId:null,
      application_id:caseType==="promoter_application"?applicationId:null,
      assigned_to:assignee,assigned_role:role,created_by:session?.user.id,
    });
    if(error) return toast.error(error.message);
    setSubject("");setDescription("");setCustomerId("");setOrderId("");setPromoterId("");setApplicationId("");setAssignee("");
    await qc.invalidateQueries({queryKey:["support-cases"]});
    toast.success("Atendimento criado e atribuído.");
  };
  const updateStatus=async(item:SupportCase)=>{
    const status=statusDrafts[item.id]??item.status;
    const {error}=await (supabase as any).from("support_cases").update({status}).eq("id",item.id);
    if(error) return toast.error(error.message);
    await qc.invalidateQueries({queryKey:["support-cases"]});
    toast.success("Estado actualizado.");
  };
  const reassignCase=async(item:SupportCase)=>{
    const uid=assigneeDrafts[item.id];
    if(!uid) return toast.error("Seleccione o novo responsável.");
    const role=supportMembers.find(m=>m.id===uid)?.role;
    const expected=item.case_type==="customer_order"?"consumer_support":"promoter_support";
    if(role!==expected) return toast.error("O responsável seleccionado não pertence à equipa correcta.");
    const {error}=await (supabase as any).from("support_cases").update({assigned_to:uid,assigned_role:role}).eq("id",item.id);
    if(error) return toast.error(error.message);
    await qc.invalidateQueries({queryKey:["support-cases"]});
    toast.success("Atendimento reatribuído.");
  };
  const sendMessage=async(item:SupportCase)=>{
    const body=(messageDrafts[item.id]??"").trim();
    if(!body) return;
    const {error}=await (supabase as any).from("support_case_messages").insert({
      case_id:item.id,sender_id:session?.user.id,body,
      visibility:internalNotes[item.id]?"internal":"public",
    });
    if(error) return toast.error(error.message);
    setMessageDrafts(v=>({...v,[item.id]:""}));
    await qc.invalidateQueries({queryKey:["support-case-messages"]});
    toast.success(internalNotes[item.id]?"Nota interna adicionada.":"Mensagem enviada.");
  };

  const typeMembers=supportMembers.filter(m=>m.role===(caseType==="customer_order"?"consumer_support":"promoter_support"));
  if(!isSuperAdmin&&!isCustomerSupport&&!isPromoterSupport) return <p className="text-muted-foreground">Não tem acesso ao Centro de apoio.</p>;

  return <div className="max-w-5xl space-y-6">
    <header>
      <h1 className="text-3xl font-bold">{isSuperAdmin?"Centro de apoio e distribuição":isCustomerSupport?"Apoio ao cliente":"Apoio ao promotor"}</h1>
      <p className="text-sm text-muted-foreground">{isSuperAdmin?"Crie atendimentos, atribua-os à equipa correcta e acompanhe o histórico.": "A sua fila contém apenas os atendimentos que lhe foram atribuídos. Consulte os dados estritamente necessários e registe cada interacção."}</p>
    </header>

    {isSuperAdmin&&<section className="space-y-4 rounded-2xl border bg-card p-5">
      <div><h2 className="text-xl font-semibold">Novo atendimento</h2><p className="text-sm text-muted-foreground">A atribuição fica limitada à equipa adequada ao assunto.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm"><span className="font-medium">Tipo de atendimento</span><select className="h-10 w-full rounded-md border bg-background px-3" value={caseType} onChange={e=>{setCaseType(e.target.value as CaseType);setAssignee("");}}><option value="customer_order">Cliente / encomenda</option><option value="promoter_application">Promotor / candidatura</option></select></label>
        <label className="space-y-1 text-sm"><span className="font-medium">Atribuir a</span><select className="h-10 w-full rounded-md border bg-background px-3" value={assignee} onChange={e=>setAssignee(e.target.value)}><option value="">Seleccionar membro...</option>{typeMembers.map(m=><option key={m.id} value={m.id}>{m.full_name||m.email||m.id} · {ROLE_LABEL[m.role]}</option>)}</select></label>
        {caseType==="customer_order"?<>
          <label className="space-y-1 text-sm"><span className="font-medium">Encomenda</span><select className="h-10 w-full rounded-md border bg-background px-3" value={orderId} onChange={e=>{const v=ordersQuery.data?.find(o=>o.id===e.target.value);setOrderId(e.target.value);setCustomerId(v?.buyer_user_id??"");}}><option value="">Seleccionar encomenda...</option>{(ordersQuery.data??[]).map(o=><option key={o.id} value={o.id}>{o.buyer_name} · {Number(o.total).toLocaleString("pt-AO")} Kz · {o.id.slice(0,8)}</option>)}</select></label>
          <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">O cliente é associado automaticamente à encomenda seleccionada.</div>
        </>:<>
          <label className="space-y-1 text-sm"><span className="font-medium">Candidatura</span><select className="h-10 w-full rounded-md border bg-background px-3" value={applicationId} onChange={e=>{const v=applicationsQuery.data?.find(a=>a.id===e.target.value);setApplicationId(e.target.value);setPromoterId(v?.user_id??"");}}><option value="">Seleccionar candidatura...</option>{(applicationsQuery.data??[]).map(a=><option key={a.id} value={a.id}>{a.application_data?.full_name||a.application_data?.company_name||a.user_id} · {a.status}</option>)}</select></label>
          <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">O promotor é associado automaticamente à candidatura seleccionada.</div>
        </>}
        <label className="space-y-1 text-sm sm:col-span-2"><span className="font-medium">Assunto</span><Input value={subject} onChange={e=>setSubject(e.target.value)} maxLength={180} placeholder="Ex.: Cliente não recebeu os ingressos" /></label>
        <label className="space-y-1 text-sm sm:col-span-2"><span className="font-medium">Descrição inicial</span><textarea className="min-h-24 w-full rounded-md border bg-background p-3" value={description} onChange={e=>setDescription(e.target.value)} maxLength={5000} placeholder="Descreva o pedido e o contexto necessário..." /></label>
      </div>
      <Button onClick={()=>void createCase()} disabled={!subject.trim()||!description.trim()||!assignee}>Criar e atribuir atendimento</Button>
    </section>}

    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">{isSuperAdmin?"Todos os atendimentos": "A minha fila de atendimentos"}</h2><Badge variant="secondary">{visibleCases.length} registo(s) visíveis</Badge></div>
      {casesQuery.isLoading?<p className="text-sm text-muted-foreground">A carregar atendimentos…</p>:casesQuery.error?<p className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">Não foi possível carregar os atendimentos. Confirme se a migração de apoio foi instalada no ambiente de testes. {(casesQuery.error as Error).message}</p>:visibleCases.length===0?<div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Não existem atendimentos nesta fila.</div>:visibleCases.map(item=>{
        const caseMessages=messages.filter(m=>m.case_id===item.id && (m.visibility==="public"||isSuperAdmin||item.assigned_to===session?.user.id));
        const assigned=supportMembers.find(m=>m.id===item.assigned_to);
        const linkedOrder=linkedOrdersQuery.data?.find(order=>order.id===item.order_id);
        const linkedPromoter=linkedPromotersQuery.data?.find(profile=>profile.id===item.promoter_user_id);
        return <article key={item.id} className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{item.subject}</h3><Badge variant="secondary">{item.case_type==="customer_order"?"Cliente":"Promotor"}</Badge></div><p className="mt-1 text-xs text-muted-foreground">Criado {new Date(item.created_at).toLocaleString("pt-AO")} · Actualizado {new Date(item.updated_at).toLocaleString("pt-AO")}</p></div>
            <Badge variant={item.status==="resolved"||item.status==="closed"?"default":"outline"}>{STATUS[item.status]??item.status}</Badge>
          </div>
          <p className="whitespace-pre-wrap text-sm">{item.description}</p>
          {linkedOrder&&<div className="grid gap-1 rounded-lg border bg-muted/30 p-3 text-xs sm:grid-cols-2"><p><b>Cliente:</b> {linkedOrder.buyer_name}</p><p><b>Telefone:</b> {linkedOrder.buyer_phone}</p><p><b>E-mail:</b> {linkedOrder.buyer_email||"Não indicado"}</p><p><b>Encomenda:</b> {linkedOrder.status} · {Number(linkedOrder.total).toLocaleString("pt-AO")} Kz</p><p><b>Entrega:</b> {linkedOrder.delivery_channel}</p></div>}
          {linkedPromoter&&<div className="grid gap-1 rounded-lg border bg-muted/30 p-3 text-xs sm:grid-cols-2"><p><b>Promotor:</b> {linkedPromoter.full_name||"—"}</p><p><b>E-mail:</b> {linkedPromoter.email||"—"}</p><p><b>Telefone:</b> {linkedPromoter.phone||"—"}</p></div>}
          {isSuperAdmin&&<div className="flex flex-wrap items-center gap-2"><p className="text-xs text-muted-foreground">Responsável: {assigned?.full_name||assigned?.email||"Sem correspondência de equipa"} · {assigned?ROLE_LABEL[assigned.role]:"—"}</p><select className="h-9 rounded-md border bg-background px-2 text-sm" value={assigneeDrafts[item.id]??item.assigned_to??""} onChange={e=>setAssigneeDrafts(v=>({...v,[item.id]:e.target.value}))}><option value="">Seleccionar responsável...</option>{supportMembers.filter(m=>m.role===(item.case_type==="customer_order"?"consumer_support":"promoter_support")).map(m=><option key={m.id} value={m.id}>{m.full_name||m.email||m.id}</option>)}</select><Button size="sm" variant="outline" onClick={()=>void reassignCase(item)} disabled={!assigneeDrafts[item.id]||assigneeDrafts[item.id]===item.assigned_to}>Reatribuir</Button></div>}
          <div className="space-y-2 rounded-xl bg-muted/40 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Histórico de comunicação</p>
            {caseMessages.length===0?<p className="text-xs text-muted-foreground">Ainda sem mensagens.</p>:caseMessages.map(m=><div key={m.id} className="rounded-lg border bg-background p-3"><div className="mb-1 flex justify-between gap-2 text-[11px] text-muted-foreground"><span>{m.sender_id===session?.user.id?"Você":"Participante"}{m.visibility==="internal"?" · Nota interna":""}</span><span>{new Date(m.created_at).toLocaleString("pt-AO")}</span></div><p className="whitespace-pre-wrap text-sm">{m.body}</p></div>)}
            <textarea className="min-h-20 w-full rounded-md border bg-background p-3 text-sm" placeholder="Escreva uma mensagem ou nota de trabalho..." value={messageDrafts[item.id]??""} onChange={e=>setMessageDrafts(v=>({...v,[item.id]:e.target.value}))}/>
            <div className="flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!internalNotes[item.id]} onChange={e=>setInternalNotes(v=>({...v,[item.id]:e.target.checked}))}/> Nota interna (não visível ao cliente/promotor)</label><Button size="sm" onClick={()=>void sendMessage(item)} disabled={!(messageDrafts[item.id]??"").trim()}>Enviar mensagem</Button></div>
          </div>
          <div className="flex flex-wrap items-center gap-2"><select className="h-9 rounded-md border bg-background px-2 text-sm" value={statusDrafts[item.id]??item.status} onChange={e=>setStatusDrafts(v=>({...v,[item.id]:e.target.value}))}>{Object.entries(STATUS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><Button size="sm" variant="outline" onClick={()=>void updateStatus(item)} disabled={(statusDrafts[item.id]??item.status)===item.status}>Actualizar estado</Button></div>
        </article>;
      })}
    </section>
  </div>;
}
