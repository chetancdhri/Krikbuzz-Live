/**
 * Grounding guards for LLM output. The model may only restate numbers that
 * appear in the verified facts we gave it; anything else is rejected and the
 * deterministic text is used instead.
 */
// Spelled-out numbers count too ("ten overs", "a half-century"). "one" is left out: it is mostly
// not a statistic ("one of the best", "pushed for one" is already a fact of the ball).
const WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  'half-century': 50, century: 100, double: 2, treble: 3, hundreds: 100,
};
// "four" and "six" are also the names of boundaries, so they only count when followed by a counted noun.
const COUNT_NOUN = /^\s+(?:runs?|wickets?|overs?|balls?|deliveries|boundar(?:y|ies)|sixes|fours|maidens?|extras?|wides?|catches|dots?)\b/i;

export function numbersIn(text: string): string[] {
  const out = (text.match(/\d+(?:\.\d+)?/g) ?? []).map(normalizeNumber);
  for (const m of text.matchAll(/\b(half-century|[a-z]+)\b/gi)) {
    const w = m[1].toLowerCase();
    const n = WORDS[w];
    if (n == null) continue;
    if ((w === 'four' || w === 'six' || w === 'double' || w === 'treble') && !COUNT_NOUN.test(text.slice(m.index! + m[0].length))) continue;
    out.push(String(n));
  }
  return out;
}

function normalizeNumber(n: string): string {
  return n.includes('.') ? String(Number(n)) : String(parseInt(n, 10));
}

export function allowedNumbers(...sources: unknown[]): Set<string> {
  const set = new Set<string>();
  const walk = (v: unknown) => {
    if (v == null) return;
    if (typeof v === 'number') {
      set.add(normalizeNumber(String(v)));
      // allow "12.3" written as overs pieces "12" and "3"
      for (const x of numbersIn(String(v))) set.add(x);
    } else if (typeof v === 'string') {
      for (const x of numbersIn(v)) set.add(x);
      // "12.3" also allows "12" and "3"
      for (const part of v.match(/\d+/g) ?? []) set.add(normalizeNumber(part));
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(walk);
  };
  sources.forEach(walk);
  return set;
}

export function isGrounded(text: string, allowed: Set<string>): boolean {
  return numbersIn(text).every((n) => allowed.has(n));
}

export function cleanOneLine(text: string, max = 240): string {
  return text.replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').slice(0, max).trim();
}
