import { allocationClasses } from "./portfolioGoals.js";

// As cores ficam em Investments.css, com um tom para cada tema.
const slots = [1, 2, 3, 4, 5, 6].map((slot) => `var(--slot-${slot})`);

export const classNames = Object.fromEntries(allocationClasses);
/** Cada classe tem sempre a mesma cor, mesmo quando as outras somem da tela. */
export const classColors = {
  stocks: slots[0], fiis: slots[1], etfs: slots[2], "fixed-income": slots[3], treasury: slots[4], crypto: slots[5], other: "var(--slot-rest)",
};
export const paintSlices = (slices) => slices.map((slice, index) => ({
  ...slice, color: slice.key === "rest" ? "var(--slot-rest)" : slots[index] ?? "var(--slot-rest)",
}));
