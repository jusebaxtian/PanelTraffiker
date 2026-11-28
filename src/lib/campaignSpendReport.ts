import { getAllAdAccountConnections, fetchAccountInsights, conversationsStarted } from "@/lib/metaAds";

function money(n: number) {
  return Math.round(n).toLocaleString("es-CO");
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Mensaje de Telegram con TODAS las campañas que gastaron en el día dado
// (todas las cuentas publicitarias), de mayor a menor gasto.
export async function buildCampaignSpendMessage(date: string): Promise<string> {
  const accounts = await getAllAdAccountConnections();
  const rows = (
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

  const total = rows.reduce((s, r) => s + r.spend, 0);
  const totalConv = rows.reduce((s, r) => s + r.conversations, 0);
  const lines: string[] = [`<b>📣 Campañas con gasto · ${date}</b>`, ""];
  if (rows.length === 0) {
    lines.push("Ninguna campaña gastó ese día.");
    return lines.join("\n");
  }
  for (const r of rows) {
    const cpc = r.conversations > 0 ? ` · $ ${money(r.spend / r.conversations)} c/u` : "";
    lines.push(`• <b>${escapeHtml(r.campaign)}</b>`);
    lines.push(`  ${escapeHtml(r.account)}`);
    lines.push(`  $ ${money(r.spend)} · ${r.conversations} conv${cpc}`);
  }
  lines.push("");
  lines.push(`${rows.length} campañas · Total: <b>$ ${money(total)}</b> · ${money(totalConv)} conv`);
  return lines.join("\n");
}
