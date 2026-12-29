export function resolveInitialPrompt(
  args: { brandKitId?: string; glossary?: string[]; initialPrompt?: string },
  ctx: { brandKits: { get: (id: string) => { glossary?: string[] } | undefined } }
): string | undefined {
  const kit = args.brandKitId ? ctx.brandKits.get(args.brandKitId) : undefined;
  const terms = [...(kit?.glossary ?? []), ...(args.glossary ?? [])].filter((t) => t.trim().length > 0);
  const parts: string[] = [];
  if (args.initialPrompt?.trim()) parts.push(args.initialPrompt.trim());
  if (terms.length > 0) {
    parts.push(`Termos e nomes importantes: ${Array.from(new Set(terms)).join(', ')}.`);
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}
