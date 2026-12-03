import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import type { Role } from "@/lib/access";

export const Route = createFileRoute("/_app/equipa")({
  head: () => ({ meta: [{ title: "Equipa — MY Tickets" }, { name: "description", content: "Gerir contas e acessos da equipa MY Tickets." }] }),
  component: Team,
});

function Team() {
  const { session, isSuperAdmin } = useAuth();
  const qc = useQueryClient();
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["team", session?.user.id],
    enabled: isSuperAdmin,
    queryFn: async () => {
      const [{ data: profiles, error: profilesError }, { data: roles, error: rolesError }] = await Promise.all([
        supabase.from("profiles").select("id,full_name,email,phone,created_at").order("created_at"),
        supabase.from("user_roles").select("user_id,role"),
      ]);
      if (profilesError) throw profilesError;
      if (rolesError) throw rolesError;
      return (profiles ?? []).map((p) => ({
        ...p,
        roles: (roles ?? []).filter((r) => r.user_id === p.id).map((r) => r.role as Role),
      }));
    },
  });

  const setRole = async (uid: string, role: Role | null) => {
    if (!isSuperAdmin) return toast.error("Só o Administrador Máximo pode gerir os acessos da equipa.");
    if (role === "admin" || role === "promoter") return toast.error("Administradores e promotores seguem processos próprios de aprovação.");
    if (uid === session?.user.id) return toast.error("Não pode alterar o seu próprio acesso.");
    const { data: existing, error: readError } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", uid);
    if (readError) return toast.error(readError.message);

    const currentRoles = (existing ?? []).map((item) => item.role as Role);
    if (currentRoles.includes("admin") || currentRoles.includes("promoter")) {
      return toast.error("As funções de administrador e promotor não podem ser alteradas nesta área.");
    }

    const desiredRoles = role === null
      ? []
      : role === "operations_support"
        ? ["consumer_support", "promoter_support"]
        : [role];
    const toAdd = desiredRoles.filter((value) => !currentRoles.includes(value as Role));
    const toRemove = currentRoles.filter((value) => !desiredRoles.includes(value));

    // Add first. If insertion fails, the user's existing access remains intact.
    if (toAdd.length > 0) {
      const { error } = await supabase.from("user_roles").insert(
        toAdd.map((value) => ({ user_id: uid, role: value as "consumer_support" | "promoter_support" | "staff" }))
      );
      if (error) return toast.error(error.message);
    }

    // Only remove old roles after all requested roles were added successfully.
    if (toRemove.length > 0) {
      const { error } = await supabase
        .from("user_roles")
        .delete()
        .eq("user_id", uid)
        .in("role", toRemove);
      if (error) {
        if (toAdd.length > 0) {
          await supabase.from("user_roles").delete().eq("user_id", uid).in("role", toAdd);
        }
        return toast.error(error.message);
      }
    }

    await qc.invalidateQueries({ queryKey: ["team"] });
    toast.success("Acesso actualizado.");
  };

  if (!isSuperAdmin) return <p className="text-muted-foreground">Esta área é exclusiva do Administrador Máximo da MY Tickets.</p>;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-primary">Contas internas</p>
          <h1 className="mt-1 text-3xl font-bold">Gestão da equipa</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Gira os acessos da portaria, operações e apoio. A gestão de promotores está numa secção independente.</p>
        </div>
        <div className="rounded-xl border bg-card px-4 py-3"><p className="text-xs text-muted-foreground">Contas registadas</p><p className="text-2xl font-bold tabular-nums">{data.length}</p></div>
      </header>
      <section className="rounded-2xl border bg-card p-4">
        <h2 className="font-semibold">Perfis disponíveis</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-secondary/50 p-3"><b>Portaria</b><p className="mt-1 text-xs text-muted-foreground">Validação de ingressos, credenciais e acessos autorizados.</p></div>
          <div className="rounded-xl bg-secondary/50 p-3"><b>Apoio ao cliente</b><p className="mt-1 text-xs text-muted-foreground">Atendimento de questões relacionadas com clientes e encomendas.</p></div>
          <div className="rounded-xl bg-secondary/50 p-3"><b>Apoio ao promotor</b><p className="mt-1 text-xs text-muted-foreground">Acompanhamento de promotores e respectivas solicitações.</p></div>
        </div>
      </section>
      {isLoading ? <p className="text-sm text-muted-foreground">A carregar equipa…</p> : error ? (
        <p role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">{(error as Error).message}</p>
      ) : data.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Ainda não existem contas de equipa.</p>
      ) : (
        <div className="rounded-2xl border bg-card divide-y">
          {data.map((person) => {
            const current: Role | null = person.roles.includes("admin") ? "admin"
              : person.roles.includes("promoter") ? "promoter"
              : person.roles.includes("consumer_support") ? "consumer_support"
              : person.roles.includes("promoter_support") ? "promoter_support"
              : person.roles.includes("staff") ? "staff" : null;
            const protectedAccount = person.email?.toLowerCase() === "macroyetu@gmail.com";
            const locked = person.id === session?.user.id || protectedAccount;
            return (
              <div key={person.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-[190px] flex-1">
                  <p className="font-semibold">{person.full_name || person.email}{protectedAccount && <span className="ml-2 text-xs text-primary">Administrador Máximo</span>}</p>
                  <p className="text-xs text-muted-foreground">{person.email}{person.phone ? " · " + person.phone : ""}</p>
                </div>
                <div className="flex flex-wrap gap-1 rounded-lg bg-secondary p-1">
                  {([[null,"Sem acesso"],["staff","Portaria"],["consumer_support","Apoio ao cliente"],["promoter_support","Apoio ao promotor"]] as const).map(([value,label]) => (
                    <Button key={label} size="sm" variant={current === value ? "default" : "ghost"} disabled={locked} onClick={() => void setRole(person.id,value)}>{label}</Button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-xs text-muted-foreground">A criação de novas contas será ligada a um convite seguro por e-mail; não serão guardadas palavras-passe em texto visível nesta página.</p>
    </div>
  );
}
