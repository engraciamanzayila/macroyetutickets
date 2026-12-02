import { createFileRoute } from "@tanstack/react-router";
import { WorkspaceDashboard } from "@/components/dashboard/WorkspaceDashboard";

export const Route = createFileRoute("/_app/painel-admin")({
  head: () => ({ meta: [{ title: "Painel de Administração — MY Tickets" }] }),
  component: () => <WorkspaceDashboard mode="admin" />,
});
