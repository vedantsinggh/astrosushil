/** Converts the catalog's ASCII category names to their canonical URL slug. */
export function slugifyCategoryName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '-');
}

/** Best-effort display title for a direct category URL visit. */
export function unslugifyCategoryName(slug: string): string {
  return slug
    .split('-')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}
