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

export function readPortfolioGoals(userId) {
  try {
    return JSON.parse(localStorage.getItem(`moneta-portfolio-goals:${userId}`)) ?? {};
  } catch {
    return {};
  }
}

export function savePortfolioGoals(userId, goals) {
  localStorage.setItem(`moneta-portfolio-goals:${userId}`, JSON.stringify(goals));
}
