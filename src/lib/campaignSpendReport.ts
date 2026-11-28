import { getAllAdAccountConnections, fetchAccountInsights, conversationsStarted } from "@/lib/metaAds";

function money(n: number) {
  return Math.round(n).toLocaleString("es-CO");
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Mensaje de Telegram con TODAS las campañas que gastaron en el día dado
// (todas las cuentas publicitarias), de mayor a menor gasto.
function pad(s: string, len: number) {
  return s.length >= len ? s.slice(0, len) : s + " ".repeat(len - s.length);
}

function padLeft(s: string, len: number) {
  return s.length >= len ? s : " ".repeat(len - s.length) + s;
}

export interface CampaignSpendRow {
  account: string;
  campaign: string;
  spend: number;
  conversations: number;
}

// Todas las campañas que gastaron en el día dado (todas las cuentas
// publicitarias), de mayor a menor gasto.
export async function fetchCampaignSpend(date: string): Promise<CampaignSpendRow[]> {
  const accounts = await getAllAdAccountConnections();
  return (
    await Promise.all(
      accounts.map(async (a) => {
        const insights = await fetchAccountInsights(a.accountId, a.accessToken, {
          timeRange: { since: date, until: date },
          level: "campaign",
        }).catch(() => []);
        return insights.map((i) => ({
          account: a.name || a.accountId.replace("act_", ""),
          campaign: i.campaign_name ?? i.campaign_id ?? "",
          spend: Number(i.spend ?? 0),
          conversations: conversationsStarted(i),
        }));
      })
    )
  )
    .flat()
    .filter((r) => r.spend > 0)
    .sort((x, y) => y.spend - x.spend);
}

// Mismo formato de cuadro que la tabla por oficina del reporte diario: el
// nombre de la campaña en su renglón y debajo los números alineados.
export function campaignSpendSection(rows: CampaignSpendRow[]): string[] {
  const lines: string[] = ["", "<b>📣 Campañas con gasto</b>"];
  if (rows.length === 0) {
    lines.push("Ninguna campaña gastó ese día.");
    return lines;
  }
  const table: string[] = [pad("Campaña", 13) + padLeft("Conv", 7) + padLeft("$/Conv", 9) + padLeft("Gasto", 12)];
  for (const r of rows) {
    table.push(r.campaign);
    table.push(
      pad("", 13) +
        padLeft(String(r.conversations), 7) +
        padLeft(r.conversations > 0 ? money(r.spend / r.conversations) : "-", 9) +
        padLeft(money(r.spend), 12)
    );
  }
  lines.push(`<pre>${escapeHtml(table.join("\n"))}</pre>`);
  const total = rows.reduce((s, r) => s + r.spend, 0);
  const conv = rows.reduce((s, r) => s + r.conversations, 0);
  lines.push(`${rows.length} campañas · Total: <b>$ ${money(total)}</b> · ${money(conv)} conv`);
  return lines;
}
