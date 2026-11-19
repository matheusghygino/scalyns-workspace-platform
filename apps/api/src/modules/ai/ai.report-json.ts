export function parseDeepSeekJson(value: string | undefined): unknown | null {
  if (!value?.trim()) return null;
  const candidates = [value.trim()];
  for (const match of value.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) candidates.push(match[1]!.trim());
  const start = value.indexOf("{"), end = value.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(value.slice(start, end + 1));
  for (const candidate of candidates) {
    try { return JSON.parse(candidate); } catch { /* Try the next representation. */ }
  }
  return null;
}
