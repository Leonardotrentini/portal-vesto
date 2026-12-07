import { useParams } from "react-router-dom";
import { LayoutDashboard } from "lucide-react";
import { EmptyState } from "../../components/ui/index.jsx";

export function BoardsListPage() {
  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <EmptyState icon={LayoutDashboard} title="Quadros" desc="Em breve — quadros personalizáveis estilo Monday." />
    </div>
  );
}

export function BoardDetailPage() {
  const { boardId } = useParams();
  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <EmptyState icon={LayoutDashboard} title="Quadro" desc={`Quadro ${boardId} — em breve.`} />
    </div>
  );
}
