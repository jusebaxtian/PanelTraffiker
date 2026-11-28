import { NextResponse } from "next/server";
import { sendTelegramMessage } from "@/lib/telegram";
import { fetchAllAccountsBilling } from "@/lib/metaAds";
import { getOrBuildSnapshot } from "@/lib/reporteDiarioSnapshot";
import { checkAdAccountStatusChanges } from "@/lib/adStatusWatch";
import { bogotaDateString, bogotaYesterdayDateString } from "@/lib/bogota";
import { fetchCampaignSpend, campaignSpendSection } from "@/lib/campaignSpendReport";

const ACCOUNT_STATUS_LABEL: Record<number, string> = {
  1: "Activa",
  2: "Deshabilitada",
  3: "Sin liquidar",
  7: "En revisión de riesgo",
  8: "Pendiente de liquidación",
  9: "Periodo de gracia",
  100: "Pendiente de cierre",
  101: "Cerrada",
};

function money(n: number) {
  return Math.round(n).toLocaleString("es-CO");
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function pad(s: string, len: number) {
  return s.length >= len ? s.slice(0, len) : s + " ".repeat(len - s.length);
}

function padLeft(s: string, len: number) {
  return s.length >= len ? s : " ".repeat(len - s.length) + s;
}

// Disparado por el cron de Vercel (ver vercel.json) una vez al día:
// arma el resumen de Status Ads (facturación) + el Reporte Diario de
// ayer y lo envía a Telegram. También se puede llamar a mano para probar.
export async function GET() {
  try {
    const yesterday = bogotaYesterdayDateString();
    const [billing, snapshot] = await Promise.all([
      fetchAllAccountsBilling(),
      getOrBuildSnapshot(yesterday),
    ]);

    const lines: string[] = [];
    lines.push(`<b>📊 Reporte diario · ${bogotaDateString()}</b>`);

    // --- Status Ads ---
    lines.push("");
    lines.push("<b>💳 Status Ads (facturación)</b>");
    const totalPending = billing.reduce((s, a) => s + (a.error ? 0 : a.balance), 0);
    lines.push(`Saldo pendiente total: <b>$ ${money(totalPending)}</b>`);
    for (const a of billing) {
      lines.push("");
      if (a.error) {
        lines.push(`⚠️ <b>${escapeHtml(a.name)}</b>`);
        lines.push("no se pudo consultar");
        continue;
      }
      const flag = a.accountStatus === 1 ? "🟢" : a.accountStatus === 9 || a.accountStatus === 3 ? "🟡" : "🔴";
      const estado = ACCOUNT_STATUS_LABEL[a.accountStatus] ?? `estado ${a.accountStatus}`;
      lines.push(`${flag} <b>${escapeHtml(a.name)}</b>`);
      lines.push(estado);
      lines.push(`saldo $ ${money(a.balance)}`);
    }

    // --- Reporte Diario de ayer ---
    lines.push("");
    lines.push(`<b>📅 Reporte Diario · Ayer (${yesterday})</b>`);

    const rows = snapshot.data;
    const table: string[] = [];
    table.push(
      pad("Oficina", 13) +
        padLeft("L.CRM", 7) +
        padLeft("$/Lead", 9) +
        padLeft("Gasto", 12)
    );
    let totalGasto = 0;
    let totalLeadsCrm = 0;
    for (const o of rows) {
      totalGasto += o.gasto;
      totalLeadsCrm += o.leads_crm;
      table.push(
        pad(o.asignacion, 13) +
          padLeft(String(o.leads_crm), 7) +
          padLeft(money(o.costo_x_resultado), 9) +
          padLeft(money(o.gasto), 12)
      );
    }
    lines.push(`<pre>${escapeHtml(table.join("\n"))}</pre>`);
    lines.push(`Total gasto del día: <b>$ ${money(totalGasto)}</b>`);
    lines.push(`Total leads CRM: <b>${money(totalLeadsCrm)}</b>`);

    // Cuadro de todas las campañas que gastaron ayer, en el mismo mensaje.
    // Si con él el mensaje pasa el límite de Telegram (4.096), va aparte.
    let campaignLines: string[] = [];
    try {
      campaignLines = campaignSpendSection(await fetchCampaignSpend(yesterday));
    } catch {
      // si falla, el reporte sale sin el cuadro de campañas
    }
    const full = [...lines, ...campaignLines].join("\n");
    if (full.length <= 4000) {
      await sendTelegramMessage(full);
    } else {
      await sendTelegramMessage(lines.join("\n"));
      await sendTelegramMessage(campaignLines.join("\n").trim());
    }

    // Además del reporte, revisa si alguna cuenta publicitaria cambió de
    // estado desde la última vez y avisa aparte si es el caso.
    let statusChanges = 0;
    try {
      ({ changed: statusChanges } = await checkAdAccountStatusChanges(billing));
    } catch {
      // no romper el reporte por esto
    }

    return NextResponse.json({ ok: true, sent: true, statusChanges });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error enviando el reporte a Telegram" },
      { status: 500 }
    );
  }
}
