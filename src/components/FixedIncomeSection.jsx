import { useEffect, useId, useState } from "react";
import { getBondName } from "../lib/bondName";
import { callMarketData } from "../lib/useMarketData";
import { formatMoney, formatPercent, getTone } from "../lib/portfolioFormat";
import ConfirmDialog from "./ConfirmDialog";
import NumberInput from "./NumberInput";
import { Change } from "./PortfolioParts";

const categories = ["Tesouro Direto", "CDB", "LCI/LCA", "Debênture", "Outro"];
const indexers = ["Selic", "CDI", "IPCA", "Prefixado", "Outro"];

function getToday() {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function formatDate(date) {
  if (!date) return "Sem vencimento";
  return new Intl.DateTimeFormat("pt-BR").format(new Date(`${date}T12:00:00`));
}

const emptyForm = {
  name: "",
  category: "Tesouro Direto",
  issuer: "Tesouro Nacional",
  indexer: "Selic",
  annualRate: "",
  indexPercent: "100",
  amountInvested: "",
  currentAmount: "",
  purchaseDate: "",
  maturityDate: "",
  liquidity: "",
};

const fixedForm = { ...emptyForm, category: "CDB", issuer: "", indexer: "CDI" };
const getIndexer = (title) => (/selic/i.test(title) ? "Selic" : /prefixado/i.test(title) ? "Prefixado" : /ipca|renda|educa/i.test(title) ? "IPCA" : "Outro");
const bondLabel = (bond) => `${bond.title} ${bond.maturity.slice(0, 4)}`;

/** Lista oficial de títulos à venda. Escolher por ela garante que o valor atual seja encontrado depois. */
function TreasuryPicker({ id, onPick }) {
  const [state, setState] = useState({ titles: [], status: "loading" });

  useEffect(() => {
    let isActive = true;
    callMarketData({ action: "treasury", bonds: [] })
      .then((data) => { if (isActive) setState({ titles: data.titles, status: "ready" }); })
      .catch(() => { if (isActive) setState({ titles: [], status: "error" }); });
    return () => { isActive = false; };
  }, []);

  const titles = [...state.titles].sort((first, second) => bondLabel(first).localeCompare(bondLabel(second), "pt-BR"));
  return (
    <label className="form-field form-field-wide" htmlFor={id}>Título do Tesouro
      <select disabled={state.status !== "ready"} id={id} onChange={(event) => onPick(titles[Number(event.target.value)])} defaultValue="">
        <option disabled value="">{state.status === "loading" ? "Carregando títulos..." : state.status === "error" ? "Lista indisponível. Preencha abaixo." : "Escolha o título"}</option>
        {titles.map((bond, index) => <option key={`${bond.title}${bond.maturity}`} value={index}>{bondLabel(bond)} · vence em {formatDate(bond.maturity)}</option>)}
      </select>
    </label>
  );
}

function FixedIncomeSection({ investments = [], onDelete, onSave, embedded = false, isTreasury = false, onCancelEntry, headingId, title = "Renda fixa", totalValue = 0 }) {
  const formId = useId();
  const [showForm, setShowForm] = useState(embedded);
  const [form, setForm] = useState(() => ({ ...(embedded && !isTreasury ? fixedForm : emptyForm), purchaseDate: getToday() }));
  const [editingId, setEditingId] = useState(null);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [formError, setFormError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((currentForm) => ({ ...currentForm, [name]: value }));
  }

  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setForm({ ...emptyForm, purchaseDate: getToday() });
    setFormError("");
    onCancelEntry?.();
  }

  function startEditing(investment) {
    setEditingId(investment.id);
    setForm({
      name: investment.name,
      category: investment.category,
      issuer: investment.issuer,
      indexer: investment.indexer,
      annualRate: String(investment.annualRate),
      indexPercent: String(investment.indexPercent ?? 100),
      amountInvested: String(investment.amountInvested),
      currentAmount: investment.currentAmount === null || investment.isEstimated ? "" : String(investment.currentAmount),
      purchaseDate: investment.purchaseDate,
      maturityDate: investment.maturityDate ?? "",
      liquidity: investment.liquidity ?? "",
    });
    setFormError("");
    setShowForm(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");

    if (!form.name.trim() || !form.issuer.trim() || !form.purchaseDate) {
      setFormError("Preencha nome, instituição e data da aplicação.");
      return;
    }
    if (Number(form.amountInvested) <= 0 || Number(form.annualRate || 0) < 0) {
      setFormError("Informe valores válidos para a aplicação.");
      return;
    }
    if (["CDI", "Selic"].includes(form.indexer) && !(Number(form.indexPercent) > 0 && Number(form.indexPercent) <= 1000)) {
      setFormError("Informe o percentual do CDI, como 100 ou 115.");
      return;
    }
    if (form.currentAmount && Number(form.currentAmount) < 0) {
      setFormError("O valor atual não pode ser negativo.");
      return;
    }
    if (form.maturityDate && form.maturityDate < form.purchaseDate) {
      setFormError("O vencimento não pode ser anterior à aplicação.");
      return;
    }

    setIsSaving(true);
    const error = await onSave({
      ...form,
      name: form.name.trim(),
      issuer: form.issuer.trim(),
      annualRate: Number(form.annualRate || 0),
      indexPercent: ["CDI", "Selic"].includes(form.indexer) ? Number(form.indexPercent) : 100,
      amountInvested: Number(form.amountInvested),
      currentAmount: form.currentAmount === "" ? null : Number(form.currentAmount),
      liquidity: form.liquidity.trim(),
    }, editingId);
    setIsSaving(false);

    if (error) {
      setFormError(error);
      return;
    }
    closeForm();
  }

  async function confirmDelete() {
    setIsDeleting(true);
    const error = await onDelete(itemToDelete.id);
    setIsDeleting(false);

    if (error) {
      setDeleteError(error);
      return;
    }
    setItemToDelete(null);
  }

  const formContent = showForm ? (
    <form className="fixed-income-form" noValidate onSubmit={handleSubmit}>
      {embedded && isTreasury && <TreasuryPicker id={`${formId}-bond`} onPick={(bond) => setForm((current) => ({
        ...current, name: bondLabel(bond), maturityDate: bond.maturity, indexer: getIndexer(bond.title), annualRate: String(bond.rate),
      }))} />}
      <label className="form-field" htmlFor={`${formId}-name`}>Nome do investimento *<input id={`${formId}-name`} name="name" onChange={updateField} placeholder="Ex.: Tesouro Selic 2029" value={form.name} /></label>
      {!(embedded && isTreasury) && <label className="form-field" htmlFor={`${formId}-category`}>Tipo *<select id={`${formId}-category`} name="category" onChange={updateField} value={form.category}>{categories.filter((category) => !embedded || category !== "Tesouro Direto").map((category) => <option key={category}>{category}</option>)}</select></label>}
      <label className="form-field" htmlFor={`${formId}-issuer`}>Instituição ou emissor *<input id={`${formId}-issuer`} name="issuer" onChange={updateField} value={form.issuer} /></label>
      <label className="form-field" htmlFor={`${formId}-indexer`}>Indexador *<select id={`${formId}-indexer`} name="indexer" onChange={updateField} value={form.indexer}>{indexers.map((indexer) => <option key={indexer}>{indexer}</option>)}</select></label>
      {form.category !== "Tesouro Direto" && ["CDI", "Selic"].includes(form.indexer) && <label className="form-field" htmlFor={`${formId}-percent`}>Percentual do {form.indexer} (%) *<input id={`${formId}-percent`} min="1" name="indexPercent" onChange={updateField} placeholder="Ex.: 115" step="0.01" type="number" value={form.indexPercent} /></label>}
      <label className="form-field" htmlFor={`${formId}-rate`}>{form.indexer === "Prefixado" ? "Taxa ao ano (%)" : "Taxa adicional ao ano (%)"}<input id={`${formId}-rate`} min="0" name="annualRate" onChange={updateField} placeholder="Ex.: 0,15" step="0.01" type="number" value={form.annualRate} /></label>
      <label className="form-field" htmlFor={`${formId}-amount`}>Valor aplicado *<NumberInput id={`${formId}-amount`} onChange={(amountInvested) => setForm((current) => ({ ...current, amountInvested }))} prefix="R$" value={form.amountInvested} /></label>
      <label className="form-field" htmlFor={`${formId}-current`}>Valor atual<NumberInput id={`${formId}-current`} onChange={(currentAmount) => setForm((current) => ({ ...current, currentAmount }))} placeholder="Em branco: automático" prefix="R$" value={form.currentAmount} /></label>
      <label className="form-field" htmlFor={`${formId}-purchase-date`}>Data da aplicação *<input id={`${formId}-purchase-date`} name="purchaseDate" onChange={updateField} type="date" value={form.purchaseDate} /></label>
      <label className="form-field" htmlFor={`${formId}-maturity-date`}>Vencimento<input id={`${formId}-maturity-date`} min={form.purchaseDate} name="maturityDate" onChange={updateField} type="date" value={form.maturityDate} /></label>
      <label className="form-field form-field-wide" htmlFor={`${formId}-liquidity`}>Liquidez<input id={`${formId}-liquidity`} name="liquidity" onChange={updateField} placeholder="Ex.: diária ou somente no vencimento" value={form.liquidity} /></label>
      <div className="form-actions">{formError && <span className="form-submit-error">{formError}</span>}<button className="secondary-button" onClick={closeForm} type="button">Cancelar</button><button className="primary-button" disabled={isSaving} type="submit">{isSaving ? "Salvando..." : editingId ? "Salvar alterações" : "Salvar aplicação"}</button></div>
    </form>
  ) : null;

  if (embedded) return formContent;

  return (
    <div className="portfolio-fixed-income" aria-label={title} id={headingId}>
      {showForm ? formContent : investments.length > 0 ? (
        <>
          <div aria-hidden="true" className="asset-line asset-columns is-fixed"><span>Título</span><span>Condição</span><span>Vencimento</span><span>Aplicado</span><span>Variação</span><span>Saldo</span><span>% na carteira</span></div>
          {investments.map((investment) => {
            const currentValue = investment.currentAmount;
            const result = currentValue == null ? null : currentValue - investment.amountInvested;
            const value = currentValue ?? investment.amountInvested;
            const name = getBondName(investment);
            return (
              <details className="asset-row" key={investment.id}>
                <summary className="asset-line is-fixed">
                  <span className="asset-name"><i aria-hidden="true">{investment.category === "Tesouro Direto" ? "TD" : "RF"}</i><span><strong>{name}</strong><small>{investment.issuer}</small></span></span>
                  <span><small>Condição</small>{investment.indexPercent > 0 && investment.indexPercent !== 100 ? `${investment.indexPercent.toLocaleString("pt-BR")}% do ` : ""}{investment.indexer}{investment.annualRate > 0 ? ` · ${formatPercent(investment.annualRate / 100)} a.a.` : ""}</span>
                  <span><small>Vencimento</small>{formatDate(investment.maturityDate)}</span>
                  <span><small>Aplicado</small>{formatMoney(investment.amountInvested)}</span>
                  <span><small>Variação</small><Change value={result !== null && investment.amountInvested > 0 ? result / investment.amountInvested : null} /></span>
                  <span className="asset-balance"><small>{currentValue == null ? "Saldo pelo custo" : "Saldo"}</small><strong>{formatMoney(value)}</strong></span>
                  <span><small>% na carteira</small>{totalValue > 0 ? formatPercent(value / totalValue) : "—"}</span>
                </summary>
                <div className="asset-body">
                  <dl className="asset-facts">
                    <div><dt>Tipo</dt><dd>{investment.category}</dd></div>
                    <div><dt>Resultado</dt><dd className={getTone(result)}>{result === null ? "Valor atual ainda não informado" : formatMoney(result)}</dd></div>
                    <div><dt>Data da aplicação</dt><dd>{formatDate(investment.purchaseDate)}</dd></div>
                    {investment.liquidity && <div><dt>Liquidez</dt><dd>{investment.liquidity}</dd></div>}
                    <div><dt>Origem do saldo</dt><dd>{currentValue == null ? "Valor aplicado" : investment.isEstimated ? "Estimado, já sem IR" : "Valor atual informado"}</dd></div>
                  </dl>
                  <div className="asset-actions"><button className="portfolio-action asset-history" onClick={() => startEditing(investment)} type="button">Editar</button><button className="portfolio-action portfolio-delete" onClick={() => { setItemToDelete(investment); setDeleteError(""); }} type="button">Excluir</button></div>
                </div>
              </details>
            );
          })}
        </>
      ) : <p className="empty-message">Nenhuma aplicação de renda fixa cadastrada.</p>}

      <ConfirmDialog confirmLabel="Excluir aplicação" error={deleteError} isLoading={isDeleting} isOpen={Boolean(itemToDelete)} message={itemToDelete ? `A aplicação “${getBondName(itemToDelete)}” será removida.` : ""} onCancel={() => setItemToDelete(null)} onConfirm={confirmDelete} title="Excluir aplicação?" />
    </div>
  );
}

export default FixedIncomeSection;
