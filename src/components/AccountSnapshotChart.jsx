import { T } from "../theme.js";

function extractSeries(snapshots) {
  return snapshots.map((s) => {
    let spend = 0;
    let cpr = null;
    const accounts = s.metrics?.accounts;
    if (accounts && typeof accounts === "object") {
      for (const key of Object.keys(accounts)) {
        if (key === "scan_date") continue;
        const block = accounts[key];
        const y = block?.yesterday;
        if (y?.spend) spend += Number(y.spend);
        const actions = y?.actions;
        let results = 0;
        if (Array.isArray(actions)) {
          for (const a of actions) {
            const t = String(a.action_type || "");
            if (t.includes("purchase") || t.includes("lead")) results += Number(a.value || 0);
          }
        }
        if (results > 0 && spend > 0) cpr = spend / results;
      }
    }
    return { date: s.date, spend, cpr };
  });
}

export default function AccountSnapshotChart({ snapshots }) {
  if (!snapshots?.length) {
    return <p style={{ fontSize: 12, color: T.textMuted, margin: 0 }}>Sem snapshots ainda — configure contas Meta e rode o scan.</p>;
  }
  const series = extractSeries(snapshots);
  const maxSpend = Math.max(...series.map((r) => r.spend), 1);
  const cprValues = series.map((r) => r.cpr).filter((v) => v != null);
  const maxCpr = cprValues.length ? Math.max(...cprValues) : 1;

  return (
    <div>
      <p style={{ fontSize: 11, color: T.textMuted, margin: "0 0 8px" }}>Últimos {series.length} dias — gasto (barras) e CPR (linha)</p>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 80, marginBottom: 6 }}>
        {series.map((row) => (
          <div key={row.date} title={`${row.date}\nGasto: R$ ${row.spend.toFixed(0)}\nCPR: ${row.cpr ? `R$ ${row.cpr.toFixed(2)}` : "—"}`} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
            <div style={{ width: "100%", background: T.goldDim, borderRadius: 4, height: `${Math.max(4, (row.spend / maxSpend) * 64)}px`, border: `1px solid ${T.goldBorder}` }} />
            {row.cpr != null && (
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: T.warning, marginTop: -72 + (1 - row.cpr / maxCpr) * 48 }} />
            )}
            <span style={{ fontSize: 8, color: T.textMuted, transform: "rotate(-45deg)", marginTop: 4 }}>{row.date.slice(5)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}