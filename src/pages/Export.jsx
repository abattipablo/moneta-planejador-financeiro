import { useMemo, useState } from "react";
import { buildDividends } from "../lib/dividendForecast";
import { downloadCsv } from "../lib/downloadCsv";
import { buildExportCsv, buildExportRows, exportPeriods, exportTypes, filterExportRows, getExportRange, summarizeExport } from "../lib/exportData";
import { formatMoney, getToday } from "../lib/finance";
import { usePortfolioHistory } from "../lib/usePortfolioHistory";

const groups = [["transactions", "Lançamentos"], ["portfolio", "Carteira de investimentos"]];
const sortNames = (names) => [...new Set(names.filter(Boolean))].sort((first, second) => first.localeCompare(second, "pt-BR"));

function Export({ accounts, fixedIncomeInvestments, investmentOperations, investments, market, transactions, userId }) {
  const today = getToday();
  const history = usePortfolioHistory(userId);
  const [period, setPeriod] = useState("month");
  const [range, setRange] = useState(() => getExportRange("month", today));
  const [selected, setSelected] = useState(() => exportTypes.map((item) => item.key));
  const [filters, setFilters] = useState({ accountId: "", asset: "", category: "", includeOutside: false });
  const [message, setMessage] = useState("");

  const rows = useMemo(() => buildExportRows({
    accounts, investments, transactions, operations: investmentOperations, fixedIncome: fixedIncomeInvestments,
    dividends: buildDividends({
      investments, operations: investmentOperations, assets: market.assets, payments: history.data.payments, today,
    }),
  }), [accounts, investments, transactions, investmentOperations, fixedIncomeInvestments, market.assets, history.data.payments, today]);
  const filtered = useMemo(() => filterExportRows(rows, { ...filters, ...range }), [rows, filters, range]);
  const totals = useMemo(() => summarizeExport(filtered), [filtered]);
  const chosen = filtered.filter((row) => selected.includes(row.key));
  const categories = sortNames(transactions.map((item) => item.category));
  const assets = sortNames(rows.map((row) => row.asset));

  const isInverted = Boolean(range.start && range.end && range.start > range.end);
  const needsDividends = selected.includes("dividend");
  const isWaiting = needsDividends && (history.loading || market.isLoading);
  const hasFailed = needsDividends && Boolean(history.error);

  function changePeriod(value) {
    setMessage("");
    setPeriod(value);
    if (value !== "custom") setRange(getExportRange(value, today));
  }

  function changeDate(name, value) {
    setMessage("");
    setPeriod("custom");
    setRange((current) => ({ ...current, [name]: value }));
  }

  function changeFilter(name, value) {
    setMessage("");
    setFilters((current) => ({ ...current, [name]: value }));
  }

  function toggleTypes(keys, isOn) {
    setMessage("");
    setSelected((current) => [...current.filter((key) => !keys.includes(key)), ...(isOn ? keys : [])]);
  }

  function handleExport() {
    const dates = [range.start && `de-${range.start}`, range.end && `ate-${range.end}`].filter(Boolean).join("-");
    downloadCsv(buildExportCsv(chosen), `moneta-${dates || "completo"}.csv`);
    setMessage("Arquivo gerado. Procure nos downloads do aparelho.");
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Exportar</h1>
          <p>Escolha o período e os tipos para baixar uma planilha.</p>
        </div>
      </header>

      <div className="alert-panels">
        <section className="panel">
          <h2>Período</h2>
          <div className="export-fields">
            <label className="form-field export-wide">
              Período
              <select onChange={(event) => changePeriod(event.target.value)} value={period}>
                {exportPeriods.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="form-field">
              De
              <input onChange={(event) => changeDate("start", event.target.value)} type="date" value={range.start} />
            </label>
            <label className="form-field">
              Até
              <input onChange={(event) => changeDate("end", event.target.value)} type="date" value={range.end} />
            </label>
          </div>
          {isInverted && <p className="expense-text" role="alert">A data inicial está depois da data final.</p>}
        </section>

        {groups.map(([group, title]) => {
          const types = exportTypes.filter((item) => item.group === group);
          const keys = types.map((item) => item.key);
          const hasAll = keys.every((key) => selected.includes(key));
          return (
            <section className="panel" key={group}>
              <div className="panel-title-row">
                <h2>{title}</h2>
                <button className="text-button" onClick={() => toggleTypes(keys, !hasAll)} type="button">{hasAll ? "Desmarcar todos" : "Marcar todos"}</button>
              </div>
              {types.map(({ key, label }) => (
                <label className="alert-option" key={key}>
                  <span>
                    <strong>{label}</strong>
                    <small>{totals[key].count} {totals[key].count === 1 ? "registro" : "registros"} · {formatMoney(totals[key].total)}</small>
                  </span>
                  <input checked={selected.includes(key)} onChange={(event) => toggleTypes([key], event.target.checked)} type="checkbox" />
                </label>
              ))}
              {group === "transactions" ? (
                <>
                  <div className="export-fields">
                    <label className="form-field">
                      Conta
                      <select onChange={(event) => changeFilter("accountId", event.target.value)} value={filters.accountId}>
                        <option value="">Todas</option>
                        {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                      </select>
                    </label>
                    <label className="form-field">
                      Categoria
                      <select onChange={(event) => changeFilter("category", event.target.value)} value={filters.category}>
                        <option value="">Todas</option>
                        {categories.map((item) => <option key={item}>{item}</option>)}
                      </select>
                    </label>
                  </div>
                  <label className="alert-option">
                    <span>
                      <strong>Incluir o que fica fora do orçamento</strong>
                      <small>Transferências entre suas contas, faturas pagas e itens desconsiderados.</small>
                    </span>
                    <input checked={filters.includeOutside} onChange={(event) => changeFilter("includeOutside", event.target.checked)} type="checkbox" />
                  </label>
                </>
              ) : (
                <div className="export-fields">
                  <label className="form-field export-wide">
                    Ativo
                    <select onChange={(event) => changeFilter("asset", event.target.value)} value={filters.asset}>
                      <option value="">Todos</option>
                      {assets.map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </label>
                </div>
              )}
            </section>
          );
        })}

        <section className="panel">
          <h2>{chosen.length} {chosen.length === 1 ? "registro" : "registros"} para exportar</h2>
          <p>O arquivo CSV abre no Excel e no Google Planilhas. Entradas ficam positivas e saídas, negativas.</p>
          <p>Uma compra ou um provento pode aparecer duas vezes: no extrato da conta e na carteira. Para somar os valores, use só um dos dois.</p>
          {hasFailed && <p className="expense-text" role="alert">Não foi possível carregar os proventos. <button className="text-button" onClick={history.retry} type="button">Tentar de novo</button> ou desmarque Proventos.</p>}
          {needsDividends && !isWaiting && market.error && <p role="status">A última consulta ao mercado falhou, então podem faltar proventos calculados.</p>}
          <div className="header-actions">
            <button className="primary-button" disabled={chosen.length === 0 || isInverted || isWaiting || hasFailed} onClick={handleExport} type="button">
              {isWaiting ? "Carregando proventos..." : "Exportar CSV"}
            </button>
          </div>
          {message && <p role="status">{message}</p>}
        </section>
      </div>
    </section>
  );
}

export default Export;
