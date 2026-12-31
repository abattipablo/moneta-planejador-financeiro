import { useMemo, useState } from "react";
import { formatMoney } from "../lib/finance";
import { findPayers, guessPayers, readSharing } from "../lib/ownership";

/** Pergunta uma vez quem paga de volta. Os Pix dessas pessoas deixam de ser receita e descontam dos gastos. */
function PaybackPeople({ onSave, sharing, today, transactions }) {
  const { dismissed, people } = useMemo(() => readSharing(sharing), [sharing]);
  const payers = useMemo(() => findPayers(transactions, today), [today, transactions]);
  const [isOpen, setIsOpen] = useState(false);
  const [chosen, setChosen] = useState([]);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const known = new Set([...people.map((item) => item.key), ...dismissed]);
  const added = payers.filter((item) => !known.has(item.key));
  // Quem já foi marcado continua na lista mesmo se parar de mandar Pix.
  const options = [...payers, ...people.filter((person) => !payers.some((item) => item.key === person.key))];

  if (options.length === 0) return null;

  function open() {
    setChosen([...people.map((item) => item.key), ...guessPayers(transactions, added)]);
    setError("");
    setIsOpen(true);
  }

  async function handleSave() {
    setIsSaving(true);
    const isChosen = (item) => chosen.includes(item.key);
    const result = await onSave({
      people: options.filter(isChosen).map(({ key, name }) => ({ key, name })),
      dismissed: options.filter((item) => !isChosen(item)).map((item) => item.key),
    });
    setIsSaving(false);
    setError(result ?? "");
    if (!result) setIsOpen(false);
  }

  if (!isOpen) {
    return (
      <section className="review-banner payback-people">
        <p>
          {added.length > 0
            ? <><strong>Você compra coisas para outras pessoas?</strong> Diga quem te paga de volta, para o Moneta separar o que é gasto seu.</>
            : people.length > 0
              ? <><strong>Te {people.length === 1 ? "paga" : "pagam"} de volta:</strong> {people.map((item) => item.name.split(" ")[0]).join(", ")}. O que devolvem não conta como gasto seu.</>
              : "Ninguém marcado como quem te paga de volta."}
        </p>
        <button className="secondary-button" onClick={open} type="button">{added.length > 0 ? "Escolher pessoas" : "Alterar"}</button>
      </section>
    );
  }

  return (
    <section className="panel payback-people">
      <div className="panel-title-row">
        <div>
          <h2>Quem te paga de volta?</h2>
          <p>O Pix dessas pessoas deixa de contar como receita e desconta dos seus gastos. Não marque quem te paga por trabalho, aluguel ou venda.</p>
        </div>
        <button className="text-button" onClick={() => setIsOpen(false)} type="button">Fechar</button>
      </div>
      {options.map((item) => (
        <label className="alert-option" key={item.key}>
          <span>
            <strong>{item.name}</strong>
            <small>{item.count ? `${formatMoney(item.total)} em ${item.count} Pix nos últimos 4 meses` : "Nenhum Pix nos últimos 4 meses"}</small>
          </span>
          <input
            checked={chosen.includes(item.key)} type="checkbox"
            onChange={(event) => setChosen(event.target.checked ? [...chosen, item.key] : chosen.filter((key) => key !== item.key))}
          />
        </label>
      ))}
      {error && <p className="form-submit-error" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="primary-button" disabled={isSaving} onClick={handleSave} type="button">{isSaving ? "Salvando..." : "Salvar"}</button>
      </div>
    </section>
  );
}

export default PaybackPeople;
