/**
 * Returns the current date in the user's time zone as YYYY-MM-DD, as expected in `urldate`.
 *
 * `Date.toISOString` is not suitable: it uses UTC, which may already be on another day, and includes
 * the time, which the BibTeX translator removes only partially.
 */
export function getAccessDate() {
  const now = new Date();
  const pad = (number, length) => String(number).padStart(length, "0");
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`;
}
