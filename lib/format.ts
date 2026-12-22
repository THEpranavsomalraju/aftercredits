/** A score with one decimal place: 4 becomes "4.0". */
export function formatScore(score: number): string {
  return score.toFixed(1);
}

/** A count with thousands separators: 21906 becomes "21,906". */
export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}
