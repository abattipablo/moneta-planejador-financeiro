const nextMonth = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 7);

/** Metas de um tipo, da menor para a maior. A meta única das versões antigas entra na lista. */
export function getMilestones(goals, kind) {
  return [...new Set([...(goals.milestones?.[kind] ?? []), goals[kind]])].filter((target) => target > 0).sort((first, second) => first - second);
}

export function setMilestones(goals, kind, targets) {
  return { ...goals, milestones: { ...goals.milestones, [kind]: targets }, [kind]: null };
}

/** Média dos últimos 12 meses em cada mês, desde o primeiro provento recebido. */
export function buildAverageHistory(payments, today) {
  const months = new Map();
  for (const { amount, paymentDate, status } of payments) {
    if (status !== "received" || paymentDate > today) continue;
    const month = paymentDate.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + Math.round(amount * 100));
  }
  const first = [...months.keys()].sort()[0];
  const received = [];
  const history = [];
  for (let month = first; month && month <= today.slice(0, 7); month = nextMonth(month)) {
    received.push(months.get(month) ?? 0);
    history.push({ month, value: Math.round(received.slice(-12).reduce((total, cents) => total + cents, 0) / 12) / 100 });
  }
  return history;
}

/** Separa as metas já batidas, com o mês em que isso aconteceu. Bater uma vez basta, mesmo que o valor caia depois. */
export function splitMilestones(targets, history, current, today) {
  const active = [];
  const done = [];
  for (const target of targets) {
    const month = history.find((item) => item.value >= target)?.month ?? (current >= target ? today.slice(0, 7) : null);
    if (month) done.push({ target, month });
    else active.push(target);
  }
  return { active, done };
}
