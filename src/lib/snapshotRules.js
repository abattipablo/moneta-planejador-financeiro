export const priceTolerance = 5;
export const maxSnapshotDays = 1;

/** A busca salva ainda serve? Vence com o tempo ou quando o preço anda mais que a tolerância. */
export function isSnapshotValid(snapshot, price, now) {
  const saved = snapshot?.asset?.price;
  const age = now - Date.parse(snapshot?.savedAt);
  if (!(saved > 0) || !(age >= 0 && age < maxSnapshotDays * 86400000)) return false;
  return Math.abs(price - saved) <= saved * priceTolerance / 100;
}
