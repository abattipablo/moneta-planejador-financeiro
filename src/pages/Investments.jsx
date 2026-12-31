import { useMemo, useState } from "react";
import "./Investments.css";
import CollapsibleSection from "../components/CollapsibleSection";
import ConfirmDialog from "../components/ConfirmDialog";
import FixedIncomeSection from "../components/FixedIncomeSection";
import InvestmentImport from "../components/InvestmentImport";
import NumberInput from "../components/NumberInput";
import { AssetPerformance, MonthlyPerformance, PerformanceCards } from "../components/PerformanceSummary";
import { AllocationPanel, ConsolidationPanel } from "../components/PortfolioAllocation";
import PortfolioAnalysis from "../components/PortfolioAnalysis";
import PortfolioAssets from "../components/PortfolioAssets";
import PortfolioBenchmarks from "../components/PortfolioBenchmarks";
import PortfolioClasses from "../components/PortfolioClasses";
import PortfolioDividends from "../components/PortfolioDividends";
import PortfolioGoals from "../components/PortfolioGoals";
import { WealthHistory } from "../components/PortfolioHistory";
import PortfolioOperations from "../components/PortfolioOperations";
import PortfolioOverview from "../components/PortfolioOverview";
import { ClassSelect, PortfolioIcon } from "../components/PortfolioParts";
import PortfolioPlanning from "../components/PortfolioPlanning";
import PortfolioReturns from "../components/PortfolioReturns";
import WealthChart from "../components/WealthChart";
import { guessType } from "../lib/b3Import";
import { buildDividends } from "../lib/dividendForecast";
import { buildPortfolio, getAvailableQuantity, getVariableClass } from "../lib/investmentPortfolio";
import { filterByClass } from "../lib/portfolioCharts";
import { formatMoney, formatPrice, formatQuantity } from "../lib/portfolioFormat";
import { summarizePayments } from "../lib/portfolioHistory";
import { buildAverageHistory, getMilestones } from "../lib/portfolioMilestones";
import { buildPerformance } from "../lib/portfolioPerformance";
import { buildPortfolioReturns } from "../lib/portfolioReturns";
import { useBenchmarks } from "../lib/useBenchmarks";
import { useAssetProfiles } from "../lib/useTickerData";
import { usePortfolioHistory } from "../lib/usePortfolioHistory";

const investmentTypes = ["Ações", "Fundos imobiliários", "ETFs", "Criptomoedas", "Outros"];
const entryTypes = [
  ["Ações", "Ações"], ["Fundos imobiliários", "FIIs"], ["ETFs", "ETFs"], ["Criptomoedas", "Criptomoedas"],
  ["treasury", "Tesouro Direto"], ["fixed", "Renda fixa"], ["Outros", "Outros"],
];
const tickerExamples = { "Ações": "Ex.: PETR4", "Fundos imobiliários": "Ex.: HGLG11", ETFs: "Ex.: IVVB11", Criptomoedas: "Ex.: BTC, ETH ou SOL", Outros: "Ex.: AAPL34" };

function getToday() {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function formatQuoteDate(date) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(date));
}

const areas = [
  ["overview", "Resumo"], ["dividends", "Proventos"], ["returns", "Rentabilidade"], ["wealth", "Patrimônio"],
  ["planning", "Metas"], ["analysis", "Análise"], ["operations", "Lançamentos"],
];
const noRows = [];
const isInClass = (position, classKey) => Boolean(position) && getVariableClass(position.type) === classKey;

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

