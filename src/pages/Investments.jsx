import { useMemo, useState } from "react";
import PerformanceSummary from "../components/PerformanceSummary";
import WealthChart from "../components/WealthChart";
import PortfolioOverview from "../components/PortfolioOverview";
import PortfolioReturns from "../components/PortfolioReturns";
import PortfolioBenchmarks from "../components/PortfolioBenchmarks";
import PortfolioGoals from "../components/PortfolioGoals";
import PortfolioPlanning from "../components/PortfolioPlanning";
import { readPortfolioGoals, savePortfolioGoals } from "../lib/portfolioGoals";
import { targetSources } from "../lib/priceTargets";
import { buildPortfolioReturns } from "../lib/portfolioReturns";
import { PaymentHistory, WealthHistory } from "../components/PortfolioHistory";
import { guessType } from "../lib/b3Import";
import { summarizePayments } from "../lib/portfolioHistory";
import { usePortfolioHistory } from "../lib/usePortfolioHistory";
import { buildPortfolio, getAvailableQuantity } from "../lib/investmentPortfolio";
import { buildDividends, projectYearlyIncome } from "../lib/dividendForecast";
import { buildPerformance, getAssetResult } from "../lib/portfolioPerformance";
import CollapsibleSection from "../components/CollapsibleSection";
import ConfirmDialog from "../components/ConfirmDialog";
import NumberInput from "../components/NumberInput";
import InvestmentImport from "../components/InvestmentImport";
import FixedIncomeSection from "../components/FixedIncomeSection";

const investmentTypes = ["Ações", "Fundos imobiliários", "ETFs", "Criptomoedas", "Outros"];
const entryTypes = [
  ["Ações", "Ações"], ["Fundos imobiliários", "FIIs"], ["ETFs", "ETFs"], ["Criptomoedas", "Criptomoedas"],
  ["treasury", "Tesouro Direto"], ["fixed", "Renda fixa"], ["Outros", "Outros"],
];
const tickerExamples = { "Ações": "Ex.: PETR4", "Fundos imobiliários": "Ex.: HGLG11", ETFs: "Ex.: IVVB11", Criptomoedas: "Ex.: BTC, ETH ou SOL", Outros: "Ex.: AAPL34" };
const currencyFormatter = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const smallPriceFormatter = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumSignificantDigits: 4 });
// Moedas que valem frações de centavo apareceriam como R$ 0,00.
const formatPrice = (value) => (value > 0 && value < 0.1 ? smallPriceFormatter : currencyFormatter).format(value);
const quantityFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 8 });

function getToday() {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function formatDate(date) {
  return new Intl.DateTimeFormat("pt-BR").format(new Date(`${date}T12:00:00`));
}

function formatQuoteDate(date) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(date));
}

const areas = [
  ["overview", "Visão Geral"], ["positions", "Posições"], ["dividends", "Proventos"],
  ["wealth", "Patrimônio"], ["returns", "Rentabilidade"], ["operations", "Lançamentos"],
];
const planningArea = ["planning", "Metas e simulação"];
const shareFormatter = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });

function sortedBy(items, sortBy, value) {
  return [...items].sort((a, b) => sortBy === "name"
    ? a.name.localeCompare(b.name, "pt-BR")
    : value(b) - value(a));
}

function leavesNegativeBalance(position, operationToSave, editingId) {
  let balance = 0;
  const operations = [
    ...position.assetOperations.filter((operation) => operation.id !== editingId),
    ...(operationToSave ? [operationToSave] : []),
  ].sort((first, second) => {
    const dateOrder = first.operationDate.localeCompare(second.operationDate);
    return dateOrder || first.createdAt.localeCompare(second.createdAt);
  });

  return operations.some((operation) => {
    balance += operation.operationType === "buy"
      ? operation.quantity
      : -operation.quantity;
    balance = Number(balance.toFixed(8));
    return balance < 0;
  });
}

