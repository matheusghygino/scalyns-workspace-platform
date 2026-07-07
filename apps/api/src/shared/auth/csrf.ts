import { createHmac, timingSafeEqual } from "node:crypto";

const mutableMethods = new Set(["POST", "PATCH", "PUT", "DELETE"]);

export function isMutableMethod(method: string | undefined): boolean {
  return mutableMethods.has(method ?? "");
}

export function createCsrfToken(input: { csrfSecret: string; sessionId: string; userId: string }): string {
  return createHmac("sha256", input.csrfSecret).update(`${input.sessionId}:${input.userId}`).digest("base64url");
}

export function verifyCsrfToken(input: { actualToken: string | undefined; csrfSecret: string; expectedSessionId: string; expectedUserId: string }): boolean {
  if (!input.actualToken) {
    return false;
  }

  const expectedToken = createCsrfToken({ csrfSecret: input.csrfSecret, sessionId: input.expectedSessionId, userId: input.expectedUserId });
  const actual = Buffer.from(input.actualToken);
  const expected = Buffer.from(expectedToken);

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
