import { findMenuItem, getPages } from "../lib/menuItems.js";

/** Páginas do mesmo assunto, que dividem um item do menu. */
function PageTabs({ activePage, onNavigate }) {
  const item = findMenuItem(activePage);
  const pages = getPages(item);
  if (pages.length < 2) return null;

  return (
    <nav aria-label={`Páginas de ${item.label}`} className="page-tabs">
      {pages.map((page) => (
        <button
          aria-current={activePage === page ? "page" : undefined}
          className={activePage === page ? "entry-tab active" : "entry-tab"}
          key={page}
          onClick={() => onNavigate(page)}
          type="button"
        >
          {page}
        </button>
      ))}
    </nav>
  );
}

export default PageTabs;