function Investments({ fixedIncomeInvestments, investmentOperations, investmentQuotes, investments, market, onAddOperation, onDeleteFixedIncome, onDeleteInvestment, onDeleteOperation, onGetMarketIndicators, onFetchBankInvestments, onFindAsset, onImport, onSaveFixedIncome, onUpdateOperation, portfolioGoals, priceTargets, userId }) {
  const history = usePortfolioHistory(userId);
  const today = getToday();
  const goals = portfolioGoals.value ?? {};
  const returns = useMemo(() => buildPortfolioReturns(history.data.snapshots, history.data.flows, today),
    [history.data.snapshots, history.data.flows, today]);
  const assetLabels = [...new Set([...investments.map((item) => item.ticker), ...fixedIncomeInvestments.map((item) => item.name)])];
  const [showForm, setShowForm] = useState(false);
  const [importSource, setImportSource] = useState(null);
  const [area, setArea] = useState("overview");
  const [classFilter, setClassFilter] = useState("all");
  const [operationQuery, setOperationQuery] = useState("");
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
  const positionById = useMemo(() => new Map(positions.map((position) => [position.id, position])), [positions]);
  const selectedClass = groups.some((group) => group.key === classFilter) ? classFilter : "all";
  // Uma classe usa as mesmas contas da carteira inteira, só com os ativos dela.
  const classPerformance = useMemo(() => {
    if (selectedClass === "all") return performance;
    const scope = filterByClass({ classKey: selectedClass, groups, positions, fixedIncomeInvestments, payments: dividends });
    return buildPerformance({ ...scope, assets: market.assets, today });
  }, [selectedClass, performance, groups, positions, fixedIncomeInvestments, dividends, market.assets, today]);
  const averageHistory = useMemo(() => buildAverageHistory(dividends, today), [dividends, today]);
  const incomeGoals = getMilestones(goals, "income");
  // Índices, setor e segmento só são consultados quando abre uma aba que usa cada um.
  const profileData = useAssetProfiles(positions, area === "wealth" || area === "analysis");
  const benchmarkData = useBenchmarks(area === "returns" || area === "analysis" ? performance.rows : noRows);
  const lastQuoteUpdate = Object.values(investmentQuotes)
    .map((quote) => quote.updatedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  const isEmpty = investments.length === 0 && fixedIncomeInvestments.length === 0;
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
      setFormError(`Você tinha ${formatQuantity(availableQuantity)} unidades disponíveis nessa data.`);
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

  function openArea(key) {
    setArea(key);
    if (key === "operations") setOperationQuery("");
  }

  function viewHistory(position) {
    setOperationQuery(position.ticker);
    setArea("operations");
    window.scrollTo(0, 0);
  }

  const isSale = operationType === "sell";

  return (
    <section className="investments-page">
      <header className="page-header">
        <div><h1>Investimentos</h1><p>{lastQuoteUpdate ? `Preços de ${formatQuoteDate(lastQuoteUpdate)}` : "Acompanhe seu patrimônio, proventos e rentabilidade."}</p></div>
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

          {Number(quantity) > 0 && Number(unitPrice) > 0 && <p className="form-field-wide">Total da {isSale ? "venda" : "compra"}: <strong>{formatMoney(Number(quantity) * Number(unitPrice))}</strong></p>}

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
          <nav aria-label="Áreas de investimentos" className="portfolio-tabs">
            {areas.map(([key, label]) => (
              <button
                aria-current={area === key ? "page" : undefined} key={key} type="button"
                onClick={(event) => { openArea(key); event.currentTarget.scrollIntoView({ block: "nearest", inline: "center" }); }}
              ><PortfolioIcon name={key} />{label}</button>
            ))}
          </nav>
          <div className="portfolio-area" key={area}>
          {area === "overview" && <>
            <PortfolioOverview income={income} performance={performance} summary={summary} />
            {isEmpty ? <section className="panel portfolio-empty">
              <h2>Sua carteira começa aqui</h2>
              <p>Registre a primeira compra ou traga tudo de uma vez pelo banco ou pelo arquivo da B3. Os gráficos aparecem em seguida.</p>
              <button className="primary-button" onClick={() => setShowForm(true)} type="button">Registrar a primeira compra</button>
            </section> : <>
              <div className="portfolio-split">
                <WealthChart classKey={selectedClass} groups={groups} months={classPerformance.months} onClassChange={setClassFilter} />
                <AllocationPanel groups={groups} summary={summary} />
              </div>
              <PortfolioAssets
                dividends={dividends} goals={goals} groups={groups} portfolioGoals={portfolioGoals} priceTargets={priceTargets} summary={summary} today={today}
                onDelete={(position) => { setInvestmentToDelete(position); setDeleteError(""); }} onDeleteFixedIncome={onDeleteFixedIncome}
                onOperation={startOperation} onSaveFixedIncome={onSaveFixedIncome} onViewHistory={viewHistory}
              />
            </>}
          </>}
          {area === "dividends" && <PortfolioDividends
            assetLabels={assetLabels} fixedIncomeInvestments={fixedIncomeInvestments} groups={groups} history={history} incomeGoal={incomeGoals.find((target) => target > income.trailingAverage) ?? incomeGoals.at(-1)}
            marketAssets={market.assets} payments={dividends} positions={positions} today={today}
          />}
          {area === "returns" && <>
            {groups.length > 0 && <div className="portfolio-toolbar"><ClassSelect groups={groups} onChange={setClassFilter} value={selectedClass} /></div>}
            <div className="portfolio-split is-side">
              <PerformanceCards performance={classPerformance} />
              <PortfolioBenchmarks benchmarkData={benchmarkData} rows={classPerformance.rows} />
            </div>
            <AssetPerformance dividends={dividends} positions={selectedClass === "all" ? positions : positions.filter((position) => isInClass(position, selectedClass))} today={today} />
            <MonthlyPerformance performance={classPerformance} />
            {returns.snapshotCount > 0 && <CollapsibleSection description="Cálculo pelos saldos registrados à mão." title="Rentabilidade pelos saldos registrados">
              <PortfolioReturns error={history.error} loading={history.loading} onOpenWealth={() => setArea("wealth")} onRetry={history.retry} returns={returns} summary={summary} />
            </CollapsibleSection>}
            <CollapsibleSection
              actions={<button className="secondary-button" disabled={isRefreshingIndicators} onClick={refreshIndicators} type="button">{isRefreshingIndicators ? "Atualizando..." : "Atualizar indicadores"}</button>}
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
          {area === "wealth" && <>
            <WealthChart classKey={selectedClass} groups={groups} months={classPerformance.months} onClassChange={setClassFilter} />
            <ConsolidationPanel groups={groups} summary={summary} targets={goals.targets} />
            <PortfolioClasses groups={groups} profileData={profileData} />
            <CollapsibleSection description="Opcional. O gráfico acima já é calculado pelas suas compras." title="Saldos e aportes registrados à mão">
              <WealthHistory history={history} today={today} />
            </CollapsibleSection>
          </>}
          {area === "planning" && <PortfolioGoals
            goals={goals} historyAvailable={!history.loading && !history.error} key={portfolioGoals.version} averageHistory={averageHistory} averageIncome={income.trailingAverage}
            today={today} wealthHistory={performance.months}
            monthlyDeposits={history.data.flows.reduce((total, flow) => flow.type === "deposit" && flow.date <= today && flow.date.slice(0, 7) === today.slice(0, 7) ? total + flow.amount : total, 0)}
            onSave={portfolioGoals.save} summary={summary}
          />}
          {area === "analysis" && <PortfolioAnalysis
            assets={market.assets} benchmarkData={benchmarkData} fixedIncomeInvestments={fixedIncomeInvestments} goals={goals} groups={groups} income={income} payments={dividends}
            performance={performance} positions={positions} priceTargets={priceTargets} profileData={profileData} summary={summary} today={today}
          />}
          {area === "analysis" && <PortfolioPlanning groups={groups} positions={positions} summary={summary} targets={goals.targets} />}
          {area === "operations" && <PortfolioOperations
            groups={groups} onDeleteFixedIncome={onDeleteFixedIncome} onQueryChange={setOperationQuery} onSaveFixedIncome={onSaveFixedIncome} query={operationQuery} summary={summary}
            onDelete={(operation) => { setOperationToDelete(operation); setDeleteError(""); }} onEdit={startEditing} onOpenArea={openArea}
            operations={investmentOperations} positionById={positionById}
          />}
          </div>
        </>
      )}

      <ConfirmDialog confirmLabel={investmentToDelete ? "Excluir ativo" : "Excluir operação"} error={deleteError} isLoading={isDeleting} isOpen={Boolean(investmentToDelete || operationToDelete)} message={investmentToDelete ? `O ativo "${investmentToDelete.name}" e seu histórico serão removidos.` : "A operação será removida e todos os valores serão recalculados."} onCancel={() => { setInvestmentToDelete(null); setOperationToDelete(null); }} onConfirm={confirmDelete} title={investmentToDelete ? "Excluir ativo?" : "Excluir operação?"} />
    </section>
  );
}

export default Investments;
