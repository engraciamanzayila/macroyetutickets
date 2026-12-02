import { createFileRoute } from "@tanstack/react-router";
import { WorkspaceDashboard } from "@/components/dashboard/WorkspaceDashboard";

export const Route = createFileRoute("/_app/painel-promotor")({
  head: () => ({ meta: [{ title: "Painel do Promotor — MY Tickets" }] }),
  component: () => <WorkspaceDashboard mode="promoter" />,
});
