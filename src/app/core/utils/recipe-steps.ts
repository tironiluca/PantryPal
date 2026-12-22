/**
 * A recipe's stored steps as a list. The recipe form stores a JSON array; an imported recipe
 * stores the site's instructions as plain text, one paragraph per step.
 */
export function recipeSteps(stored: string | null | undefined): string[] {
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    if (Array.isArray(parsed)) return parsed.filter((step): step is string => typeof step === 'string');
  } catch {
    // Plain text
  }
  return stored.split(/\n+/).map(step => step.trim()).filter(Boolean);
}
