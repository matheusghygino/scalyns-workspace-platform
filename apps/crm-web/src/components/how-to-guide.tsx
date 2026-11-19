import { getLocale } from "@scalyns/sdk";
import { Overlay } from "@scalyns/ui";
import { useState } from "react";

import { crmText as text, useCrmLocale } from "../use-crm-locale";

export type GuideText = { en: string; pt: string };

export interface GuideStep {
  description: GuideText;
  title: GuideText;
}

export interface GuideSection {
  bullets?: GuideText[];
  steps?: GuideStep[];
  title: GuideText;
}

export interface Guide {
  description: GuideText;
  limitations?: GuideText[];
  sections: GuideSection[];
  title: GuideText;
}

export function HowToGuideButton(props: { guide: Guide; label?: string }) {
  useCrmLocale();
  const [open, setOpen] = useState(false);
  const l = (value: GuideText) => (getLocale() === "pt-BR" ? value.pt : value.en);
  return (
    <>
      <button
        className="inline-flex items-center gap-1.5 rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm font-medium text-text-primary transition hover:bg-surface-panel-muted"
        type="button"
        onClick={() => setOpen(true)}
      >
        <svg className="size-4 text-brand" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 6.5A3.5 3.5 0 0 1 15.5 3H20v15h-4.5A3.5 3.5 0 0 0 12 21.5m0-15A3.5 3.5 0 0 0 8.5 3H4v15h4.5A3.5 3.5 0 0 1 12 21.5m0-15v15" />
        </svg>
        {props.label ?? text("Guide", "Guia")}
      </button>
      <Overlay footer={null} onClose={() => setOpen(false)} open={open} size="lg" title={l(props.guide.title)}>
        <div className="space-y-5">
          <p className="text-sm leading-6 text-text-muted">{l(props.guide.description)}</p>
          {props.guide.sections.map((section, index) => (
            <section className="rounded-xl border border-surface-border bg-surface-canvas p-4" key={`${section.title.en}-${index}`}>
              <h3 className="text-sm font-semibold text-text-primary">{l(section.title)}</h3>
              {section.steps ? (
                <ol className="mt-3 space-y-3">
                  {section.steps.map((step, stepIndex) => (
                    <li className="flex gap-3" key={`${step.title.en}-${stepIndex}`}>
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand">{stepIndex + 1}</span>
                      <div>
                        <div className="text-sm font-medium text-text-primary">{l(step.title)}</div>
                        <p className="mt-0.5 text-xs leading-5 text-text-muted">{l(step.description)}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : null}
              {section.bullets ? (
                <ul className="mt-3 space-y-1.5">
                  {section.bullets.map((bullet, bulletIndex) => (
                    <li className="flex items-start gap-2 text-xs leading-5 text-text-muted" key={bulletIndex}>
                      <span className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                      {l(bullet)}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
          {props.guide.limitations?.length ? (
            <section className="rounded-xl border border-amber-200 bg-warning-soft p-4">
              <h3 className="text-sm font-semibold text-warning">{text("Current limitations", "Limitações atuais")}</h3>
              <ul className="mt-2 space-y-1.5">
                {props.guide.limitations.map((limitation, limitationIndex) => (
                  <li className="flex items-start gap-2 text-xs leading-5 text-warning" key={limitationIndex}>
                    <span className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
                    {l(limitation)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="flex justify-end">
            <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="button" onClick={() => setOpen(false)}>
              {text("Got it", "Entendi")}
            </button>
          </div>
        </div>
      </Overlay>
    </>
  );
}
