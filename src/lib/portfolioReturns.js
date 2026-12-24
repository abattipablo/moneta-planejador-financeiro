const dateKey = (date) => date.toISOString().slice(0, 10);

export function buildPortfolioReturns(snapshots, flows, today) {
  const ordered = snapshots.filter((row) => row.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const indexes = new Map(ordered.map((row, index) => [row.date, index]));
  const netByDate = new Map();
  const missingDates = new Set();
  for (const flow of flows) {
    if (!ordered.length || flow.date <= ordered[0].date || flow.date > ordered.at(-1).date) continue;
    netByDate.set(flow.date, (netByDate.get(flow.date) ?? 0) + (flow.type === "deposit" ? flow.amount : -flow.amount));
    if (!indexes.has(flow.date)) missingDates.add(flow.date);
  }
  const missing = [...missingDates].sort();
  const logFactors = [0];
  const zeroFactors = [0];
  const breaks = [0];
  let gap = 0;
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    while (missing[gap] && missing[gap] <= previous.date) gap += 1;
    // Saldo de fechamento inclui o fluxo; removê-lo isola o desempenho.
    const beforeFlow = current.amount - (netByDate.get(current.date) ?? 0);
    const factor = beforeFlow / previous.amount;
    const invalid = previous.amount <= 0 || !Number.isFinite(factor) || factor < 0 || (missing[gap] && missing[gap] < current.date);
    breaks[index] = breaks[index - 1] + (invalid ? 1 : 0);
    logFactors[index] = invalid ? 0 : logFactors[index - 1] + (factor > 0 ? Math.log(factor) : 0);
    zeroFactors[index] = invalid ? 0 : zeroFactors[index - 1] + (factor === 0 ? 1 : 0);
  }
  function between(start, end) {
    const a = indexes.get(start);
    const b = indexes.get(end);
    if (a == null || b == null || a >= b || breaks[a] !== breaks[b]) return null;
    if (zeroFactors[b] !== zeroFactors[a]) return -1;
    const result = Math.expm1(logFactors[b] - logFactors[a]);
    return Number.isFinite(result) ? result : null;
  }
  const [year, month] = today.split("-").map(Number);
  const endOfMonth = (offset) => dateKey(new Date(Date.UTC(year, month + offset, 0)));
  const latest = ordered.at(-1)?.date;
  const first = ordered[0]?.date;
  const lastClosed = endOfMonth(-1);
  const rows = [];
  if (first && latest) {
    for (let offset = -1; endOfMonth(offset) > first; offset -= 1) {
      const end = endOfMonth(offset);
      if (end > latest) continue;
      rows.push({ end, monthly: between(endOfMonth(offset - 1), end), year: between(`${Number(end.slice(0, 4)) - 1}-12-31`, end), cumulative: between(first, end) });
    }
  }
  return {
    first, latest, missingDates: missing, rows, snapshotCount: ordered.length,
    datedReturns: ordered.slice(1).map(({ date }, index) => ({
      date, cumulative: between(first, date), interval: between(ordered[index].date, date),
    })),
    month: between(endOfMonth(-2), lastClosed),
    year: latest?.startsWith(String(year)) ? between(`${year - 1}-12-31`, latest) : null,
    trailing: between(endOfMonth(-13), lastClosed),
    cumulative: between(first, latest),
  };
}
