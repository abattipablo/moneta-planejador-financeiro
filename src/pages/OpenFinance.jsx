import { useState } from "react";
import { CARD_TYPE, formatMoney, normalizeText } from "../lib/finance";

/** Conta já cadastrada com nome parecido, para não criar uma segunda e contar gastos em dobro. */
function findSimilarAccount(source, accounts) {
  const name = normalizeText(source.name);
  const similar = accounts.filter((account) => {
    const other = normalizeText(account.name);
    return (account.type === CARD_TYPE) === (source.kind === "card") && (name.includes(other) || other.includes(name));
  });
  return similar.length === 1 ? similar[0].id : null;
}

function OpenFinance({ accounts, bankReady, onFetch, onImport, syncStatus }) {
  const [sources, setSources] = useState(null);
  const [choices, setChoices] = useState({});
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const linked = accounts.filter((account) => account.bankId);
  const isBusy = isFetching || syncStatus.isSyncing;
  const chosen = Object.values(choices).filter((choice) => !["new", "skip"].includes(choice));
  const hasRepeatedAccount = new Set(chosen).size !== chosen.length;

  async function handleFetch() {
    setFetchError("");
    setIsFetching(true);
    try {
      const found = await onFetch();
      setSources(found);
      const used = new Set();
      setChoices(Object.fromEntries(found.map((source) => {
        const current = linked.find((account) => account.bankId === source.id)?.id;
        if (current || linked.length > 0) return [source.id, current ?? "skip"];
        const similar = findSimilarAccount(source, accounts);
        if (!similar || used.has(similar)) return [source.id, "new"];
        used.add(similar);
        return [source.id, similar];
      })));
    } catch (error) {
      setFetchError(error.message);
    }
    setIsFetching(false);
  }

  async function handleImport() {
    if (await onImport(sources, choices)) setSources(null);
  }

  if (!bankReady) {
    return (
      <section>
        <header className="page-header"><div><h1>Open Finance</h1><p>Traga os gastos do banco e dos cartões para o Moneta.</p></div></header>
        <section className="panel setup-panel">
          <h2>Falta preparar o banco de dados</h2>
          <p>A migração do Open Finance ainda não foi aplicada no Supabase. O passo a passo está em OPEN_FINANCE.md, na pasta do projeto. O resto do app continua funcionando.</p>
        </section>
      </section>
    );
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Open Finance</h1>
          <p>Traga os gastos do banco e dos cartões para o Moneta.</p>
        </div>
        <div className="header-actions">
          {linked.length > 0 && (
            <button className="primary-button" disabled={isBusy} onClick={() => onImport()} type="button">
              {syncStatus.isSyncing ? "Importando..." : "Atualizar agora"}
            </button>
          )}
          <button className={linked.length ? "secondary-button" : "primary-button"} disabled={isBusy} onClick={handleFetch} type="button">
            {isFetching ? "Buscando contas..." : linked.length ? "Escolher contas" : "Buscar minhas contas"}
          </button>
        </div>
      </header>

      {isBusy && <p className="sync-message" role="status">Falando com o banco. A primeira consulta pode levar cerca de um minuto.</p>}
      {(fetchError || syncStatus.error) && <p className="data-error" role="alert">{fetchError || syncStatus.error}</p>}
      {syncStatus.message && !isBusy && <p className="sync-message" role="status">{syncStatus.message}</p>}

      {sources ? (
        <section className="panel">
          <h2>Para onde vai cada conta?</h2>
          <p>Escolha uma vez. As próximas atualizações usam os mesmos vínculos. Se a conta já existe no Moneta, selecione ela para não contar gastos em dobro.</p>
          {sources.length === 0 && <p className="empty-message">Nenhuma conta foi encontrada na sua conexão da Pluggy.</p>}
          {sources.map((source) => (
            <div className="bank-source" key={source.id}>
              <div>
                <strong>{source.name}</strong>
                <span>
                  {source.kind === "card" ? "Cartão" : `Conta${source.balance === null ? "" : ` · saldo ${formatMoney(source.balance)}`}`}
                  {" · "}{source.transactions.length} lançamentos em 90 dias
                </span>
              </div>
              <label className="form-field">
                Importar para
                <select onChange={(event) => setChoices({ ...choices, [source.id]: event.target.value })} value={choices[source.id]}>
                  <option value="new">Criar {source.kind === "card" ? "cartão" : "conta"} no Moneta</option>
                  {accounts
                    .filter((account) => (account.type === CARD_TYPE) === (source.kind === "card"))
                    .map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                  <option value="skip">Não importar</option>
                </select>
              </label>
            </div>
          ))}
          {hasRepeatedAccount && <p className="form-submit-error" role="alert">Cada conta do Moneta só pode receber uma conta do banco.</p>}
          <div className="form-actions">
            <button className="secondary-button" disabled={isBusy} onClick={() => setSources(null)} type="button">Cancelar</button>
            <button className="primary-button" disabled={isBusy || hasRepeatedAccount || sources.length === 0} onClick={handleImport} type="button">
              {syncStatus.isSyncing ? "Importando..." : "Salvar e importar"}
            </button>
          </div>
        </section>
      ) : linked.length > 0 ? (
        <section className="panel">
          <h2>Contas conectadas</h2>
          {linked.map((account) => (
            <div className="bank-source" key={account.id}>
              <div>
                <strong>{account.name}</strong>
                <span>{account.type}</span>
              </div>
              <span>{account.bankSyncedAt
                ? `Atualizada em ${new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(account.bankSyncedAt))}`
                : "Ainda não atualizada"}</span>
            </div>
          ))}
        </section>
      ) : (
        <section className="panel setup-panel">
          <h2>Como funciona</h2>
          <ul>
            <li>O Moneta usa a mesma conexão do Moneta Pocket e lê os últimos 90 dias.</li>
            <li>Gastos entram com categoria sugerida. Ao corrigir uma, as próximas do mesmo lugar seguem a correção.</li>
            <li>Transferências entre suas contas e pagamentos de fatura mexem no saldo, mas não contam como gasto.</li>
            <li>O acesso é só de leitura. O Moneta não movimenta seu dinheiro.</li>
          </ul>
        </section>
      )}
    </section>
  );
}

export default OpenFinance;