function Investments({ fixedIncomeInvestments, investmentOperations, investmentQuotes, investments, market, onAddOperation, onDeleteFixedIncome, onDeleteInvestment, onDeleteOperation, onGetMarketIndicators, onFetchBankInvestments, onFindAsset, onImport, onSaveFixedIncome, onUpdateOperation, priceTargets, userId }) {
  const history = usePortfolioHistory(userId);
  const today = getToday();
  const [goals, setGoals] = useState(() => readPortfolioGoals(userId));
  const [priceTargetMessage, setPriceTargetMessage] = useState(null);
  const returns = useMemo(() => buildPortfolioReturns(history.data.snapshots, history.data.flows, today),
    [history.data.snapshots, history.data.flows, today]);
  const assetLabels = [...new Set([...investments.map((item) => item.ticker), ...fixedIncomeInvestments.map((item) => item.name)])];
  const [showForm, setShowForm] = useState(false);
  const [importSource, setImportSource] = useState(null);
  const [area, setArea] = useState("overview");
  const [classFilter, setClassFilter] = useState("all");
  const [sortBy, setSortBy] = useState("value");
  const [historyAssetId, setHistoryAssetId] = useState("");
  const [historyType, setHistoryType] = useState("all");
  const [historyStart, setHistoryStart] = useState("");
  const [historyEnd, setHistoryEnd] = useState("");
  const [entryType, setEntryType] = useState("Ações");
  const [operationType, setOperationType] = useState("buy");
  const [ticker, setTicker] = useState("");
  const [selectedQuote, setSelectedQuote] = useState(null);
  const [type, setType] = useState("Ações");
  const [quantity, setQuantity] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [operationDate, setOperationDate] = useState(getToday());
  const [quoteError, setQuoteError] = useState("");
  const [formError, setFormError] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [isRefreshingIndicators, setIsRefreshingIndicators] = useState(false);
  const [marketIndicators, setMarketIndicators] = useState([]);
  const [marketDataError, setMarketDataError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [editingOperation, setEditingOperation] = useState(null);
  const [investmentToDelete, setInvestmentToDelete] = useState(null);
  const [operationToDelete, setOperationToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const { positions, groups, summary } = useMemo(
    () => buildPortfolio({ investments, investmentOperations, investmentQuotes, fixedIncomeInvestments }),
    [investments, investmentOperations, investmentQuotes, fixedIncomeInvestments],
  );
  const { payments: savedPayments } = history.data;
  const dividends = useMemo(() => buildDividends({
    investments, operations: investmentOperations, assets: market.assets, payments: savedPayments, today,
  }), [investments, investmentOperations, market.assets, savedPayments, today]);
  const performance = useMemo(() => buildPerformance({
    positions, fixedIncomeInvestments, assets: market.assets, payments: dividends, today,
  }), [positions, fixedIncomeInvestments, market.assets, dividends, today]);
  const income = useMemo(() => summarizePayments(dividends, today), [dividends, today]);
  const yearlyIncome = useMemo(() => projectYearlyIncome({ positions, assets: market.assets, today }), [positions, market.assets, today]);
  const positionById = useMemo(() => new Map(positions.map((position) => [position.id, position])), [positions]);
  const selectedGroup = groups.find((group) => group.key === classFilter);
  const visibleGroups = selectedGroup ? [selectedGroup] : groups;
  const scope = selectedGroup ?? summary;
  const selectedHistoryAsset = positionById.get(historyAssetId);
  const historyOperations = selectedHistoryAsset
    ? selectedHistoryAsset.assetOperations.slice().reverse()
    : investmentOperations;
  const visibleOperations = historyOperations.filter((operation) =>
    (historyType === "all" || operation.operationType === historyType) &&
    (!historyStart || operation.operationDate >= historyStart) &&
    (!historyEnd || operation.operationDate <= historyEnd));
  const operationsByMonth = new Map();
  if (area === "operations") {
    for (const operation of visibleOperations) {
      const key = operation.operationDate.slice(0, 7);
      const month = operationsByMonth.get(key) ?? { buy: 0, sell: 0 };
      const value = operation.quantity * operation.unitPrice;
      if (operation.operationType === "buy") month.buy += value;
      else month.sell += value;
      operationsByMonth.set(key, month);
    }
  }
  const lastQuoteUpdate = Object.values(investmentQuotes)
    .map((quote) => quote.updatedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  const groupTickers = selectedGroup && new Set(positions.filter((position) => selectedGroup.positions.some((item) => item.type === position.type)).map((position) => position.ticker));
  const scopeIncome = groupTickers ? summarizePayments(dividends.filter((item) => groupTickers.has(item.assetLabel)), today) : income;
  const isFixedEntry = ["treasury", "fixed"].includes(entryType) && !editingOperation;
  const isCrypto = type === "Criptomoedas";

  function pickEntryType(key) {
    setEntryType(key);
    if (["treasury", "fixed"].includes(key)) return;
    setType(key);
    setSelectedQuote(null);
    setQuoteError("");
  }

  function resetForm() {
    setOperationType("buy");
    setTicker("");
    setSelectedQuote(null);
    setType("Ações");
    setEntryType("Ações");
    setQuantity("");
    setUnitPrice("");
    setOperationDate(getToday());
    setQuoteError("");
    setFormError("");
    setIsSaving(false);
    setEditingOperation(null);
  }

  function closeForm() {
    setShowForm(false);
    resetForm();
  }

  async function searchTicker() {
    const normalizedTicker = ticker.trim().toUpperCase();
    if (!normalizedTicker) return;
    setIsSearching(true);
    setQuoteError("");
    setSelectedQuote(null);
    const existingInvestment = investments.find((investment) => investment.ticker === normalizedTicker);
    const { error, quote } = await onFindAsset(normalizedTicker, existingInvestment?.type ?? type);

    if (!quote) {
      setQuoteError(error);
      setIsSearching(false);
      return;
    }

    setSelectedQuote({ ...quote, name: existingInvestment?.name ?? quote.name });
    setTicker(quote.ticker);
    setType(existingInvestment?.type ?? (type === "Ações" ? guessType(quote.ticker, quote.name) : type));
    setUnitPrice(String(quote.price));
    setIsSearching(false);
  }

  async function refreshPrices() {
    setQuoteError("");
    const error = await market.refresh();
    if (error) setQuoteError(error);
  }

  async function refreshIndicators() {
    setIsRefreshingIndicators(true);
    setMarketDataError("");
    const result = await onGetMarketIndicators();
    if (result.error) setMarketDataError(result.error);
    else setMarketIndicators(result.indicators);
    setIsRefreshingIndicators(false);
  }

  function startOperation(position, nextOperationType) {
    setOperationType(nextOperationType);
    setTicker(position.ticker);
    setSelectedQuote({ ticker: position.ticker, name: position.name, price: position.currentPrice });
    setType(position.type);
    setEntryType(position.type);
    setUnitPrice(position.currentPrice === null ? "" : String(position.currentPrice));
    setShowForm(true);
  }

  function startEditing(operation) {
    const investment = investments.find((item) => item.id === operation.investmentId);
    const position = positions.find((item) => item.id === operation.investmentId);

    setEditingOperation(operation);
    setOperationType(operation.operationType);
    setTicker(investment.ticker);
    setSelectedQuote({ ticker: investment.ticker, name: investment.name, price: position.currentPrice });
    setType(investment.type);
    setQuantity(String(operation.quantity));
    setUnitPrice(String(operation.unitPrice));
    setOperationDate(operation.operationDate);
    setQuoteError("");
    setFormError("");
    setShowForm(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");
    if (!selectedQuote) {
      setFormError("Busque e confirme o ticker antes de salvar.");
      return;
    }

    if (!operationDate || quantity === "" || unitPrice === "" || Number(quantity) <= 0 || Number(unitPrice) <= 0) {
      setFormError("Preencha os valores da operação corretamente.");
      return;
    }

    const selectedPosition = positions.find((position) => position.ticker === selectedQuote.ticker);
    const positionWithoutEditedOperation = editingOperation
      ? { ...selectedPosition, assetOperations: selectedPosition.assetOperations.filter((operation) => operation.id !== editingOperation.id) }
      : selectedPosition;
    const availableQuantity = getAvailableQuantity(positionWithoutEditedOperation, operationDate);
    if (operationType === "sell" && Number(quantity) > availableQuantity) {
      setFormError(`Você tinha ${quantityFormatter.format(availableQuantity)} unidades disponíveis nessa data.`);
      return;
    }

    const operationToSave = {
      createdAt: editingOperation?.createdAt ?? new Date().toISOString(),
      operationDate,
      operationType,
      quantity: Number(quantity),
    };
    if (selectedPosition && leavesNegativeBalance(selectedPosition, operationToSave, editingOperation?.id)) {
      setFormError("Essa alteração deixaria uma venda posterior sem quantidade disponível.");
      return;
    }

    setIsSaving(true);
    const operationData = { name: selectedQuote.name, operationDate, operationType, quantity: Number(quantity), ticker: selectedQuote.ticker, type, unitPrice: Number(unitPrice) };
    const error = editingOperation
      ? await onUpdateOperation(editingOperation.id, operationData)
      : await onAddOperation(operationData);
    if (error) {
      setFormError(error);
      setIsSaving(false);
      return;
    }
    closeForm();
  }

  async function confirmDelete() {
    const position = operationToDelete && positionById.get(operationToDelete.investmentId);
    if (operationToDelete?.operationType === "buy" && position && leavesNegativeBalance(position, null, operationToDelete.id)) {
      setDeleteError("Essa compra não pode ser excluída: uma venda posterior ficaria sem saldo.");
      return;
    }
    setIsDeleting(true);
    const error = investmentToDelete
      ? await onDeleteInvestment(investmentToDelete.id)
      : await onDeleteOperation(operationToDelete.id);
    if (error) {
      setDeleteError(error);
      setIsDeleting(false);
      return;
    }
    setInvestmentToDelete(null);
    setOperationToDelete(null);
    setIsDeleting(false);
  }

  const isSale = operationType === "sell";

  return (
    <section className="investments-page">
      <header className="page-header">
        <div><h1>Investimentos</h1><p>Acompanhe seu patrimônio, preço médio e rentabilidade.</p></div>
        {!showForm && !importSource && (
          <div className="investment-header-actions">
            <button className="secondary-button" onClick={() => setImportSource("bank")} type="button">Trazer do banco</button>
            <button className="secondary-button" onClick={() => setImportSource("b3")} type="button">Importar da B3</button>
            <button className="secondary-button" disabled={market.isLoading || summary.count === 0} onClick={refreshPrices} type="button">{market.isLoading ? "Atualizando..." : "Atualizar preços"}</button>
            <button className="primary-button" onClick={() => setShowForm(true)} type="button">+ Registrar compra</button>
          </div>
        )}
      </header>

      {quoteError && !showForm && <p className="data-error" role="alert">{quoteError}</p>}
      {market.error && !quoteError && !showForm && <p className="data-error" role="alert">{market.error}</p>}
      {marketDataError && !showForm && <p className="data-error" role="alert">{marketDataError}</p>}

      {importSource ? (
        <InvestmentImport
          fixedIncomeInvestments={fixedIncomeInvestments}
          history={history}
          investmentOperations={investmentOperations}
          investments={investments}
          onClose={() => setImportSource(null)}
          onFetchBank={onFetchBankInvestments}
          onImport={onImport}
          source={importSource}
        />
      ) : showForm ? (
        <section className="investment-entry panel">
          {!isSale && !editingOperation && <div className="investment-entry-choice">
            <span>Tipo de investimento</span>
            <div className="investment-type-picker" role="group" aria-label="Tipo de investimento">
              {entryTypes.map(([key, label]) => <button key={key} aria-pressed={entryType === key} className={entryType === key ? "entry-tab active" : "entry-tab"} onClick={() => pickEntryType(key)} type="button">{label}</button>)}
            </div>
          </div>}
          {isFixedEntry && <div className="form-heading"><h2>Registrar compra</h2><p>{entryType === "treasury" ? "Escolha o título e informe quanto aplicou. O valor atual segue o preço oficial do Tesouro." : "Informe os dados da aplicação. O valor atual é calculado pelo CDI, pelo IPCA ou pela taxa fixa."}</p></div>}
          {isFixedEntry ? (
            <FixedIncomeSection key={entryType} embedded isTreasury={entryType === "treasury"} onCancelEntry={closeForm} onSave={onSaveFixedIncome} />
          ) : (
        <form className="investment-form" noValidate onSubmit={handleSubmit}>
          <div className="form-heading"><h2>{editingOperation ? "Editar" : "Registrar"} {isSale ? "venda" : "compra"}</h2><p>Informe os dados reais da sua operação.</p></div>

          <label className="form-field investment-ticker-field" htmlFor="investment-ticker">{isCrypto ? "Sigla da moeda" : "Código do ativo"} *
            <div>
              <input disabled={isSale || Boolean(editingOperation)} id="investment-ticker" maxLength="12" onChange={(event) => { setTicker(event.target.value.toUpperCase()); setSelectedQuote(null); }} placeholder={tickerExamples[type] ?? "Ex.: PETR4"} required type="text" value={ticker} />
              {!isSale && !editingOperation && <button className="secondary-button" disabled={isSearching} onClick={searchTicker} type="button">{isSearching ? "Buscando..." : "Buscar"}</button>}
            </div>
            {quoteError && <span className="form-error">{quoteError}</span>}
          </label>

          <div className="investment-quote-preview">
            {selectedQuote ? <><strong>{selectedQuote.name}</strong><span>{selectedQuote.ticker} · Cotação: {selectedQuote.price === null ? "não atualizada" : formatPrice(selectedQuote.price)}</span></> : <span>Busque o código para confirmar o ativo e trazer o preço de agora.</span>}
          </div>

          <label className="form-field" htmlFor="investment-type">Tipo *
            <select disabled={isSale || Boolean(editingOperation)} id="investment-type" onChange={(event) => setType(event.target.value)} required value={type}>{investmentTypes.map((investmentType) => <option key={investmentType}>{investmentType}</option>)}</select>
          </label>
          <label className="form-field" htmlFor="investment-quantity">Quantidade {isSale ? "vendida" : "comprada"} *
            <input id="investment-quantity" min="0.00000001" onChange={(event) => setQuantity(event.target.value)} required step="0.00000001" type="number" value={quantity} />
          </label>
          <label className="form-field" htmlFor="investment-unit-price">Preço {isSale ? "recebido" : "pago"} por unidade *
            <NumberInput decimals={8} id="investment-unit-price" min={0} onChange={setUnitPrice} prefix="R$" required value={unitPrice} />
          </label>
          <label className="form-field" htmlFor="investment-date">Data da {isSale ? "venda" : "compra"} *
            <input id="investment-date" onChange={(event) => setOperationDate(event.target.value)} required type="date" value={operationDate} />
          </label>

          {Number(quantity) > 0 && Number(unitPrice) > 0 && <p className="form-field-wide">Total da {isSale ? "venda" : "compra"}: <strong>{currencyFormatter.format(Number(quantity) * Number(unitPrice))}</strong></p>}

          <div className="form-actions">
            {formError && <span className="form-submit-error">{formError}</span>}
            <button className="secondary-button" onClick={closeForm} type="button">Cancelar</button>
            <button className="primary-button" disabled={isSaving || !selectedQuote} type="submit">{isSaving ? "Salvando..." : editingOperation ? "Salvar alterações" : `Salvar ${isSale ? "venda" : "compra"}`}</button>
          </div>
        </form>
          )}
        </section>
      ) : (
        <>
          <nav className="investment-subnav" aria-label="Áreas de investimentos">
            {[...areas, planningArea].map(([key, label]) => (
              <button key={key} className={area === key ? "entry-tab active" : "entry-tab"} aria-current={area === key ? "page" : undefined} type="button" onClick={() => { setArea(key); if (key === "operations") setHistoryAssetId(""); }}>{label}</button>
            ))}
          </nav>
          {["overview", "positions", "wealth"].includes(area) && (
            <div className="portfolio-filters">
              <label className="form-field" htmlFor="portfolio-class">Classe
                <select id="portfolio-class" value={selectedGroup?.key ?? "all"} onChange={(event) => setClassFilter(event.target.value)}>
                  <option value="all">Todas as classes</option>
                  {groups.map((group) => <option key={group.key} value={group.key}>{group.label}</option>)}
                </select>
              </label>
              {area === "positions" && <label className="form-field" htmlFor="portfolio-sort">Ordenar por
                <select id="portfolio-sort" value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                  <option value="value">Maior saldo</option><option value="name">Nome</option>
                </select>
              </label>}
            </div>
          )}

          {area === "overview" && <>
            <PortfolioOverview scope={scope} groups={visibleGroups} income={scopeIncome} performance={selectedGroup ? null : performance} />
            {!selectedGroup && <WealthChart months={performance.months} />}
          </>}
          {area === "returns" && <>
            <PerformanceSummary performance={performance} />
            <PortfolioBenchmarks returns={performance} />
            {returns.snapshotCount > 0 && <CollapsibleSection className="market-indicators" description="Cálculo pelos saldos registrados à mão." title="Rentabilidade pelos saldos registrados">
              <PortfolioReturns returns={returns} summary={summary} loading={history.loading} error={history.error} onRetry={history.retry} onOpenWealth={() => setArea("wealth")} />
            </CollapsibleSection>}
          <CollapsibleSection
            actions={<button className="secondary-button" disabled={isRefreshingIndicators} onClick={refreshIndicators} type="button">{isRefreshingIndicators ? "Atualizando..." : "Atualizar indicadores"}</button>}
            className="market-indicators"
            description="Selic, CDI e IPCA para comparar seus investimentos."
            meta={marketIndicators.length > 0 ? `${marketIndicators.length} indicadores` : "Não atualizado"}
            title="Indicadores"
          >
            {marketIndicators.length > 0 ? (
              <div className="market-indicator-cards">
                {marketIndicators.map((indicator) => (
                  <article key={indicator.key}><span>{indicator.name}</span><strong>{Number(indicator.value).toFixed(2)}%</strong><small>{indicator.unit} · ref. {indicator.referenceDate}</small></article>
                ))}
              </div>
            ) : <p className="empty-message">Clique em atualizar para consultar Selic, CDI e IPCA.</p>}
          </CollapsibleSection>
          </>}
          {area === "dividends" && <>
          <PaymentHistory history={history} payments={dividends} yearlyIncome={yearlyIncome} today={today} assetLabels={assetLabels} incomeGoal={goals.income} />
          </>}
          {area === "wealth" && <>
            <PortfolioOverview scope={scope} groups={visibleGroups} allocationOnly />
            <WealthChart months={performance.months} />
            <CollapsibleSection className="market-indicators" description="Opcional. O gráfico acima já é calculado pelas suas compras." title="Saldos e aportes registrados à mão">
              <WealthHistory history={history} today={today} isFiltered={!!selectedGroup} />
            </CollapsibleSection>
          </>}

          {area === "positions" && (
            <section className="panel portfolio-positions" aria-label="Sua carteira">
              <h2>Sua carteira</h2>
              <p>Os preços se atualizam sozinhos ao abrir o app.{lastQuoteUpdate && ` Última atualização: ${formatQuoteDate(lastQuoteUpdate)}.`}</p>
              {visibleGroups.filter((group) => group.count > 0).map((group) => (
                <section key={group.key} className="portfolio-class">
                  <h3>{group.label} · {group.count} {group.count === 1 ? "posição" : "posições"}</h3>
                  <dl className="portfolio-class-totals">
                    <div><dt>Aplicado</dt><dd>{currencyFormatter.format(group.cost)}</dd></div>
                    <div><dt>{group.hasMissingValues ? "Saldo estimado" : "Saldo atual"}</dt><dd>{currencyFormatter.format(group.currentValue)}</dd></div>
                    <div><dt>{group.hasMissingValues ? "Resultado parcial" : "Resultado em aberto"}</dt><dd>{group.openResult == null ? "Indisponível" : currencyFormatter.format(group.openResult)}</dd></div>
                    <div><dt>Retorno sobre custo</dt><dd>{!group.hasMissingValues && group.cost > 0 ? shareFormatter.format(group.openResult / group.cost) : "Indisponível"}</dd></div>
                    <div><dt>{summary.hasMissingValues ? "Participação estimada" : "Participação na carteira"}</dt><dd>{summary.currentValue > 0 ? shareFormatter.format(group.currentValue / summary.currentValue) : "Indisponível"}</dd></div>
                    {goals.targets?.[group.key] != null && <div><dt>Participação ideal</dt><dd>{shareFormatter.format(goals.targets[group.key] / 100)}{summary.currentValue > 0 && (() => {
                      const difference = group.currentValue / summary.currentValue * 100 - goals.targets[group.key];
                      return Math.abs(difference) < 0.01 ? " · na meta" : ` · ${Math.abs(difference).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} p.p. ${difference > 0 ? "acima" : "abaixo"}`;
                    })()}</dd></div>}
                  </dl>
                  {group.positions.length > 0 && (
              <div className="investment-cards">
                {sortedBy(group.positions, sortBy, (item) => item.currentValue ?? item.positionCost).map((position) => {
                  const percentage = position.positionCost > 0 ? (position.unrealizedResult / position.positionCost) * 100 : 0;
                  // Os alvos antigos ficavam só no navegador, pelo id do ativo.
                  const oldTarget = goals.priceTargets?.[position.id];
                  const target = priceTargets.items[position.ticker] ?? (oldTarget > 0 ? { price: oldTarget, source: "manual", date: null } : null);
                  const priceTarget = target?.price;
                  const result = getAssetResult(position, dividends, today);
                  return (
                    <article className="investment-card" key={position.id}>
                      <div className="investment-card-heading"><div><span>{position.type}</span><h3>{position.name}</h3><small>{position.ticker}</small></div><strong>{position.currentValue === null ? "Preço não atualizado" : currencyFormatter.format(position.currentValue)}</strong></div>
                      <div className="investment-details"><span>Quantidade <strong>{quantityFormatter.format(position.totalQuantity)}</strong></span><span>Preço médio <strong>{formatPrice(position.averagePrice)}</strong></span><span>Preço atual <strong>{position.currentPrice === null ? "—" : formatPrice(position.currentPrice)}</strong></span><span>Proventos recebidos<strong>{currencyFormatter.format(result.dividends)}</strong></span><span>Rentabilidade com proventos<strong className={result.profitability === null ? "" : result.profitability < 0 ? "expense-text" : "income-text"}>{result.profitability === null ? "—" : shareFormatter.format(result.profitability)}</strong></span><span>Participação {summary.hasMissingValues ? "estimada" : "na carteira"}<strong>{summary.currentValue > 0 ? shareFormatter.format((position.currentValue ?? position.positionCost) / summary.currentValue) : "Indisponível"}</strong></span></div>
                      <div className="investment-card-footer"><span className={position.currentPrice === null ? "fixed-income-unpriced" : position.unrealizedResult < 0 ? "expense-text" : "income-text"}>{position.currentPrice === null ? "Atualize para calcular o resultado" : `${currencyFormatter.format(position.unrealizedResult)} (${shareFormatter.format(percentage / 100)})`}</span><div><button className="portfolio-action portfolio-buy" onClick={() => startOperation(position, "buy")} type="button">+ Compra</button><button className="portfolio-action portfolio-sell" onClick={() => startOperation(position, "sell")} type="button">Venda</button><button className="portfolio-action portfolio-delete" onClick={() => { setInvestmentToDelete(position); setDeleteError(""); }} type="button">Excluir</button></div></div>
                      <button className="text-button" type="button" onClick={() => { setHistoryAssetId(position.id); setHistoryType("all"); setHistoryStart(""); setHistoryEnd(""); setArea("operations"); }}>Ver histórico de {position.ticker}</button>
                      <details>
                        <summary>Detalhes e preço-alvo{priceTarget != null ? ` · ${currencyFormatter.format(priceTarget)}` : ""}</summary>
                        <dl className="portfolio-class-totals">
                          <div><dt>Variação da cotação sobre o preço médio</dt><dd>{position.currentPrice != null && position.averagePrice > 0 ? shareFormatter.format(position.currentPrice / position.averagePrice - 1) : "Indisponível"}</dd></div>
                          <div><dt>Resultado realizado em vendas</dt><dd>{currencyFormatter.format(position.realizedResult)}</dd></div>
                          <div><dt>Proventos de 12 meses sobre o custo</dt><dd>{result.yieldOnCost === null ? "—" : shareFormatter.format(result.yieldOnCost)}</dd></div>
                          {target && <div><dt>Preço-alvo</dt><dd>{currencyFormatter.format(target.price)}</dd></div>}
                          {target && <div><dt>Baseado em</dt><dd>{targetSources[target.source]}{target.date && ` · ${target.date.split("-").reverse().join("/")}`}</dd></div>}
                          {target && position.currentPrice > 0 && <div><dt>Preço atual em relação ao alvo</dt><dd className={position.currentPrice > target.price ? "expense-text" : "income-text"}>{shareFormatter.format(Math.abs(position.currentPrice / target.price - 1))} {position.currentPrice > target.price ? "acima" : "abaixo"}</dd></div>}
                        </dl>
                        <form className="portfolio-record-form" onSubmit={async (event) => {
                          event.preventDefault();
                          const raw = new FormData(event.currentTarget).get("target");
                          const error = await priceTargets.save(position.ticker, raw === "" ? null : Number(raw));
                          if (!error && oldTarget != null) {
                            const next = { ...goals, priceTargets: { ...goals.priceTargets } };
                            delete next.priceTargets[position.id];
                            savePortfolioGoals(userId, next);
                            setGoals(next);
                          }
                          setPriceTargetMessage({ id: position.id, error: Boolean(error), text: error ?? (raw === "" ? "Preço-alvo removido." : "Preço-alvo salvo na sua conta.") });
                        }}>
                          <label className="form-field">Preço-alvo (R$)<input name="target" type="number" min="0.01" step="0.01" defaultValue={priceTarget ?? ""} key={priceTarget ?? "vazio"} /></label>
                          <button className="secondary-button" type="submit">Salvar preço-alvo</button>
                        </form>
                        {priceTargetMessage?.id === position.id && <p role={priceTargetMessage.error ? "alert" : "status"}>{priceTargetMessage.text}</p>}
                      </details>
                    </article>
                  );
                })}
              </div>
            )}
            {group.fixedIncomeInvestments.length > 0 && (
              <FixedIncomeSection headingId={`fixed-income-${group.key}`} title={group.label} investments={sortedBy(group.fixedIncomeInvestments, sortBy, (item) => item.currentAmount ?? item.amountInvested)} onDelete={onDeleteFixedIncome} onSave={onSaveFixedIncome} />
            )}
                </section>
              ))}
              {scope.count === 0 && <p className="empty-message">Nenhuma posição aberta para a seleção.</p>}
            </section>
          )}

          {area === "planning" && <>
            <PortfolioGoals goals={goals} summary={summary}
              historyAvailable={!history.loading && !history.error}
              monthlyIncome={income.monthTotal}
              monthlyDeposits={history.data.flows.reduce((total, flow) => flow.type === "deposit" && flow.date <= today && flow.date.slice(0, 7) === today.slice(0, 7) ? total + flow.amount : total, 0)}
              onSave={(next) => { savePortfolioGoals(userId, next); setGoals(next); }} />
            <PortfolioPlanning positions={positions} groups={groups} summary={summary} targets={goals.targets} />
          </>}
          {area === "operations" && <>
            <div className="portfolio-filters">
              <button className="secondary-button" type="button" onClick={() => setArea("dividends")}>Gerenciar proventos</button>
              <button className="secondary-button" type="button" onClick={() => setArea("wealth")}>Gerenciar aportes e retiradas</button>
            </div>
            <div className="portfolio-filters">
            <label className="form-field portfolio-history-filter" htmlFor="portfolio-history-asset">Ativo
              <select id="portfolio-history-asset" value={selectedHistoryAsset?.id ?? ""} onChange={(event) => setHistoryAssetId(event.target.value)}>
                <option value="">Todos os ativos</option>
                {positions.map((position) => <option key={position.id} value={position.id}>{position.ticker} · {position.name}</option>)}
              </select>
            </label>
            <label className="form-field">Operação<select value={historyType} onChange={(event) => setHistoryType(event.target.value)}><option value="all">Todas</option><option value="buy">Compra</option><option value="sell">Venda</option></select></label>
            <label className="form-field">De<input type="date" value={historyStart} onChange={(event) => setHistoryStart(event.target.value)} /></label>
            <label className="form-field">Até<input type="date" value={historyEnd} onChange={(event) => setHistoryEnd(event.target.value)} /></label>
            </div>
            {historyStart && historyEnd && historyStart > historyEnd && <p role="alert">A data inicial deve ser anterior ou igual à final.</p>}
            {operationsByMonth.size > 0 && <section className="panel portfolio-history-panel">
              <h2>Compras e vendas por mês</h2><p>Valores sem taxas. Essas operações não representam aportes ou retiradas.</p>
              <div className="portfolio-table-scroll"><table className="portfolio-return-table">
                <thead><tr><th scope="col">Mês</th><th scope="col">Compras</th><th scope="col">Vendas</th></tr></thead>
                <tbody>{[...operationsByMonth].sort(([a], [b]) => b.localeCompare(a)).map(([key, month]) => <tr key={key}><th scope="row">{key.split("-").reverse().join("/")}</th><td>{currencyFormatter.format(month.buy)}</td><td>{currencyFormatter.format(month.sell)}</td></tr>)}</tbody>
              </table></div>
            </section>}
          {visibleOperations.length > 0 && (
            <CollapsibleSection
              className="investment-history"
              defaultOpen
              description="Compras e vendas registradas na carteira."
              meta={`${visibleOperations.length} operações`}
              title="Histórico de operações"
            >
              {visibleOperations.map((operation) => {
                const investment = positionById.get(operation.investmentId);
                const isOperationSale = operation.operationType === "sell";
                const operationValue = operation.quantity * operation.unitPrice;
                return <div className="investment-operation" key={operation.id}><div><strong>{investment?.ticker} · {isOperationSale ? "Venda" : "Compra"}</strong><span>{quantityFormatter.format(operation.quantity)} unidades · {formatDate(operation.operationDate)}</span></div><div><strong className={isOperationSale ? "income-text" : ""}>{currencyFormatter.format(operationValue)}</strong><button className="edit-button" onClick={() => startEditing(operation)} type="button">Editar</button><button className="delete-button" onClick={() => { setOperationToDelete(operation); setDeleteError(""); }} type="button">Excluir</button></div></div>;
              })}
            </CollapsibleSection>
          )}
            {visibleOperations.length === 0 && <p className="empty-message">Nenhuma compra ou venda para a seleção.</p>}
          </>}
        </>
      )}

      <ConfirmDialog confirmLabel={investmentToDelete ? "Excluir ativo" : "Excluir operação"} error={deleteError} isLoading={isDeleting} isOpen={Boolean(investmentToDelete || operationToDelete)} message={investmentToDelete ? `O ativo "${investmentToDelete.name}" e seu histórico serão removidos.` : "A operação será removida e todos os valores serão recalculados."} onCancel={() => { setInvestmentToDelete(null); setOperationToDelete(null); }} onConfirm={confirmDelete} title={investmentToDelete ? "Excluir ativo?" : "Excluir operação?"} />
    </section>
  );
}

export default Investments;
