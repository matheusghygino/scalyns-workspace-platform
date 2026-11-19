import { isTechnicalContactName } from "../../shared/contact-name.js";

/** Quo v1 contact fields are nested under defaultFields. Field names such as
 * phoneNumbers[].name are labels ("mobile"), never a customer's name. */
export interface QuoContact {
  id?: string;
  externalId?: string | null;
  source?: string | null;
  defaultFields?: {
    firstName?: string | null;
    lastName?: string | null;
    company?: string | null;
    phoneNumbers?: unknown[];
    emails?: unknown[];
  } | null;
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  phoneNumber?: string | null;
  phoneNumbers?: unknown[];
  email?: string | null;
  emails?: unknown[];
  avatarUrl?: string | null;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function value(item: unknown, keys: string[]) {
  if (typeof item === "string") return text(item);
  if (!item || typeof item !== "object") return undefined;
  const row = item as Record<string, unknown>;
  return keys.map((key) => text(row[key])).find(Boolean);
}

export function quoIdentityFromContact(contact: QuoContact) {
  const fields = contact.defaultFields;
  const firstName = text(fields?.firstName) ?? text(contact.firstName);
  const lastName = text(fields?.lastName) ?? text(contact.lastName);
  const phones = [...new Set([
    ...(fields?.phoneNumbers ?? contact.phoneNumbers ?? []).map((item) => value(item, ["value", "number", "phoneNumber", "phone"])),
    text(contact.phone), text(contact.phoneNumber),
  ].filter((phone): phone is string => Boolean(phone && /^\+?[\d\s().-]+$/.test(phone) && phone.replace(/\D/g, "").length >= 7)))];
  const emails = [...new Set([
    ...(fields?.emails ?? contact.emails ?? []).map((item) => value(item, ["value", "email", "address"])), text(contact.email),
  ].filter((email): email is string => Boolean(email?.includes("@"))).map((email) => email.toLowerCase()))];
  const phone = phones[0];
  const email = emails[0];
  const rawName = text([firstName, lastName].filter(Boolean).join(" ")) ?? text(contact.name) ?? text(fields?.company);
  const name = isTechnicalContactName(rawName, phone) ? undefined : rawName;
  return {
    externalId: text(contact.id) ?? text(contact.externalId) ?? (phone ? `phone:${phone.replace(/\D/g, "")}` : email ? `email:${email}` : undefined),
    displayName: name ?? phone ?? email,
    name, firstName, lastName, phone, phones, email, emails,
    avatarUrl: text(contact.avatarUrl), source: text(contact.source),
  };
}

export function isPhoneFallbackName(name: string | null | undefined, phone: string | null | undefined): boolean {
  return isTechnicalContactName(name, phone);
}
