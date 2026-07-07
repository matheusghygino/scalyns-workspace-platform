import { scalynsTokens } from "@scalyns/design-tokens";
import type { ReactNode } from "react";

export interface AppShellProps {
  appName: string;
  description: string;
  children: ReactNode;
}

export function AppShell({ appName, description, children }: AppShellProps) {
  return (
    <div className="min-h-screen bg-surface-canvas text-slate-950">
      <div className="flex min-h-screen">
        <aside className="hidden w-64 border-r border-surface-border bg-surface-panel p-5 lg:block">
          <div className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500">
            Scalyns
          </div>
          <div className="mt-6 rounded-panel border border-surface-border p-4">
            <div className="text-sm font-medium">Workspace Shell</div>
            <div className="mt-1 text-xs text-slate-500">Structural placeholder</div>
          </div>
        </aside>

        <main className="flex min-h-screen flex-1 flex-col">
          <header className="border-b border-surface-border bg-surface-panel px-6 py-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm text-slate-500">{description}</p>
                <h1 className="text-2xl font-semibold tracking-tight">{appName}</h1>
              </div>
              <div
                className="h-3 w-3 rounded-full"
                style={{ backgroundColor: scalynsTokens.colorBrand }}
                aria-label="Scalyns brand marker"
              />
            </div>
          </header>

          <section className="flex-1 p-6">{children}</section>
        </main>
      </div>
    </div>
  );
}
