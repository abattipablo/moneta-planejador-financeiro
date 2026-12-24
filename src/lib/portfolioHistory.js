function toCents(amount) {
  return Math.round(amount * 100);
}

function fromCents(amount) {
  return amount / 100;
}

function monthKey(offset) {
  const year = Math.floor(offset / 12);
  return `${year.toString().padStart(4, "0")}-${String(offset % 12 + 1).padStart(2, "0")}`;
}

export function summarizePayments(payments, today) {
  const currentMonth = today.slice(0, 7);
  const [year, month] = currentMonth.split("-").map(Number);
  const currentOffset = year * 12 + month - 1;
  const startMonth = monthKey(currentOffset - 11);
  const months = new Map(Array.from({ length: 12 }, (_, index) => {
    const key = monthKey(currentOffset - 11 + index);
    return [key, { key, received: 0, announced: 0 }];
  }));

  let monthTotal = 0;
  let yearTotal = 0;
  let trailingTotal = 0;
  let allTotal = 0;
  let announcedTotal = 0;

  for (const { paymentDate, status, amount } of payments) {
    const key = paymentDate.slice(0, 7);
    const cents = toCents(amount);
    if (status === "announced") {
      announcedTotal += cents;
      if (key < startMonth) continue;
      const entry = months.get(key) ?? { key, received: 0, announced: 0 };
      entry.announced += cents;
      months.set(key, entry);
      continue;
    }
    if (status !== "received" || paymentDate > today) continue;
    allTotal += cents;
    if (key === currentMonth) monthTotal += cents;
    if (key.startsWith(`${year}-`)) yearTotal += cents;
    if (key >= startMonth) {
      trailingTotal += cents;
      months.get(key).received += cents;
    }
  }

  return {
    monthTotal: fromCents(monthTotal),
    yearTotal: fromCents(yearTotal),
    trailingTotal: fromCents(trailingTotal),
    trailingAverage: fromCents(Math.round(trailingTotal / 12)),
    allTotal: fromCents(allTotal),
    announcedTotal: fromCents(announcedTotal),
    months: Array.from(months.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(({ key, received, announced }) => ({
        key,
        received: fromCents(received),
        announced: fromCents(announced),
      })),
  };
}

export function buildWealthTimeline(snapshots, flows) {
  if (snapshots.length === 0) return { points: [] };

  const sortedSnapshots = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
  const sortedFlows = [...flows].sort((a, b) => a.date.localeCompare(b.date));
  const baseline = sortedSnapshots[0];
  const baselineAmount = toCents(baseline.amount);
  let flowIndex = 0;
  let netFlows = 0;
  const points = [];

  // O primeiro saldo é a fotografia de fechamento do dia e já contém seus fluxos.
  while (flowIndex < sortedFlows.length && sortedFlows[flowIndex].date <= baseline.date) {
    flowIndex += 1;
  }

  for (const snapshot of sortedSnapshots) {
    while (flowIndex < sortedFlows.length && sortedFlows[flowIndex].date <= snapshot.date) {
      const flow = sortedFlows[flowIndex];
      if (flow.type === "deposit") netFlows += toCents(flow.amount);
      if (flow.type === "withdrawal") netFlows -= toCents(flow.amount);
      flowIndex += 1;
    }

    const amount = toCents(snapshot.amount);
    points.push({
      date: snapshot.date,
      amount: fromCents(amount),
      netFlows: fromCents(netFlows),
      growth: fromCents(amount - baselineAmount - netFlows),
    });
  }

  return { points };
}
