export interface ParsedSlackLeadMessage {
  address: string;
  name: string;
  phone: string;
  fields: Record<string, string>;
}

export interface SlackLeadFieldLabels {
  address?: string;
  name?: string;
  phone?: string;
}

export interface SlackLeadFieldMapping {
  label: string;
  target: string;
}

export interface ParsedSlackLeadFields {
  fields: Record<string, string>;
  values: Record<string, string>;
}

const keyAliases: Record<string, keyof Pick<ParsedSlackLeadMessage, "address" | "name" | "phone">> = {
  address: "address",
  cliente: "name",
  endereco: "address",
  end: "address",
  name: "name",
  nome: "name",
  numero: "phone",
  celular: "phone",
  tel: "phone",
  phone: "phone",
  telefone: "phone",
};

export function parseSlackLeadMessage(text: string, labels: SlackLeadFieldLabels = {}): ParsedSlackLeadMessage | null {
  const fields = parseSlackFields(text, defaultMappings(labels).map((mapping) => mapping.label));
  const customAliases = customKeyAliases(labels);

  const name = findAliasedValue(fields, "name", customAliases);
  const phone = findAliasedValue(fields, "phone", customAliases);
  const address = findAliasedValue(fields, "address", customAliases);
  if (!name || !phone || !address) return null;

  return { address, fields, name, phone };
}

export function parseSlackLeadFields(text: string, mappings: SlackLeadFieldMapping[], labels: SlackLeadFieldLabels = {}): ParsedSlackLeadFields | null {
  const allMappings = defaultMappings(labels).concat(mappings);
  const fields = parseSlackFields(text, allMappings.map((mapping) => mapping.label));
  const values: Record<string, string> = {};

  for (const mapping of allMappings) {
    const label = normalizeKey(mapping.label);
    if (!label || !mapping.target || values[mapping.target]) continue;
    const value = fields[label];
    if (value) values[mapping.target] = value;
  }

  return Object.keys(values).length > 0 ? { fields, values } : null;
}

function parseSlackFields(text: string, labels: string[]) {
  const fields: Record<string, string> = {};
  for (const line of splitSlackFieldLines(text, labels)) {
    const match = /^\s*([^:]+):\s*(.+?)\s*$/.exec(line);
    if (!match) continue;
    const key = normalizeKey(match[1] ?? "");
    const value = cleanSlackValue(match[2] ?? "");
    if (key && value) fields[key] = value;
  }
  return fields;
}

function splitSlackFieldLines(text: string, labels: string[]) {
  const uniqueLabels = Array.from(new Set(labels.map(normalizeKey).filter(Boolean))).sort((a, b) => b.length - a.length);
  const normalizedLabels = uniqueLabels.map(labelPattern);
  const fieldStart = normalizedLabels.length > 0 ? new RegExp(`(^|\\s)(${normalizedLabels.join("|")}):`, "gi") : null;

  return text.split(/\r?\n/).flatMap((line) => {
    if (!fieldStart) return [line];
    return line.replace(fieldStart, (match, prefix, label) => `${prefix ? "\n" : ""}${label}:`).split("\n").map((item) => item.trim()).filter(Boolean);
  });
}

function cleanSlackValue(value: string) {
  return value
    .trim()
    .replace(/<mailto:([^|>]+)\|([^>]+)>/gi, "$2")
    .replace(/<tel:([^|>]+)\|([^>]+)>/gi, "$2")
    .replace(/<[^|>]+\|([^>]+)>/g, "$1")
    .replace(/<mailto:([^>]+)>/gi, "$1")
    .replace(/<tel:([^>]+)>/gi, "$1")
    .trim();
}

function defaultMappings(labels: SlackLeadFieldLabels): SlackLeadFieldMapping[] {
  return [
    { label: labels.name || "name", target: "contact.fullName" },
    { label: labels.phone || "phone", target: "contact.phone" },
    { label: labels.address || "address", target: "contact.address.street" },
    { label: "cliente", target: "contact.fullName" },
    { label: "nome", target: "contact.fullName" },
    { label: "celular", target: "contact.phone" },
    { label: "nro", target: "contact.phone" },
    { label: "numero", target: "contact.phone" },
    { label: "tel", target: "contact.phone" },
    { label: "telefone", target: "contact.phone" },
    { label: "addr", target: "contact.address.street" },
    { label: "end", target: "contact.address.street" },
    { label: "endereco", target: "contact.address.street" },
    { label: "email", target: "contact.email" },
    { label: "cep", target: "contact.address.postalCode" },
    { label: "zip", target: "contact.address.postalCode" },
    { label: "postal_code", target: "contact.address.postalCode" },
    { label: "postal code", target: "contact.address.postalCode" },
    { label: "codigo postal", target: "contact.address.postalCode" },
    { label: "cidade", target: "contact.address.city" },
    { label: "city", target: "contact.address.city" },
    { label: "estado", target: "contact.address.state" },
    { label: "state", target: "contact.address.state" },
    { label: "pais", target: "contact.address.country" },
    { label: "country", target: "contact.address.country" },
    { label: "valor", target: "lead.valueAmount" },
    { label: "value", target: "lead.valueAmount" },
    { label: "origem", target: "lead.source" },
    { label: "source", target: "lead.source" },
    { label: "descricao", target: "lead.description" },
    { label: "description", target: "lead.description" },
    { label: "tags", target: "lead.tags" },
  ];
}

function findAliasedValue(fields: Record<string, string>, target: "address" | "name" | "phone", customAliases: Record<string, "address" | "name" | "phone">) {
  for (const [key, value] of Object.entries(fields)) {
    if ((customAliases[key] ?? keyAliases[key]) === target) return value;
  }
  return undefined;
}

function customKeyAliases(labels: SlackLeadFieldLabels) {
  const aliases: Record<string, "address" | "name" | "phone"> = {};
  if (labels.name) aliases[normalizeKey(labels.name)] = "name";
  if (labels.phone) aliases[normalizeKey(labels.phone)] = "phone";
  if (labels.address) aliases[normalizeKey(labels.address)] = "address";
  return aliases;
}

function normalizeKey(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9_ -]/g, "").replace(/\s+/g, "_");
}

function labelPattern(label: string) {
  return label.split("").map((char) => {
    if (char === "_" || char === " " || char === "-") return "[\\s_-]+";
    if (char === "a") return "[aáàâãä]";
    if (char === "c") return "[cç]";
    if (char === "e") return "[eéèêë]";
    if (char === "i") return "[iíìîï]";
    if (char === "o") return "[oóòôõö]";
    if (char === "u") return "[uúùûü]";
    return char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("");
}
