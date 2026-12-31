// Traços de cada ícone em uma grade de 24 por 24. Os itens com `pages` abrem a primeira e mostram as outras em abas.
export const menuItems = [
  { label: "Visão Geral", icon: "M4 13h7V4H4zM13 20h7v-9h-7zM4 20h7v-4H4zM13 8h7V4h-7z", pages: ["Visão Geral", "Hoje"] },
  { label: "Lançamentos", icon: "M7 4v15M7 4 4 7M7 4l3 3M17 20V5M17 20l3-3M17 20l-3-3", pages: ["Lançamentos", "Recorrências", "Exportar"] },
  { label: "Contas", icon: "M4 7h14a2 2 0 0 1 2 2v9H4zM4 7l11-3v3M16 13.5h.01", pages: ["Contas", "Open Finance"] },
  { label: "Planejamento", icon: "M6 21V4M6 5h12l-3 4 3 4H6", pages: ["Orçamentos", "Metas", "Aposentadoria"] },
  { label: "Investimentos", icon: "M4 19h16M5 15l5-5 3 3 6-7M15 6h4v4" },
  { label: "Ferramentas", icon: "M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01" },
  { label: "Avisos", icon: "M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" },
];

export const getPages = (item) => item.pages ?? [item.label];
export const findMenuItem = (page) => menuItems.find((item) => getPages(item).includes(page));
