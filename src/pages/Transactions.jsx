import { useState } from "react";
import CategoryReview from "../components/CategoryReview";
import ConfirmDialog from "../components/ConfirmDialog";
import NumberInput from "../components/NumberInput";
import TransactionItem from "../components/TransactionItem";
import { downloadCsv } from "../lib/downloadCsv";
import { filterByPeriod, sumOwnExpense, buildCsv, formatDate, formatMoney, formatMonth, getToday, merchantKey, normalizeText, sumType } from "../lib/finance";

const pageSize = 100;

function formatDateForInput(date) {
  if (!date) return "";

  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

function getTodayForInput() {
  const today = new Date();
  const day = String(today.getDate()).padStart(2, "0");
  const month = String(today.getMonth() + 1).padStart(2, "0");

  return `${day}/${month}/${today.getFullYear()}`;
}

function toIsoDate(date) {
  const match = date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

  if (!match) return null;

  const [, day, month, year] = match;
  const parsedDate = new Date(`${year}-${month}-${day}T12:00:00`);
  const isValidDate =
    parsedDate.getFullYear() === Number(year) &&
    parsedDate.getMonth() === Number(month) - 1 &&
    parsedDate.getDate() === Number(day);

  return isValidDate ? `${year}-${month}-${day}` : null;
}

function formatDateTyping(value) {
  const numbers = value.replace(/\D/g, "").slice(0, 8);

  if (numbers.length <= 2) return numbers;
  if (numbers.length <= 4) return `${numbers.slice(0, 2)}/${numbers.slice(2)}`;

  return `${numbers.slice(0, 2)}/${numbers.slice(2, 4)}/${numbers.slice(4)}`;
}

function Transactions({
  accounts,
  canCategorize,
  categories,
  initialFilters,
  transactions,
  onAddTransaction,
  onCategorize,
  onDeleteTransaction,
  onKeepMine,
  onToggleIgnored,
  onUpdateTransaction,
  onViewAccounts,
}) {
  // Estados usados nos campos do formulário.
  const [description, setDescription] = useState("");
  const [value, setValue] = useState("");
  const [category, setCategory] = useState("");
  const [type, setType] = useState("");
  const [date, setDate] = useState(getTodayForInput());
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [dateError, setDateError] = useState("");
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [transactionToDelete, setTransactionToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [applyToMerchant, setApplyToMerchant] = useState(true);
  const [listError, setListError] = useState("");
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [filters, setFilters] = useState({
    accountId: "", category: "", month: "", search: "", type: "", ...initialFilters,
  });

  const editing = transactions.find((transaction) => transaction.id === editingId);
  const isImported = Boolean(editing?.externalId);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const months = [...new Set(transactions.map((item) => item.date?.slice(0, 7)).filter(Boolean))].sort().reverse();
  const usedCategories = [...new Set(transactions.map((item) => item.category))].sort((first, second) => first.localeCompare(second, "pt-BR"));
  const search = normalizeText(filters.search);
  const isDayRange = filters.month.startsWith("days:");
  const inPeriod = isDayRange ? filterByPeriod(transactions, filters.month) : transactions;
  const filtered = inPeriod.filter((item) => (
    (!filters.month || isDayRange || item.date?.startsWith(filters.month)) &&
    (!filters.type || item.type === filters.type) &&
    (!filters.category || item.category === filters.category) &&
    (!filters.accountId || item.accountId === filters.accountId) &&
    (!search || normalizeText(`${item.description} ${item.counterpart ?? ""} ${item.note ?? ""}`).includes(search))
  )).sort((first, second) => (second.date ?? "").localeCompare(first.date ?? ""));
  const days = [];
  for (const item of filtered.slice(0, visibleCount)) {
    if (days.at(-1)?.date !== item.date) days.push({ date: item.date, items: [] });
    days.at(-1).items.push(item);
  }
  const hasFilters = Object.values(filters).some(Boolean);

  function changeFilter(name, value) {
    setFilters((current) => ({ ...current, [name]: value }));
    setVisibleCount(pageSize);
  }

  function clearFilters() {
    setFilters({ accountId: "", category: "", month: "", search: "", type: "" });
    setVisibleCount(pageSize);
  }

  function handleExport() {
    downloadCsv(buildCsv(filtered, accounts), `moneta-${filters.month.replace(":", "-").replace("days", "dias") || getToday()}.csv`);
  }

  async function handleKeepMine(transaction) {
    setListError(await onKeepMine(transaction.id) ?? "");
  }

  async function handleIgnore(transaction) {
    setListError(await onToggleIgnored(transaction) ?? "");
  }

  const incomeTotal = sumType(filtered, "income");
  // Com filtro de tipo ou categoria, o que foi devolvido sem compra identificada não tem de onde sair.
  const expenseTotal = filters.type || filters.category ? sumType(filtered, "expense") : sumOwnExpense(filtered);

  const similarCount = editing
    ? transactions.filter((item) => (
      !item.isPending && item.id !== editing.id && item.type === editing.type && item.classification === "ordinary" &&
      merchantKey(item) === merchantKey(editing)
    )).length
    : 0;

  function resetForm() {
    setDescription("");
    setValue("");
    setCategory("");
    setType("");
    setDate(getTodayForInput());
    setAccountId(accounts[0]?.id ?? "");
    setNote("");
    setDateError("");
    setFormError("");
    setEditingId(null);
    setIsSaving(false);
    setApplyToMerchant(true);
  }

  function closeForm() {
    setShowForm(false);
    resetForm();
  }

  function handleEditClick(transaction) {
    // Preenche o formulário com os dados do lançamento selecionado.
    setDescription(transaction.description);
    setValue(String(transaction.value));
    setCategory(transaction.category);
    setType(transaction.type);
    setDate(formatDateForInput(transaction.date));
    setAccountId(transaction.accountId ?? accounts[0]?.id ?? "");
    setNote(transaction.note ?? "");
    setEditingId(transaction.id);
    setFormError("");
    setShowForm(true);
  }

  function handleDeleteClick(transaction) {
    setTransactionToDelete(transaction);
    setDeleteError("");
  }

  async function confirmDelete() {
    setIsDeleting(true);

    const error = await onDeleteTransaction(transactionToDelete.id);

    if (error) {
      setDeleteError(error);
      setIsDeleting(false);
      return;
    }

    setTransactionToDelete(null);
    setIsDeleting(false);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    const isoDate = toIsoDate(date);

    if (!isoDate) {
      setDateError("Informe uma data válida no formato dd/mm/aaaa.");
      return;
    }

    setFormError("");
    setIsSaving(true);

    const transactionData = {
      description: description.trim(),
      value: Number(value),
      category,
      type,
      date: isoDate,
      accountId,
      note,
    };

    if (editingId) {
      const error = await onUpdateTransaction(
        { id: editingId, ...transactionData },
        applyToMerchant && category !== editing.category && similarCount > 0,
      );

      if (error) {
        setFormError(error);
        setIsSaving(false);
        return;
      }
    } else {
      const error = await onAddTransaction(transactionData);

      if (error) {
        setFormError(error);
        setIsSaving(false);
        return;
      }
    }

    closeForm();
  }

  return (
    <section className="transactions-page">
      <header className="page-header transactions-header">
        <div>
          <h1>
            {showForm
              ? editingId
                ? "Editar lançamento"
                : "Novo lançamento"
              : "Lançamentos"}
          </h1>
          <p>
            {showForm
              ? "Preencha os dados para registrar uma movimentação."
              : "Registre e acompanhe todas as suas movimentações."}
          </p>
        </div>

        {!showForm && (
          <button
            className="primary-button"
            onClick={() => {
              if (accounts.length === 0) {
                onViewAccounts();
                return;
              }

              setShowForm(true);
            }}
            type="button"
          >
            {accounts.length === 0 ? "+ Cadastrar conta" : "+ Novo lançamento"}
          </button>
        )}
      </header>

      {showForm ? (
        <form className="transaction-form" onSubmit={handleSubmit}>
          <div className="form-heading">
            <h2>Dados do lançamento</h2>
            <p>
              {isImported
                ? "Veio do banco: valor, data e conta ficam como no extrato."
                : "Campos marcados com * são obrigatórios."}
            </p>
          </div>

          <label className="form-field form-field-wide" htmlFor="description">
            Descrição *
            <input
              id="description"
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Ex.: Mercado do bairro"
              required
              type="text"
              value={description}
            />
          </label>

          <label className="form-field" htmlFor="value">
            Valor *
            <NumberInput disabled={isImported} id="value" min={0.01} onChange={setValue} prefix="R$" required value={value} />
          </label>

          <label className="form-field" htmlFor="category">
            Categoria *
            <select
              id="category"
              onChange={(event) => setCategory(event.target.value)}
              required
              value={category}
            >
              <option disabled value="">Selecione uma categoria</option>
              {[...new Set([...categories, ...(category ? [category] : [])])].map((item) => <option key={item}>{item}</option>)}
            </select>
            {editing && category !== editing.category && similarCount > 0 && (
              <span className="checkbox-row">
                <input
                  checked={applyToMerchant}
                  id="apply-merchant"
                  onChange={(event) => setApplyToMerchant(event.target.checked)}
                  type="checkbox"
                />
                Aplicar também a {similarCount} {similarCount === 1 ? "lançamento parecido" : "lançamentos parecidos"}
              </span>
            )}
          </label>

          <label className="form-field" htmlFor="type">
            Tipo *
            <select
              id="type"
              onChange={(event) => setType(event.target.value)}
              required
              value={type}
            >
              <option disabled value="">Selecione o tipo</option>
              {/* No extrato, entrada não pode virar saída: o saldo deixaria de bater. */}
              {(!isImported || editing.type !== "income") && <option value="expense">Despesa</option>}
              {(!isImported || editing.type === "income") && <option value="income">Receita</option>}
              {(!isImported || editing.type !== "income") && <option value="investment">Investimento</option>}
            </select>
          </label>

          <label className="form-field" htmlFor="date">
            Data *
            <input
              disabled={isImported}
              id="date"
              inputMode="numeric"
              maxLength="10"
              onChange={(event) => {
                setDate(formatDateTyping(event.target.value));
                setDateError("");
              }}
              pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}"
              placeholder="dd/mm/aaaa"
              required
              type="text"
              value={date}
            />
            {dateError && <span className="form-error">{dateError}</span>}
          </label>

          <label className="form-field" htmlFor="account">
            Conta *
            <select
              disabled={isImported}
              id="account"
              onChange={(event) => setAccountId(event.target.value)}
              required
              value={accountId}
            >
              <option disabled value="">Selecione uma conta</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>

          <label className="form-field" htmlFor="note">
            Observação
            <input
              id="note"
              onChange={(event) => setNote(event.target.value)}
              placeholder="Opcional"
              type="text"
              value={note}
            />
          </label>

          <div className="form-actions">
            {formError && <span className="form-submit-error">{formError}</span>}
            <button className="secondary-button" onClick={closeForm} type="button">
              Cancelar
            </button>
            <button className="primary-button" disabled={isSaving} type="submit">
              {isSaving
                ? "Salvando..."
                : editingId
                  ? "Salvar alterações"
                  : "Salvar lançamento"}
            </button>
          </div>
        </form>
      ) : (
        <>
          {canCategorize && <CategoryReview onSave={onCategorize} transactions={transactions} />}

          <section className="filter-bar" aria-label="Filtros">
            <label className="form-field filter-search">
              Buscar
              <input
                onChange={(event) => changeFilter("search", event.target.value)}
                placeholder="Descrição ou estabelecimento"
                type="search"
                value={filters.search}
              />
            </label>
            <label className="form-field">
              Período
              <select onChange={(event) => changeFilter("month", event.target.value)} value={filters.month}>
                <option value="">Todos</option>
                {[30, 60, 90].map((days) => <option key={days} value={`days:${days}`}>Últimos {days} dias</option>)}
                {months.map((month) => <option key={month} value={month}>{formatMonth(month)}</option>)}
              </select>
            </label>
            <label className="form-field">
              Tipo
              <select onChange={(event) => changeFilter("type", event.target.value)} value={filters.type}>
                <option value="">Todos</option>
                <option value="expense">Despesas</option>
                <option value="income">Receitas</option>
                <option value="investment">Investimentos</option>
              </select>
            </label>
            <label className="form-field">
              Categoria
              <select onChange={(event) => changeFilter("category", event.target.value)} value={filters.category}>
                <option value="">Todas</option>
                {usedCategories.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label className="form-field">
              Conta
              <select onChange={(event) => changeFilter("accountId", event.target.value)} value={filters.accountId}>
                <option value="">Todas</option>
                {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
              </select>
            </label>
          </section>

          <section className="transaction-totals" aria-label="Resumo dos lançamentos">
            <article>
              <span>Receitas</span>
              <strong className="income-text">
                {formatMoney(incomeTotal)}
              </strong>
            </article>
            <article>
              <span>Despesas</span>
              <strong className="expense-text">
                {formatMoney(expenseTotal)}
              </strong>
            </article>
            <article>
              <span>Receitas menos despesas</span>
              <strong>{formatMoney(incomeTotal - expenseTotal)}</strong>
            </article>
          </section>

          <section className="transaction-list panel" aria-label="Lista de lançamentos">
            <div className="panel-title-row">
              <h2>{hasFilters ? "Lançamentos filtrados" : "Todos os lançamentos"}</h2>
              <div className="list-actions">
                <span>{filtered.length} {filtered.length === 1 ? "registro" : "registros"}</span>
                {hasFilters && <button className="text-button" onClick={clearFilters} type="button">Limpar filtros</button>}
                {filtered.length > 0 && <button className="text-button" onClick={handleExport} type="button">Exportar CSV</button>}
              </div>
            </div>

            {listError && <p className="form-submit-error" role="alert">{listError}</p>}

            {days.map((day) => (
              <section className="transaction-day" key={day.date ?? "none"}>
                <h3>{formatDate(day.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h3>
                {day.items.map((transaction) => (
                  <TransactionItem
                    accountName={accountNames.get(transaction.accountId)}
                    key={transaction.id}
                    showDate={false}
                    transaction={transaction}
                  >
                    {transaction.paidBackBy && transaction.paidBackBy !== "devolução" && (
                      <button className="text-button" onClick={() => handleKeepMine(transaction)} type="button">Era minha</button>
                    )}
                    {!transaction.isPending && transaction.classification === "ordinary" && (
                      <button className="edit-button" onClick={() => handleEditClick(transaction)} type="button">Editar</button>
                    )}
                    {/* O que veio do banco voltaria na próxima importação, então sai só do orçamento. */}
                    {!transaction.externalId ? (
                      <button className="delete-button" onClick={() => handleDeleteClick(transaction)} type="button">Excluir</button>
                    ) : !transaction.isPending && transaction.classification === "ordinary" && (
                      <button className="text-button" onClick={() => handleIgnore(transaction)} type="button">
                        {transaction.ignored ? "Voltar a contar" : "Desconsiderar"}
                      </button>
                    )}
                  </TransactionItem>
                ))}
              </section>
            ))}

            {filtered.length === 0 && (
              <p className="empty-message">
                {hasFilters ? "Nenhum lançamento com esses filtros." : "Nenhum lançamento cadastrado."}
              </p>
            )}
            {filtered.length > visibleCount && (
              <button className="secondary-button show-more" onClick={() => setVisibleCount(visibleCount + pageSize)} type="button">
                Mostrar mais
              </button>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        confirmLabel="Excluir lançamento"
        error={deleteError}
        isLoading={isDeleting}
        isOpen={Boolean(transactionToDelete)}
        message={`O lançamento "${transactionToDelete?.description ?? ""}" será removido permanentemente.`}
        onCancel={() => setTransactionToDelete(null)}
        onConfirm={confirmDelete}
        title="Excluir lançamento?"
      />
    </section>
  );
}

export default Transactions;
