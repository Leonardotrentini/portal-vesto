import { Settings } from "lucide-react";
import { EmptyState } from "../../components/ui/index.jsx";

export default function AdminPage() {
  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <EmptyState icon={Settings} title="Administração" desc="Em breve — equipe, WhatsApp e configurações." />
    </div>
  );
}
