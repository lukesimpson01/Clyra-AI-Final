/** Distinguish a replacement instruction from an additive correction to a running task. */
export function extractReplacementInstruction(input: string): string | null {
  const clean = String(input || "").trim();
  const match = clean.match(
    /^(?:please\s+)?(?:stop|cancel|abandon|scrap)\s+(?:doing\s+that|that|this|the current task|the task)\s*(?:(?:,?\s*and\s+(?:then\s+|instead\s+)?|,?\s*instead\s+|,?\s*then\s+|[.!]\s+)(.+))$/i,
  );
  const replacement = match?.[1]?.trim();
  return replacement || null;
}

export function isExplicitStopInstruction(input: string): boolean {
  return /^(?:please\s+)?(?:stop|cancel|stop now|stop that|cancel that|stop this|cancel this|stop the task|cancel the task|stop the current task|cancel the current task|abandon the task|scrap the task)[.!]?$/i.test(String(input || "").trim());
}
