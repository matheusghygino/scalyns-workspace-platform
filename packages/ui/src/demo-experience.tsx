import { useEffect, useState } from "react";

export function DemoBanner({ expiresAt, locale, onEnd, busy = false }: { expiresAt: string; locale: string; onEnd: () => void; busy?: boolean }) {
  const pt = locale === "pt-BR";
  const [remaining, setRemaining] = useState(() => Math.max(0, new Date(expiresAt).getTime() - Date.now()));
  useEffect(() => {
    const tick = () => { const next = Math.max(0, new Date(expiresAt).getTime() - Date.now()); setRemaining(next); if (next <= 0) window.location.reload(); };
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [expiresAt]);
  const seconds = Math.floor(remaining / 1000);
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return <aside aria-label={pt ? "Ambiente de demonstração" : "Demo environment"} className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-brand bg-brand-soft px-4 py-2.5 text-text-primary" data-demo-banner>
    <div className="min-w-0 text-sm"><p className="font-semibold">{pt ? "Demonstração · dados fictícios" : "Demo · fictional data"} <span className="ml-2 font-semibold tabular-nums">{pt ? "expira em" : "expires in"} {clock}</span></p><p className="mt-0.5 text-xs text-text-muted">{pt ? "Administração, convites e conexões externas indisponíveis neste teste." : "Administration, invitations and external connections are unavailable in this trial."}</p></div>
    <button className="shrink-0 rounded-lg border border-surface-border bg-surface-panel px-3 py-1.5 text-xs font-medium text-text-primary disabled:opacity-50" disabled={busy} onClick={onEnd} type="button">{pt ? "Encerrar demonstração" : "End demo"}</button>
  </aside>;
}

export function DemoEntryScreen({ app, expired, locale, sessionMinutes = 60 }: { app: "crm" | "erp"; expired: boolean; locale: string; sessionMinutes?: number }) {
  const pt = locale === "pt-BR";
  const product = app.toUpperCase();
  const prefix = pt ? "" : "en/";
  return <main className="flex min-h-dvh items-center justify-center bg-surface-canvas p-5 text-text-primary">
    <section className="w-full max-w-lg rounded-panel border border-surface-border bg-surface-panel p-7 shadow-sm sm:p-9">
      <span aria-hidden="true" className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-action text-2xl font-semibold text-white">S</span>
      <p className="mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-brand">Scalyns {product} · Demo</p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{expired ? pt ? "Sua demonstração terminou" : "Your demo has ended" : pt ? `Experimente o Scalyns ${product}` : `Explore Scalyns ${product}`}</h1>
      <p className="mt-4 text-sm leading-6 text-text-muted">{pt ? `Solicite acesso pelo formulário do site e explore um ambiente exclusivo com dados fictícios por ${sessionMinutes} minutos. O acesso é automático, sem criar senha.` : `Request access through the website form and explore your own sandbox with fictional data for ${sessionMinutes} minutes. Access is automatic, with no password to create.`}</p>
      <p className="mt-3 text-xs leading-5 text-text-muted">{pt ? "Os dados do teste são temporários. Administração, convites e conexões externas ficam desabilitados." : "Trial data is temporary. Administration, invitations and external connections are disabled."}</p>
      <a className="mt-6 block rounded-xl bg-action px-4 py-3 text-center text-sm font-semibold text-white hover:bg-action-hover" href={`https://scalyns.com/${prefix}${app}?lang=${pt ? "pt" : "en"}#contato`}>{expired ? pt ? "Solicitar nova demonstração" : "Request a new demo" : pt ? "Começar demonstração" : "Start demo"}</a>
      <a className="mt-4 block text-center text-sm text-brand underline underline-offset-4" href={`https://scalyns.com/${prefix}?lang=${pt ? "pt" : "en"}#contato`}>{pt ? "Falar com a Scalyns" : "Talk to Scalyns"}</a>
    </section>
  </main>;
}
