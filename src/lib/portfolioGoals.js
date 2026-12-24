export function projectPortfolio(initial, monthly, annualPercent, months) {
  const rate = (1 + annualPercent / 100) ** (1 / 12) - 1;
  let value = initial;
  for (let month = 0; month < months; month += 1) value = value * (1 + rate) + monthly;
  return value;
}

export const allocationClasses = [
  ["stocks", "Ações"], ["fiis", "FIIs"], ["etfs", "ETFs"], ["fixed-income", "Renda fixa"],
  ["treasury", "Tesouro Direto"], ["crypto", "Criptomoedas"], ["other", "Outros"],
];

/** Metas que ficavam só neste navegador. Servem para subir a primeira versão para a conta. */
export function readLocalGoals(userId) {
  try {
    const goals = JSON.parse(localStorage.getItem(`moneta-portfolio-goals:${userId}`));
    return goals && Object.keys(goals).length > 0 ? goals : null;
  } catch {
    return null;
  }
}
