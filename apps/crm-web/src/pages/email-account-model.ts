export type AccountType = "personal" | "shared" | "marketing";

export interface EmailAccount {
  displayName?: string | null;
  email: string;
  id: string;
  imapHost?: string | null;
  imapPort?: number | null;
  imapSecure?: boolean | null;
  imapUsername?: string | null;
  lastError?: string | null;
  lastSyncAt?: string | null;
  replyTo?: string | null;
  smtpHost?: string | null;
  smtpPort?: number | null;
  smtpSecure?: boolean | null;
  smtpUsername?: string | null;
  status: string;
  type: AccountType;
}

export interface EmailProviderPreset {
  description: string;
  imapHost: string;
  imapPort: string;
  imapSecure: string;
  label: string;
  serverHostLabel?: string;
  smtpHost: string;
  smtpOnly?: boolean;
  smtpPort: string;
  smtpSecure: string;
  usesServerHost?: boolean;
}

export interface PostalMarketingConfig {
  defaultDomain?: string;
  enabled: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUsername?: string;
}

export const providerPresets: Record<string, EmailProviderPreset> = {
  brevo: {
    description: "Envio SMTP only. Use a chave SMTP do Brevo como senha.",
    imapHost: "",
    imapPort: "",
    imapSecure: "true",
    label: "Brevo SMTP only",
    smtpHost: "smtp-relay.brevo.com",
    smtpOnly: true,
    smtpPort: "587",
    smtpSecure: "false",
  },
  cpanel: {
    description: "Use o servidor informado pelo painel de hospedagem. Normalmente o usuario e o email completo.",
    imapHost: "",
    imapPort: "993",
    imapSecure: "true",
    label: "cPanel / Hostinger / generic IMAP",
    serverHostLabel: "Servidor de email",
    smtpHost: "",
    smtpPort: "587",
    smtpSecure: "false",
    usesServerHost: true,
  },
  custom: {
    description: "Preencha os dados manuais do seu provedor.",
    imapHost: "",
    imapPort: "993",
    imapSecure: "true",
    label: "Manual / outro provedor",
    smtpHost: "",
    smtpPort: "587",
    smtpSecure: "false",
  },
  google: {
    description: "Pode exigir senha de app se a conta usa 2FA.",
    imapHost: "imap.gmail.com",
    imapPort: "993",
    imapSecure: "true",
    label: "Google Workspace / Gmail",
    smtpHost: "smtp.gmail.com",
    smtpPort: "587",
    smtpSecure: "false",
  },
  microsoft: {
    description: "Pode exigir permissao de SMTP autenticado na conta Microsoft 365.",
    imapHost: "outlook.office365.com",
    imapPort: "993",
    imapSecure: "true",
    label: "Microsoft 365 / Outlook",
    smtpHost: "smtp.office365.com",
    smtpPort: "587",
    smtpSecure: "false",
  },
  mailcow: {
    description: "Servidor proprio/open-source. Informe o host publico do Mailcow, como mail.seudominio.com.",
    imapHost: "",
    imapPort: "993",
    imapSecure: "true",
    label: "Mailcow / servidor proprio",
    serverHostLabel: "Host do Mailcow",
    smtpHost: "",
    smtpPort: "587",
    smtpSecure: "false",
    usesServerHost: true,
  },
  mailgun: {
    description: "Envio SMTP only. Mailgun nao sincroniza inbox IMAP tradicional.",
    imapHost: "",
    imapPort: "",
    imapSecure: "true",
    label: "Mailgun SMTP only",
    smtpHost: "smtp.mailgun.org",
    smtpOnly: true,
    smtpPort: "587",
    smtpSecure: "false",
  },
  postal: {
    description: "Postal self-hosted para marketing. Para SMTP manual, use usuario x e senha igual a KEY da credencial Postal. O campo Name no Postal e apenas um apelido. Nao usa IMAP.",
    imapHost: "",
    imapPort: "",
    imapSecure: "true",
    label: "Postal marketing SMTP",
    serverHostLabel: "Host SMTP do Postal",
    smtpHost: "",
    smtpOnly: true,
    smtpPort: "587",
    smtpSecure: "false",
    usesServerHost: true,
  },
  titan: {
    description: "Email Titan usado por HostGator. Normalmente usuario SMTP/IMAP e o email completo.",
    imapHost: "imap.titan.email",
    imapPort: "993",
    imapSecure: "true",
    label: "Titan / HostGator",
    smtpHost: "smtp.titan.email",
    smtpPort: "465",
    smtpSecure: "true",
  },
  ses: {
    description: "Envio SMTP only. Use as credenciais SMTP geradas no Amazon SES.",
    imapHost: "",
    imapPort: "",
    imapSecure: "true",
    label: "Amazon SES SMTP only",
    smtpHost: "email-smtp.us-east-1.amazonaws.com",
    smtpOnly: true,
    smtpPort: "587",
    smtpSecure: "false",
  },
  sendgrid: {
    description: "Envio SMTP only. Usuario geralmente e apikey e a senha e a API key.",
    imapHost: "",
    imapPort: "",
    imapSecure: "true",
    label: "SendGrid SMTP only",
    smtpHost: "smtp.sendgrid.net",
    smtpOnly: true,
    smtpPort: "587",
    smtpSecure: "false",
  },
  zoho: {
    description: "Pode exigir senha de app se a conta usa 2FA.",
    imapHost: "imap.zoho.com",
    imapPort: "993",
    imapSecure: "true",
    label: "Zoho Mail",
    smtpHost: "smtp.zoho.com",
    smtpPort: "465",
    smtpSecure: "true",
  },
};
