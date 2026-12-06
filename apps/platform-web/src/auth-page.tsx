import { Alert, AppIcon, Button, Field, Input } from "@scalyns/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DisplayPreferences } from "./display-preferences";
import { errorMessage, workspaceRequest } from "./workspace-api";
import { workspaceText as text, type WorkspaceMessage } from "./workspace-copy";

type SignInMode = "signin" | "forgot";

export function AuthPage({ error: sessionError, invitationToken, resetToken, onAuthenticated, onCancelInvitation, onCancelReset }: {
  error: WorkspaceMessage | null;
  invitationToken: string | null;
  resetToken: string | null;
  onAuthenticated: (workspaceId?: string) => Promise<void>;
  onCancelInvitation: () => void;
  onCancelReset: () => void;
}) {
  const [setup, setSetup] = useState(false);
  const [mode, setMode] = useState<SignInMode>("signin");
  const [error, setError] = useState<WorkspaceMessage | null>(null);
  const [notice, setNotice] = useState<WorkspaceMessage | null>(null);
  const [resetDone, setResetDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const resetting = Boolean(resetToken);
  const forgetting = !resetting && !invitationToken && !setup && mode === "forgot";
  const title = resetting ? "reset_password_title" : invitationToken ? "invite_title" : setup ? "setup_title" : forgetting ? "forgot_password_title" : "sign_in_title";
  const description = resetting ? "reset_password_description" : invitationToken ? "invite_description" : setup ? "setup_description" : forgetting ? "forgot_password_description" : "sign_in_description";

  useEffect(() => {
    setError(null);
    setNotice(null);
    setResetDone(false);
  }, [resetToken]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || resetDone) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const confirmation = String(form.get("confirmPassword") ?? "");
    const email = String(form.get("email") ?? "").trim();
    const workspaceName = String(form.get("workspaceName") ?? "").trim();
    if (resetting) {
      if (password !== confirmation) { setError("passwords_dont_match"); return; }
    } else if (!forgetting && (((setup || invitationToken) && !name) || (setup && !workspaceName))) {
      setError("validation_error");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (resetToken) {
        await workspaceRequest("/auth/reset-password", { method: "POST", body: { password, token: resetToken } });
        setResetDone(true);
        setNotice("reset_password_done");
      } else if (forgetting) {
        await workspaceRequest("/auth/forgot-password", { method: "POST", body: { email, sourceApp: "workspace" } });
        setNotice("forgot_password_sent");
      } else if (invitationToken) {
        const result = await workspaceRequest<{ currentWorkspaceId: string }>(`/invitations/${encodeURIComponent(invitationToken)}/accept`, { method: "POST", body: { name, password } });
        await onAuthenticated(result.currentWorkspaceId);
      } else if (setup) {
        const result = await workspaceRequest<{ currentWorkspace: { id: string } }>("/auth/register-owner", { method: "POST", body: { email, password, name, workspaceName } });
        await onAuthenticated(result.currentWorkspace.id);
      } else {
        await workspaceRequest("/auth/login", { method: "POST", body: { email, password } });
        await onAuthenticated();
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh bg-surface-canvas text-text-primary">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-xl bg-action text-white"><AppIcon className="h-5 w-5" name="apps" /></span>
          <div><div className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns</div><div className="text-lg font-semibold">Workspace</div></div>
        </div>
        <DisplayPreferences inline />
      </header>
      <main className="mx-auto grid w-full max-w-6xl items-center gap-10 px-5 py-8 sm:px-8 sm:py-14 lg:grid-cols-2 lg:gap-16">
        <section className="hidden lg:block">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Scalyns Workspace</p>
          <h2 className="mt-4 max-w-md text-4xl font-semibold leading-tight tracking-tight">{text("ecosystem_title")}</h2>
          <p className="mt-4 max-w-md text-base leading-7 text-text-muted">{text("ecosystem_description")}</p>
          <div className="mt-8 space-y-3">
            {(["crm", "erp"] as const).map((product) => <div className="flex items-start gap-4 rounded-panel border border-surface-border bg-surface-panel p-4" key={product}>
              <span className="rounded-xl bg-surface-canvas p-3 text-text-muted"><AppIcon className="h-5 w-5" name={product === "crm" ? "pipeline" : "erp"} /></span>
              <div><h2 className="text-sm font-semibold">Scalyns {product.toUpperCase()}</h2><p className="mt-1 text-sm leading-6 text-text-muted">{text(product === "crm" ? "crm_description" : "erp_description")}</p></div>
            </div>)}
          </div>
        </section>
        <section className="mx-auto w-full max-w-md rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-text-muted">Scalyns Workspace</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{text(title)}</h1>
          <p className="mt-3 text-sm leading-6 text-text-muted">{text(description)}</p>
          {resetDone ? <div className="mt-6"><Alert tone="success">{text("reset_password_done")}</Alert></div> : <form className="mt-6 space-y-4" onSubmit={submit}>
            <fieldset className="space-y-4" disabled={busy}>
              {resetting ? <>
                <Field label={text("new_password")}><Input autoComplete="new-password" minLength={8} name="password" required type="password" /></Field>
                <Field label={text("confirm_password")}><Input autoComplete="new-password" minLength={8} name="confirmPassword" required type="password" /></Field>
              </> : forgetting ? <Field label={text("email")}><Input autoComplete="email" name="email" required type="email" /></Field> : <>
                {setup || invitationToken ? <Field label={text("name")}><Input autoComplete="name" name="name" required /></Field> : null}
                {!invitationToken ? <Field label={text("email")}><Input autoComplete="email" name="email" required type="email" /></Field> : null}
                <Field label={text("password")}><Input autoComplete={setup || invitationToken ? "new-password" : "current-password"} minLength={setup || invitationToken ? 8 : 1} name="password" required type="password" /></Field>
                {setup ? <Field label={text("company_name")}><Input autoComplete="organization" name="workspaceName" required /></Field> : null}
              </>}
            </fieldset>
            {error ?? (!resetting && !forgetting ? sessionError : null) ? <Alert tone="danger">{text((error ?? sessionError)!)}</Alert> : null}
            {notice ? <Alert tone="success">{text(notice)}</Alert> : null}
            <Button className="w-full" disabled={busy} type="submit" variant="primary">{text(busy ? "working" : resetting ? "reset_password_submit" : forgetting ? "forgot_password_submit" : invitationToken ? "invite_submit" : setup ? "setup_submit" : "sign_in")}</Button>
          </form>}
          <div className="mt-6 border-t border-surface-border pt-4 text-center text-xs text-text-muted">
            {resetting ? <Button disabled={busy} onClick={onCancelReset} size="sm" variant="ghost">{text("back_sign_in")}</Button>
              : invitationToken ? <Button disabled={busy} onClick={onCancelInvitation} size="sm" variant="ghost">{text("back_login")}</Button>
                : setup ? <Button disabled={busy} onClick={() => { setSetup(false); setError(null); setNotice(null); }} size="sm" variant="ghost">{text("back_login")}</Button>
                  : forgetting ? <Button disabled={busy} onClick={() => { setMode("signin"); setError(null); setNotice(null); }} size="sm" variant="ghost">{text("back_sign_in")}</Button>
                    : <div className="space-y-2"><div><p>{text("initial_setup")}</p><Button disabled={busy} onClick={() => { setSetup(true); setError(null); setNotice(null); }} size="sm" variant="ghost">{text("setup")}</Button></div><Button disabled={busy} onClick={() => { setMode("forgot"); setError(null); setNotice(null); }} size="sm" variant="ghost">{text("forgot_password")}</Button></div>}
          </div>
        </section>
      </main>
    </div>
  );
}
