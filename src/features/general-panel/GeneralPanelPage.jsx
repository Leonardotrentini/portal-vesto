import { LayoutDashboard } from "lucide-react";
import { EmptyState } from "../../components/ui/index.jsx";

export default function GeneralPanelPage() {
  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <EmptyState icon={LayoutDashboard} title="Painel geral" desc="Em breve — visão consolidada das tarefas da equipe." />
    </div>
  );
}
