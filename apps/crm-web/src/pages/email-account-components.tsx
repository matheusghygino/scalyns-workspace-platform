import { Button, Card, EmptyState, Field, Input, Select } from "@scalyns/ui";
import { FormEvent, useState } from "react";
import { EmailAccount, PostalMarketingConfig, providerPresets } from "./email-account-model";

export function AccountsTab(props: {
  accounts: EmailAccount[];
  busy: string;
  postalConfig: PostalMarketingConfig | null;
  onAction: (id: string, action: "test" | "sync") => void;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
  onDelete: (id: string) => void;
  onUpdate: (id: string, event: FormEvent<HTMLFormElement>) => void;
}) {
  const [provider, setProvider] = useState("titan");
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const preset = providerPresets[provider] ?? providerPresets.custom!;
  const usesManagedPostal = provider === "postal" && props.postalConfig?.enabled;
  const sharedAccounts = props.accounts.filter((account) => account.type === "shared");
  const personalAccounts = props.accounts.filter((account) => account.type === "personal");
  const marketingAccounts = props.accounts.filter((account) => account.type === "marketing");

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_2fr]">
      <Card title="Adicionar email" description="Escolha o tipo e o provedor. O CRM preenche host, porta e seguranca para os provedores comuns.">
        <form className="space-y-3" onSubmit={props.onCreate}>
          <LabeledSelect name="type" label="Visibilidade" options={[{ label: "Caixa do time", value: "shared" }, { label: "Minha caixa", value: "personal" }, { label: "Marketing", value: "marketing" }]} />
          <LabeledSelect name="providerPreset" label="Provedor" options={Object.entries(providerPresets).map(([value, item]) => ({ label: item.label, value }))} value={provider} onChange={(event) => setProvider(event.currentTarget.value)} />
          <LabeledInput name="displayName" label="Nome exibido" />
          <LabeledInput name="email" label="Email" placeholder="contact@company.com" type="email" />
          <LabeledInput name="replyTo" label="Reply-to" type="email" optional />
          <div className="rounded-lg border border-surface-border bg-surface-canvas p-4 text-sm text-text-muted">{preset.description}</div>
          {preset.usesServerHost ? <LabeledInput name="serverHost" label={preset.serverHostLabel ?? "Servidor"} placeholder="mail.seudominio.com" optional={usesManagedPostal} /> : null}
          <div className="grid gap-3 md:grid-cols-2" key={`smtp-${provider}`}>
            <LabeledInput name="smtpUsername" label="SMTP usuario" placeholder={provider === "postal" ? "x" : usesManagedPostal ? "Opcional: CRM usa a credencial da Scalyns" : "Mesmo email completo"} optional={usesManagedPostal} />
            <LabeledInput name="smtpPassword" label="SMTP senha" type="password" optional={usesManagedPostal} />
            <LabeledInput name="smtpHost" label="SMTP host" defaultValue={preset.smtpHost} optional={preset.usesServerHost} />
            <LabeledInput name="smtpPort" label="SMTP porta" defaultValue={preset.smtpPort} />
            <LabeledSelect name="smtpSecure" label="SMTP seguro" defaultValue={preset.smtpSecure} options={[{ label: "Sim", value: "true" }, { label: "Nao", value: "false" }]} />
          </div>
          {preset.smtpOnly ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              Este provedor e SMTP only: o CRM podera enviar emails, mas nao sincronizara inbox por IMAP.
              {usesManagedPostal ? <div className="mt-2">Postal da Scalyns ativo: deixe host, usuario e senha SMTP vazios para o CRM usar a credencial gerenciada. Use um remetente @{props.postalConfig?.defaultDomain ?? "seu dominio verificado"}.</div> : null}
              {!usesManagedPostal && provider === "postal" ? <div className="mt-2">No Postal, o campo Name e so um apelido. Para SMTP, use usuario <strong>x</strong> e senha igual a <strong>KEY</strong> da credencial.</div> : null}
              {provider === "postal" ? <div className="mt-2">Use Return-Path e MX no subdominio de marketing para o Postal receber bounces e melhorar deliverability.</div> : null}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2" key={`imap-${provider}`}>
              <LabeledInput name="imapUsername" label="IMAP usuario" placeholder="Mesmo email completo" optional />
              <LabeledInput name="imapPassword" label="IMAP senha" type="password" optional />
              <LabeledInput name="imapHost" label="IMAP host" defaultValue={preset.imapHost} optional />
              <LabeledInput name="imapPort" label="IMAP porta" defaultValue={preset.imapPort} optional />
              <LabeledSelect name="imapSecure" label="IMAP seguro" defaultValue={preset.imapSecure} options={[{ label: "Sim", value: "true" }, { label: "Nao", value: "false" }]} />
            </div>
          )}
          <Button className="w-full" variant="primary" type="submit">Salvar conta</Button>
        </form>
      </Card>
      <Card title="Contas conectadas" description="Teste SMTP/IMAP e sincronize a caixa de entrada quando houver IMAP.">
        <div className="space-y-3">
          <AccountGroup accounts={sharedAccounts} busy={props.busy} editingAccountId={editingAccountId} title="Caixa do time" onAction={props.onAction} onCancelEdit={() => setEditingAccountId(null)} onDelete={props.onDelete} onEdit={setEditingAccountId} onUpdate={async (id, event) => { await props.onUpdate(id, event); setEditingAccountId(null); }} />
          <AccountGroup accounts={personalAccounts} busy={props.busy} editingAccountId={editingAccountId} title="Minhas contas" onAction={props.onAction} onCancelEdit={() => setEditingAccountId(null)} onDelete={props.onDelete} onEdit={setEditingAccountId} onUpdate={async (id, event) => { await props.onUpdate(id, event); setEditingAccountId(null); }} />
          <AccountGroup accounts={marketingAccounts} busy={props.busy} editingAccountId={editingAccountId} title="Marketing" onAction={props.onAction} onCancelEdit={() => setEditingAccountId(null)} onDelete={props.onDelete} onEdit={setEditingAccountId} onUpdate={async (id, event) => { await props.onUpdate(id, event); setEditingAccountId(null); }} />
          {props.accounts.length === 0 ? <EmptyState title="Nenhuma conta criada." description="Adicione uma conta SMTP/IMAP ou uma conta marketing para comecar." /> : null}
        </div>
      </Card>
    </div>
  );
}

