/**
 * The element with `id`. Throws when it is missing.
 * Use for static IDs from app/index.html, and for runtime-created IDs only after their creator ran.
 * @param {string} id
 * @returns {HTMLElement}
 */
export function requireEl(id) {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Required element #${id} is missing from the page`);
  return el;
}

/**
 * The element with `id`, or null. Only for lookups classified optional in the registry (contracts/required-dom.md §4.3).
 * @param {string} id
 * @returns {HTMLElement|null}
 */
export function optionalEl(id) {
  return document.getElementById(id);
}
