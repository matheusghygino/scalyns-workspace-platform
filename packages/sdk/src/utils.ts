interface HasName {
  firstName?: string | null;
  lastName?: string | null;
  fullName?: string | null;
}

export function displayName(person: HasName | null | undefined): string {
  if (!person) return "-";
  const combined = [person.firstName, person.lastName].filter(Boolean).join(" ");
  if (combined.trim()) return combined.trim();
  return person.fullName ?? "-";
}

const defaultTagColors: Record<string, string> = {
  hot: "#ef4444",
  warm: "#f59e0b",
  cold: "#3b82f6",
};

export interface ParsedTag {
  name: string;
  color: string;
}

export function parseTag(tag: string): ParsedTag {
  const parts = tag.split("::");
  const name = parts[0]!;
  const hex = parts[1];
  if (hex) return { name, color: hex };
  const defaultColor = defaultTagColors[name.toLowerCase()];
  return { name, color: defaultColor ?? "#94a3b8" };
}

export function formatTag(name: string, color: string): string {
  return `${name}::${color}`;
}