function AccountGroup(props: {
  accounts: EmailAccount[];
  busy: string;
  editingAccountId: string | null;
  title: string;
  onAction: (id: string, action: "test" | "sync") => void;
  onCancelEdit: () => void;
  onDelete: (id: string) => void;
  onEdit: (id: string) => void;
  onUpdate: (id: string, event: FormEvent<HTMLFormElement>) => void;
}) {
  if (props.accounts.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-text-subtle">{props.title}</h3>
      {props.accounts.map((account) => {
        const canSync = Boolean(account.imapHost) && account.type !== "marketing";
        return (
          <div className="rounded-lg border border-surface-border p-4" key={account.id}>
            {props.editingAccountId === account.id ? <AccountEditForm account={account} busy={props.busy.includes(account.id)} onCancel={props.onCancelEdit} onSubmit={(event) => props.onUpdate(account.id, event)} /> : <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{account.displayName || account.email}</div>
                <div className="text-sm text-text-muted">{account.email} · {accountTypeLabel(account.type)} · {account.status}</div>
                {account.lastError ? <div className="mt-1 text-xs text-red-600">{account.lastError}</div> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={props.busy.includes(account.id)} onClick={() => props.onAction(account.id, "test")}>Testar</Button>
                <Button disabled={props.busy.includes(account.id) || !canSync} title={canSync ? undefined : "Conta sem IMAP para sincronizar"} onClick={() => props.onAction(account.id, "sync")}>Sincronizar</Button>
                <Button disabled={props.busy.includes(account.id)} onClick={() => props.onEdit(account.id)}>Editar</Button>
                <Button variant="dangerSecondary" disabled={props.busy.includes(account.id)} onClick={() => props.onDelete(account.id)}>Excluir</Button>
              </div>
            </div>}
          </div>
        );
      })}
    </div>
  );
}

function AccountEditForm(props: { account: EmailAccount; busy: boolean; onCancel: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const account = props.account;
  return <form className="space-y-3" onSubmit={props.onSubmit}>
    <div className="grid gap-3 md:grid-cols-2">
      <LabeledSelect name="type" label="Visibilidade" defaultValue={account.type} options={[{ label: "Caixa do time", value: "shared" }, { label: "Minha caixa", value: "personal" }, { label: "Marketing", value: "marketing" }]} />
      <LabeledInput name="displayName" label="Nome exibido" defaultValue={account.displayName ?? ""} />
      <LabeledInput name="email" label="Email" defaultValue={account.email} type="email" />
      <LabeledInput name="replyTo" label="Reply-to" defaultValue={account.replyTo ?? ""} type="email" optional />
      <LabeledInput name="smtpUsername" label="SMTP usuario" defaultValue={account.smtpUsername ?? ""} optional />
      <LabeledInput name="smtpPassword" label="Nova senha SMTP" type="password" optional />
      <LabeledInput name="smtpHost" label="SMTP host" defaultValue={account.smtpHost ?? ""} optional />
      <LabeledInput name="smtpPort" label="SMTP porta" defaultValue={String(account.smtpPort ?? "")} optional />
      <LabeledSelect name="smtpSecure" label="SMTP seguro" defaultValue={account.smtpSecure === false ? "false" : "true"} options={[{ label: "Sim", value: "true" }, { label: "Nao", value: "false" }]} />
      <LabeledInput name="imapUsername" label="IMAP usuario" defaultValue={account.imapUsername ?? ""} optional />
      <LabeledInput name="imapPassword" label="Nova senha IMAP" type="password" optional />
      <LabeledInput name="imapHost" label="IMAP host" defaultValue={account.imapHost ?? ""} optional />
      <LabeledInput name="imapPort" label="IMAP porta" defaultValue={String(account.imapPort ?? "")} optional />
      <LabeledSelect name="imapSecure" label="IMAP seguro" defaultValue={account.imapSecure === false ? "false" : "true"} options={[{ label: "Sim", value: "true" }, { label: "Nao", value: "false" }]} />
    </div>
    <div className="flex justify-end gap-2">
      <Button onClick={props.onCancel}>Cancelar</Button>
      <Button variant="primary" disabled={props.busy} type="submit">Salvar</Button>
    </div>
  </form>;
}

function LabeledInput(props: { defaultValue?: string; label: string; name: string; optional?: boolean; placeholder?: string; type?: string }) {
  return <Field label={props.label}><Input defaultValue={props.defaultValue} name={props.name} placeholder={props.placeholder} required={!props.optional} type={props.type ?? "text"} /></Field>;
}

function LabeledSelect(props: { defaultValue?: string; label: string; name: string; onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void; options: Array<{ label: string; value: string }>; value?: string }) {
  return <Field label={props.label}><Select defaultValue={props.defaultValue} name={props.name} required value={props.value} onChange={props.onChange}><option value="">Selecionar</option>{props.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select></Field>;
}

function accountTypeLabel(type: string) {
  if (type === "shared") return "caixa do time";
  if (type === "personal") return "minha caixa";
  if (type === "marketing") return "marketing";
  return type;
}

export type { EmailAccount, PostalMarketingConfig };
