import { useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog";
import { CARD_TYPE, formatDate, getAccountBalance, getCardBill } from "../lib/finance";

const accountTypes = [
  "Conta corrente",
  "Carteira",
  "Poupança",
  "Conta de investimento",
];

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

function CardBill({ account }) {
  const bill = getCardBill(account);
  if (!account.bankInfo) return <small>Use os lançamentos para acompanhar os gastos</small>;
  if (account.bankInfo.unavailable && !bill) return <small>O banco não informou a fatura</small>;
  if (!bill) return <small>Sem fatura em aberto</small>;

  return (
    <>
      <strong>{currencyFormatter.format(bill.amount)}</strong>
      <small>
        {bill.estimated ? "Fatura aberta, valor parcial" : "Fatura em aberto"}
        {bill.due && ` · vence ${formatDate(bill.due)}`}
      </small>
    </>
  );
}

function Accounts({ accounts, bankReady, onAddAccount, onConnectBank, onDeleteAccount, onUpdateAccount, transactions }) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [openingBalance, setOpeningBalance] = useState("");
  const [editing, setEditing] = useState(null);
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [accountToDelete, setAccountToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const cards = accounts.filter((account) => account.type === CARD_TYPE);
  const bankAccounts = accounts.filter((account) => account.type !== CARD_TYPE);
  const totalBalance = bankAccounts.reduce(
    (total, account) => total + getAccountBalance(account, transactions),
    0,
  );

  function resetForm() {
    setName("");
    setType("");
    setEditing(null);
    setOpeningBalance("");
    setFormError("");
    setIsSaving(false);
  }

  function closeForm() {
    setShowForm(false);
    resetForm();
  }

  function handleEditClick(account) {
    setEditing(account);
    setName(account.name);
    setType(account.type);
    setOpeningBalance(String(account.openingBalance));
    setFormError("");
    setShowForm(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");
    setIsSaving(true);

    const accountData = {
      name: name.trim(),
      type,
      openingBalance: type === CARD_TYPE ? 0 : Number(openingBalance || 0),
    };
    const error = editing
      ? await onUpdateAccount({ ...editing, ...accountData })
      : await onAddAccount(accountData);

    if (error) {
      setFormError(error);
      setIsSaving(false);
      return;
    }

    closeForm();
  }

  function handleDeleteClick(account) {
    setAccountToDelete(account);
    setDeleteError("");
  }

  async function confirmDelete() {
    setIsDeleting(true);

    const error = await onDeleteAccount(accountToDelete.id);

    if (error) {
      setDeleteError(error);
      setIsDeleting(false);
      return;
    }

    setAccountToDelete(null);
    setIsDeleting(false);
  }

  return (
    <section className="accounts-page">
      <header className="page-header">
        <div>
          <h1>Contas</h1>
          <p>Organize onde o seu dinheiro está guardado.</p>
        </div>

        {!showForm && (
          <div className="header-actions">
            <button className="secondary-button" onClick={onConnectBank} type="button">
              Conectar banco
            </button>
            <button className="primary-button" onClick={() => setShowForm(true)} type="button">
              + Nova conta
            </button>
          </div>
        )}
      </header>

      {showForm ? (
        <form className="account-form panel" onSubmit={handleSubmit}>
          <div className="form-heading">
            <h2>{editing ? "Editar conta" : "Nova conta"}</h2>
            <p>
              {editing?.bankId
                ? "O novo nome continua valendo depois de atualizar com o banco."
                : "Cadastre uma conta para usar nos seus lançamentos."}
            </p>
          </div>

          <label className="form-field" htmlFor="account-name">
            Nome da conta *
            <input
              id="account-name"
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Nubank"
              required
              type="text"
              value={name}
            />
          </label>

          <label className="form-field" htmlFor="account-type">
            Tipo *
            <select
              disabled={Boolean(editing?.bankId)}
              id="account-type"
              onChange={(event) => setType(event.target.value)}
              required
              value={type}
            >
              <option disabled value="">Selecione o tipo</option>
              {(bankReady ? [...accountTypes, CARD_TYPE] : accountTypes).map((accountType) => (
                <option key={accountType} value={accountType}>
                  {accountType}
                </option>
              ))}
            </select>
          </label>

          {/* Na conta conectada, o saldo inicial é calculado para fechar com o banco. */}
          {bankReady && type !== CARD_TYPE && !editing?.bankId && (
            <label className="form-field" htmlFor="account-opening">
              Saldo inicial
              <input
                id="account-opening"
                onChange={(event) => setOpeningBalance(event.target.value)}
                placeholder="0,00"
                step="0.01"
                type="number"
                value={openingBalance}
              />
            </label>
          )}

          <div className="form-actions">
            {formError && <span className="form-submit-error">{formError}</span>}
            <button className="secondary-button" onClick={closeForm} type="button">
              Cancelar
            </button>
            <button className="primary-button" disabled={isSaving} type="submit">
              {isSaving ? "Salvando..." : editing ? "Salvar alterações" : "Salvar conta"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <article className="accounts-total summary-card">
            <span>Saldo total em contas</span>
            <strong>{currencyFormatter.format(totalBalance)}</strong>
            <small>{bankAccounts.length} {bankAccounts.length === 1 ? "conta" : "contas"}{cards.length > 0 && `, sem contar ${cards.length} ${cards.length === 1 ? "cartão" : "cartões"}`}</small>
          </article>

          <section className="accounts-list" aria-label="Lista de contas">
            {[...bankAccounts, ...cards].map((account) => {
              const balance = getAccountBalance(account, transactions);
              const transactionCount = transactions.filter(
                (transaction) => transaction.accountId === account.id,
              ).length;

              return (
                <article className="account-card panel" key={account.id}>
                  <div>
                    <span>{account.type}{account.bankInfo?.last4 && ` · final ${account.bankInfo.last4}`}</span>
                    <h2>{account.name}</h2>
                    <small>{transactionCount} {transactionCount === 1 ? "lançamento" : "lançamentos"}</small>
                    {account.bankId && <span className="bank-badge">Conectada ao banco</span>}
                  </div>

                  <div className="account-card-balance">
                    {account.type === CARD_TYPE
                      ? <CardBill account={account} />
                      : <strong>{currencyFormatter.format(balance)}</strong>}
                    <div className="account-actions">
                      <button className="edit-button" onClick={() => handleEditClick(account)} type="button">
                        Editar
                      </button>
                      <button className="delete-button" onClick={() => handleDeleteClick(account)} type="button">
                        Excluir
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
            {accounts.length === 0 && (
              <p className="empty-message">Cadastre uma conta ou conecte seu banco para começar.</p>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        confirmLabel="Excluir conta"
        error={deleteError}
        isLoading={isDeleting}
        isOpen={Boolean(accountToDelete)}
        message={`A conta "${accountToDelete?.name ?? ""}" será removida. Contas com lançamentos não podem ser excluídas.`}
        onCancel={() => setAccountToDelete(null)}
        onConfirm={confirmDelete}
        title="Excluir conta?"
      />
    </section>
  );
}

export default Accounts;
