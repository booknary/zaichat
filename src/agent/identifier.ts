// A short, unexplained identifier should not imply a research discipline.
export function shortIdentifier(text: string): string | undefined {
  const clean = text
    .trim()
    .replace(/^(?:请)?(?:查找|找一下|搜索|检索|查询|找|search for|find)\s*/iu, "")
    .replace(/(?:相关的?文献|相关的?论文)?[?？。!！]*$/u, "")
    .trim();
  if (clean.length > 40 || !/[A-Z].*[A-Z]/.test(clean)) return;
  return /^(?:[A-Z][A-Z0-9]{2,}|[A-Za-z][A-Za-z0-9]+(?:[-‐‑‒–—−﹣－ ][A-Za-z0-9]+){1,3}|[A-Z][a-z]+[A-Z][a-zA-Z0-9]*)$/u.test(
    clean,
  )
    ? clean
    : undefined;
}

// Report only what is visible in delivered evidence. Leave retrieval and offsets intact.
export function identifierMatch(identifier: string, text: string) {
  if (!/^[a-zA-Z0-9‐‑‒–—−﹣－ -]{1,40}$/u.test(identifier)) return "none";
  const pattern = identifier.split(/[-‐‑‒–—−﹣－ ]/u).join("[-‐‑‒–—−﹣－\\s]+");
  const hits = text.matchAll(
    new RegExp("(?<![A-Za-z0-9])" + pattern + "(?![A-Za-z0-9])", "giu"),
  );
  let variant = false;
  for (const hit of hits) {
    if (hit[0].toLowerCase() === identifier.toLowerCase()) return "literal";
    variant = true;
  }
  return variant ? "separator-variant" : "none";
}
