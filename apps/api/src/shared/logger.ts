export interface Logger {
  info(message: string): void;
  error(message: string, error?: unknown): void;
}

export function createLogger(scope: string): Logger {
  return {
    info(message) {
      console.info(`[${scope}] ${message}`);
    },
    error(message, error) {
      console.error(`[${scope}] ${message}`, safeLogValue(error));
    },
  };
}

/** Database/SDK errors can embed requests, SQL parameters and ciphertext. Log codes, not their bodies. */
function safeLogValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return "";
  if (depth > 5) return "[redacted]";
  if (value instanceof Error) {
    const code = "code" in value && typeof value.code === "string" && /^[A-Z0-9_]{1,80}$/i.test(value.code) ? value.code : undefined;
    return { name: value.name, code };
  }
  if (Array.isArray(value)) return value.map((entry) => safeLogValue(entry, depth + 1));
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, /secret|password|token|authorization|cookie|api.?key|webhook.?key|signing.?key|raw.?body|payload|query|params|^body$/i.test(key) ? "[redacted]" : safeLogValue(entry, depth + 1)]));
  return value;
}
