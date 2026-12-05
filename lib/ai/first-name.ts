/**
 * A pattern that finds a first name as a whole word, accented letters included (Zoë, José, Élodie),
 * so it can be taken out of text sent to the assistant. Null for a name too short to match safely.
 */
export function firstNamePattern(name: string): RegExp | null {
  const trimmed = name.trim();
  if (trimmed.length < 2) return null;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu");
}
