import { findMenuItem, menuItems } from "../lib/menuItems.js";

const shortcuts = [["Visão Geral", "Início"], ["Lançamentos", "Lançamentos"], ["Investimentos", "Investir"], ["Contas", "Contas"]];

/** Barra de atalhos do celular. As outras páginas ficam no menu. */
function BottomNav({ activePage, onNavigate, onOpenMenu }) {
  const activeItem = findMenuItem(activePage).label;
  const isShortcut = shortcuts.some(([page]) => page === activeItem);

  return (
    <nav aria-label="Atalhos" className="bottom-nav">
      {shortcuts.map(([page, label]) => (
        <button
          aria-current={activeItem === page ? "page" : undefined}
          aria-label={page}
          key={page}
          onClick={() => onNavigate(page)}
          type="button"
        >
          <svg aria-hidden="true" className="nav-icon" viewBox="0 0 24 24"><path d={menuItems.find((item) => item.label === page).icon} /></svg>
          {label}
        </button>
      ))}
      <button className={isShortcut ? undefined : "is-current"} onClick={onOpenMenu} type="button">
        <svg aria-hidden="true" className="nav-icon" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        Mais
      </button>
    </nav>
  );
}

export default BottomNav;
