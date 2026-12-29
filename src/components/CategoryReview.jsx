import { useMemo, useState } from "react";
import { groupUncategorized } from "../lib/categorize";
import { expenseCategories, formatMoney, incomeCategories } from "../lib/finance";

const pageSize = 12;

function CategoryReview({ onSave, transactions }) {
  const [isOpen, setIsOpen] = useState(false);
  const [choices, setChoices] = useState({});
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const groups = useMemo(() => groupUncategorized(transactions.filter((item) => !item.isPending)), [transactions]);
  const total = groups.reduce((sum, group) => sum + group.ids.length, 0);
  const suggested = groups.filter((group) => group.suggestion !== "Outros").length;
  const visible = groups.slice(0, visibleCount);
  const changes = visible
    .map((group) => ({ ...group, category: choices[group.key] ?? group.suggestion }))
    .filter((group) => group.category !== "Outros");

  if (total === 0) return null;

  async function handleSave() {
    setError("");
    setIsSaving(true);
    setError(await onSave(changes) ?? "");
    setIsSaving(false);
  }

  if (!isOpen) {
    return (
      <section className="review-banner">
        <p>
          <strong>{total} {total === 1 ? "lançamento está" : "lançamentos estão"} em &quot;Outros&quot;.</strong>{" "}
          {suggested > 0 ? `Tenho sugestão para ${suggested} ${suggested === 1 ? "lugar" : "lugares"}.` : "Escolha uma vez por lugar e o Moneta aprende."}
        </p>
        <button className="secondary-button" onClick={() => setIsOpen(true)} type="button">Organizar categorias</button>
      </section>
    );
  }

  return (
    <section className="panel category-review">
      <div className="panel-title-row">
        <div>
          <h2>Organizar categorias</h2>
          <p>Confira cada lugar. A escolha vale para todos os lançamentos dele, inclusive os próximos.</p>
        </div>
        <button className="text-button" onClick={() => setIsOpen(false)} type="button">Fechar</button>
      </div>
      {visible.map((group) => (
        <div className="review-row" key={group.key}>
          <div>
            <strong>{group.name}</strong>
            <span>
              {group.direction === "income" ? "Entrada" : "Saída"} · {group.ids.length} {group.ids.length === 1 ? "lançamento" : "lançamentos"} · {formatMoney(group.total)}
            </span>
          </div>
          <select
            aria-label={`Categoria de ${group.name}`}
            onChange={(event) => setChoices({ ...choices, [group.key]: event.target.value })}
            value={choices[group.key] ?? group.suggestion}
          >
            {(group.direction === "income" ? incomeCategories : [...expenseCategories, "Investimentos"])
              .map((category) => <option key={category} value={category}>{category === "Outros" ? "Deixar em Outros" : category}</option>)}
            {group.direction === "income" && <option value="Resgate">Resgate (não é receita)</option>}
          </select>
        </div>
      ))}
      {error && <p className="form-submit-error" role="alert">{error}</p>}
      <div className="form-actions">
        {groups.length > visibleCount && (
          <button className="secondary-button" onClick={() => setVisibleCount(visibleCount + pageSize)} type="button">
            Mostrar mais {Math.min(pageSize, groups.length - visibleCount)}
          </button>
        )}
        <button className="primary-button" disabled={isSaving || changes.length === 0} onClick={handleSave} type="button">
          {isSaving ? "Salvando..." : `Salvar ${changes.length} ${changes.length === 1 ? "lugar" : "lugares"}`}
        </button>
      </div>
    </section>
  );
}

export default CategoryReview;
