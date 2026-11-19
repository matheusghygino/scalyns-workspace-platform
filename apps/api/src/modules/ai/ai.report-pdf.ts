import PDFDocument from "pdfkit";
import type { AiDailyReport } from "@scalyns/api-contracts";
import { buildExecutiveReport, executiveKpis } from "./ai.report-executive.js";

/** A bounded two-page team report. Evidence and executable actions belong to the internal plan. */
export function renderAiReportPdf(report: AiDailyReport, baseUrl: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ size: "A4", margin: 42, bufferPages: true });
    const chunks: Buffer[] = [];
    document.on("data", (chunk: Buffer) => chunks.push(chunk)); document.on("end", () => resolve(Buffer.concat(chunks))); document.on("error", reject);
    const en = report.locale === "en", t = (english: string, portuguese: string) => en ? english : portuguese;
    const executive = report.executive ?? buildExecutiveReport(report, 1, report.items?.map((item) => item.name));
    const width = 511;
    const block = (value: string, y: number, height: number, size = 10) => document.font("Helvetica").fontSize(size).fillColor("#334155").text(value, 42, y, { width, height, ellipsis: true, lineGap: 3 });
    const heading = (value: string, y: number) => document.font("Helvetica-Bold").fontSize(13).fillColor("#0f172a").text(value, 42, y, { width, height: 22, ellipsis: true });
    const list = (values: string[], y: number, max: number, rowHeight: number) => values.slice(0, max).forEach((value, index) => block(`• ${value}`, y + index * rowHeight, rowHeight - 6));
    const header = () => {
      document.font("Helvetica-Bold").fontSize(10).fillColor("#2563eb").text("SCALYNS · " + t("TEAM OVERVIEW", "VISÃO DA EQUIPE"), 42, 42);
      document.fontSize(20).fillColor("#0f172a").text(t("Sales & service report", "Relatório comercial e de atendimento"), 42, 65, { width, height: 50, ellipsis: true });
      block(`${report.from} — ${report.to} · ${report.timezone}`, 118, 20, 9);
    };
    header(); heading(t("What happened", "O que aconteceu"), 155); block(executive.overview, 180, 112);
    heading(t("Key indicators", "Indicadores principais"), 310);
    executiveKpis(report.metrics, report.locale).forEach((kpi, index) => {
      const col = index % 4, row = Math.floor(index / 4), x = 42 + col * 130, y = 342 + row * 72;
      document.roundedRect(x, y, 121, 62, 5).fillAndStroke("#f1f5f9", "#e2e8f0");
      document.font("Helvetica").fontSize(8).fillColor("#475569").text(kpi.label, x + 7, y + 8, { width: 108, height: 22, ellipsis: true });
      document.font("Helvetica-Bold").fontSize(19).fillColor("#0f172a").text(kpi.value === undefined ? "—" : String(kpi.value), x + 7, y + 33, { width: 108, height: 23 });
    });
    heading(t("What worked well", "Pontos fortes"), 502); list(executive.strengths, 530, 3, 46);
    block(t("Commercial KPIs: authorized CRM records across sources. Communication KPIs: selected Quo numbers. Reactivations are included in new leads, not added twice.", "KPIs comerciais: registros autorizados do CRM em todas as origens. Atendimento: números Quo selecionados. Reativações já estão incluídas nos novos leads."), 705, 70, 8);
    document.addPage(); header();
    heading(t("Attention points", "Pontos de atenção"), 155); list(executive.attention, 184, 3, 48);
    heading(t("What to improve next", "O que melhorar agora"), 345); list(executive.improve, 374, 4, 48);
    heading(t("What to maintain", "O que manter"), 582); list(executive.maintain, 611, 3, 37);
    if (executive.coverageNote) block(executive.coverageNote, 735, 55, 8);
    const pages = document.bufferedPageRange();
    for (let index = 0; index < pages.count; index++) {
      document.switchToPage(index); document.font("Helvetica").fontSize(8).fillColor("#64748b").text(`${t("Revision", "Revisão")} ${executive.revision} · ${index + 1}/${pages.count}`, 42, 806, { lineBreak: false });
      if (baseUrl) document.text(t("Open in Scalyns", "Abrir no Scalyns"), 430, 806, { lineBreak: false, link: `${baseUrl}/?page=ai&reportId=${report.id}` });
    }
    document.end();
  });
}
