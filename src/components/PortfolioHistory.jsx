import { useState } from "react";
import CollapsibleSection from "./CollapsibleSection";
import ConfirmDialog from "./ConfirmDialog";
import { summarizePayments, buildWealthTimeline } from "../lib/portfolioHistory";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const labels = { payments: "provento", snapshots: "saldo", flows: "movimentação externa" };
const dateLabel = (date) => date?.split("-").reverse().join("/") || "—";
const monthLabel = (month) => month.split("-").reverse().join("/");

function RecordForm({ kind, initial, today, onSave, onClose, assetLabels }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isPayment = kind === "payments";
  const isFlow = kind === "flows";

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const amount = Number(fields.amount);
    const optionalNumber = (key) => fields[key] === "" ? null : Number(fields[key]);
    const record = isPayment ? {
      assetLabel: fields.assetLabel.trim(), status: fields.status, paymentDate: fields.date,
      exDate: fields.exDate || null, eligibleQuantity: optionalNumber("eligibleQuantity"),
      amountPerUnit: optionalNumber("amountPerUnit"), amount,
    } : { date: fields.date, amount, ...(isFlow ? { type: fields.type } : {}) };
    if (!fields.date || !Number.isFinite(amount) || amount < (kind === "snapshots" ? 0 : 0.01) ||
      (isPayment && (!record.assetLabel || (record.status === "received" && fields.date > today) ||
        (record.exDate && record.exDate > fields.date))) || (!isPayment && fields.date > today)) {
      setError("Confira o valor e as datas. Recebimentos, saldos e movimentações realizadas não podem ter data futura.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const failure = await onSave(kind, { ...record, ...(initial.id ? { id: initial.id } : {}) });
      if (failure) setError(failure.message ?? String(failure));
      else onClose();
    } catch {
      setError("Não foi possível salvar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="portfolio-record-form" onSubmit={submit}>
      {isPayment && <>
        <label className="form-field">Ativo
          <input name="assetLabel" list="portfolio-payment-assets" required maxLength={120} defaultValue={initial.assetLabel} />
        </label>
        <datalist id="portfolio-payment-assets">{assetLabels.map((label) => <option key={label} value={label} />)}</datalist>
        <label className="form-field">Status<select name="status" defaultValue={initial.status ?? "received"}><option value="received">Recebido</option><option value="announced">Anunciado</option></select></label>
      </>}
      {isFlow && <label className="form-field">Tipo<select name="type" defaultValue={initial.type ?? "deposit"}><option value="deposit">Aporte</option><option value="withdrawal">Retirada</option></select></label>}
      <label className="form-field">{isPayment ? "Data de pagamento (prevista ou efetiva)" : "Data"}<input name="date" type="date" required max={isPayment ? undefined : today} defaultValue={initial.paymentDate ?? initial.date ?? today} /></label>
      {isPayment && <>
        <label className="form-field">Data-com (opcional)<input name="exDate" type="date" defaultValue={initial.exDate ?? ""} /></label>
        <label className="form-field">Quantidade elegível (opcional)<input name="eligibleQuantity" type="number" min="0.00000001" step="0.00000001" defaultValue={initial.eligibleQuantity ?? ""} /></label>
        <label className="form-field">Valor por unidade (opcional)<input name="amountPerUnit" type="number" min="0.000000000001" step="0.000000000001" defaultValue={initial.amountPerUnit ?? ""} /></label>
      </>}
      <label className="form-field">{isPayment ? "Valor total (R$)" : "Valor (R$)"}<input name="amount" type="number" min={kind === "snapshots" ? "0" : "0.01"} step="0.01" required defaultValue={initial.amount} /></label>
      <div className="portfolio-record-actions">
        {error && <p role="alert">{error}</p>}
        <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>Cancelar</button>
        <button type="submit" className="primary-button" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
      </div>
    </form>
  );
}

function RecordList({ kind, records, history, today, assetLabels = [] }) {
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isPayment = kind === "payments";
  const isFlow = kind === "flows";
  const title = isPayment ? "Proventos registrados" : isFlow ? "Aportes e retiradas" : "Saldos registrados";
  const sorted = [...records].sort((a, b) => (b.paymentDate ?? b.date).localeCompare(a.paymentDate ?? a.date));

  async function remove() {
    setBusy(true);
    setError("");
    try {
      const failure = await history.remove(kind, deleting.id);
      if (failure) setError(failure.message ?? String(failure));
      else setDeleting(null);
    } catch {
      setError("Não foi possível excluir. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel portfolio-history-panel">
      <div className="panel-title-row">
        <h2>{title}</h2>
        {!editing && <button type="button" className="primary-button" onClick={() => setEditing({})}>Registrar {labels[kind]}</button>}
      </div>
      {isFlow && <p>Registre apenas dinheiro que entrou ou saiu da carteira. Compras, vendas e reinvestimentos dentro dela não são fluxos externos.</p>}
      {kind === "snapshots" && <p>Informe o saldo total no fim do dia, incluindo o caixa da carteira. Use o mesmo critério em todas as datas.</p>}
      {editing && <RecordForm key={editing.id ?? "new"} kind={kind} initial={editing} today={today} onSave={history.save} onClose={() => setEditing(null)} assetLabels={assetLabels} />}
      {sorted.length === 0 && <p>Nenhum registro.</p>}
      {sorted.map((row) => (
        <div className="dividend-row" key={row.id}>
          <div>
            <strong>{isPayment ? row.assetLabel : isFlow ? (row.type === "deposit" ? "Aporte" : "Retirada") : "Saldo da carteira"}</strong>
            <span>{dateLabel(row.paymentDate ?? row.date)}{isPayment ? (row.status === "received" ? " · Recebido" : " · Anunciado") : ""}</span>
            {isPayment && <span>Data-com: {dateLabel(row.exDate)} · Quantidade: {row.eligibleQuantity ?? "—"} · Por unidade: {row.amountPerUnit == null ? "—" : money.format(row.amountPerUnit)}</span>}
          </div>
          <div><strong>{money.format(row.amount)}</strong><div>
            <button type="button" className="edit-button" onClick={() => setEditing(row)} disabled={!!editing}>Editar</button>{" "}
            <button type="button" className="delete-button" onClick={() => { setDeleting(row); setError(""); }} disabled={!!editing}>Excluir</button>
          </div></div>
        </div>
      ))}
      <ConfirmDialog confirmLabel="Excluir registro" error={error} isLoading={busy} isOpen={!!deleting} message="O registro será removido do histórico e dos totais." onCancel={() => setDeleting(null)} onConfirm={remove} title="Excluir registro?" />
    </section>
  );
}

function HistoryStatus({ history }) {
  return history.loading ? <p role="status">Carregando histórico…</p> : (
    <div className="panel">
      <p role="alert">Não foi possível carregar o histórico. Verifique se a migração do histórico da carteira foi aplicada no Supabase.</p>
      <button className="secondary-button" type="button" onClick={history.retry}>Tentar novamente</button>
    </div>
  );
}

/** Uma linha por provento, com a data-com e a quantidade que deram direito a ele. */
function PaymentTable({ rows, showStatus = false }) {
  const [limit, setLimit] = useState(12);
  return <>
    <div className="portfolio-table-scroll"><table className="portfolio-return-table">
      <thead><tr><th scope="col">Ativo</th><th scope="col">Data-com</th><th scope="col">Pagamento</th><th scope="col">Quantidade</th><th scope="col">Por cota</th><th scope="col">Valor líquido</th></tr></thead>
      <tbody>{rows.slice(0, limit).map((row) => <tr key={row.id}>
        <th scope="row">{row.assetLabel}{row.kinds?.length > 0 && <small> · {row.kinds.join(" e ")}</small>}{showStatus && row.isProjected && <small> · se mantiver as cotas</small>}</th>
        <td>{dateLabel(row.comDate ?? row.exDate)}</td>
        <td>{row.isEstimatedDate && "≈ "}{dateLabel(row.paymentDate)}</td>
        <td>{row.eligibleQuantity == null ? "—" : row.eligibleQuantity.toLocaleString("pt-BR", { maximumFractionDigits: 8 })}</td>
        <td>{row.amountPerUnit == null ? "—" : row.amountPerUnit.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 })}</td>
        <td><strong>{money.format(row.amount)}</strong>{row.grossAmount - row.amount >= 0.01 && <><br /><small>{money.format(row.grossAmount)} menos {money.format(row.grossAmount - row.amount)} de IR</small></>}</td>
      </tr>)}</tbody>
    </table></div>
    {rows.length > limit && <button className="secondary-button" type="button" onClick={() => setLimit((current) => current + 24)}>Mostrar mais ({rows.length - limit})</button>}
  </>;
}

export function PaymentHistory({ history, payments, yearlyIncome, today, assetLabels, incomeGoal }) {
  if (history.loading || history.error) return <HistoryStatus history={history} />;
  const received = payments.filter((payment) => payment.status === "received" && payment.paymentDate <= today);
  const upcoming = payments.filter((payment) => payment.status === "announced").reverse();
  const hasEstimate = payments.some((payment) => payment.isEstimatedDate);
  const totals = summarizePayments(payments, today);
  const metrics = [
    ["Recebido no mês", totals.monthTotal], ["Recebido no ano", totals.yearTotal],
    ["Recebido nos últimos 12 meses", totals.trailingTotal], ["Média mensal (12 meses)", totals.trailingAverage],
    ["Total recebido", totals.allTotal], ["Previsto para 12 meses", yearlyIncome], ["A receber", totals.announcedTotal],
  ];
  const months = totals.months.filter((month) => month.received || month.announced);
  const max = months.reduce((largest, month) => Math.max(largest, month.received + month.announced), 1);
  const hasReceived = payments.some((payment) => payment.status === "received" && payment.paymentDate <= today);
  const byAsset = new Map();
  const byYear = new Map();
  for (const payment of payments) {
    if (payment.status !== "received" || payment.paymentDate > today) continue;
    const year = payment.paymentDate.slice(0, 4);
    byAsset.set(payment.assetLabel, (byAsset.get(payment.assetLabel) ?? 0) + payment.amount);
    byYear.set(year, (byYear.get(year) ?? 0) + payment.amount);
  }
  const rollingAverage = totals.months.filter((month) => month.key <= today.slice(0, 7)).map((month, index, series) => ({
    key: month.key,
    value: series.slice(0, index + 1).reduce((sum, item) => sum + item.received, 0) / (index + 1),
  }));

  return <>
    <section className="investment-totals" aria-label="Resumo de proventos">
      {metrics.map(([label, value]) => <article key={label}><span>{label}</span><strong>{money.format(value)}</strong></article>)}
    </section>
    <section className="panel portfolio-history-panel">
      <h2>A receber</h2>
      {upcoming.length === 0 ? <p>Nenhum pagamento anunciado para as suas cotas no momento.</p> : <PaymentTable rows={upcoming} showStatus />}
    </section>
    <section className="panel portfolio-history-panel">
      <h2>Recebidos</h2>
      {received.length === 0 ? <p>Nenhum provento desde a primeira compra registrada.</p> : <PaymentTable rows={received} />}
      <p>Calculado pela quantidade que você tinha na data-com. O JCP já aparece sem o imposto, e o que o banco confirmou substitui o cálculo.{hasEstimate && " O sinal ≈ marca data de pagamento estimada, e nesses casos o valor pode estar antes do imposto."}</p>
      <p>Proventos não mudam o seu saldo: só entram na carteira quando você registrar uma nova compra.</p>
    </section>
    <section className="panel portfolio-history-panel">
      <h2>Proventos por mês</h2><p>Recebido em verde e a receber em amarelo.</p>
      {months.length === 0 ? <p>Nenhum provento registrado para exibir no período.</p> : months.map((month) => (
        <div className="portfolio-month" key={month.key}>
          <strong>{monthLabel(month.key)}</strong>
          <div className="portfolio-month-bar" aria-hidden="true"><span style={{ width: `${month.received / max * 100}%` }} /><span style={{ width: `${month.announced / max * 100}%` }} /></div>
          <small>{money.format(month.received)} recebido · {money.format(month.announced)} a receber</small>
        </div>
      ))}
    </section>
    {incomeGoal > 0 && <section className="panel portfolio-history-panel">
      <h2>Meta de renda passiva</h2><p>{money.format(totals.monthTotal)} recebidos no mês de uma meta de {money.format(incomeGoal)}.</p>
      <progress aria-label="Progresso da meta de renda passiva" max={incomeGoal} value={Math.min(totals.monthTotal, incomeGoal)} />
    </section>}
    {hasReceived && <section className="panel portfolio-history-panel">
      <h2>Proventos recebidos por ativo e ano</h2>
      <dl className="portfolio-class-totals">
        {[...byAsset].sort((a, b) => b[1] - a[1]).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{money.format(value)}</dd></div>)}
      </dl>
      <dl className="portfolio-class-totals">
        {[...byYear].sort((a, b) => b[0].localeCompare(a[0])).map(([year, value]) => <div key={year}><dt>{year}</dt><dd>{money.format(value)}</dd></div>)}
      </dl>
    </section>}
    {months.some((month) => month.received > 0) && <section className="panel portfolio-history-panel">
      <h2>Evolução da média mensal de proventos</h2>
      <p>Média dos recebimentos registrados desde o início da janela de 12 meses até cada mês.</p>
      {rollingAverage.map((month) => <div className="portfolio-month" key={month.key}>
        <strong>{monthLabel(month.key)} · {money.format(month.value)}</strong>
        <div className="portfolio-month-bar" aria-hidden="true"><span style={{ width: `${month.value / max * 100}%` }} /></div>
      </div>)}
    </section>}
    <CollapsibleSection className="market-indicators" description="Confirmados pelo banco ou digitados por você." meta={`${history.data.payments.length} registros`} title="Proventos registrados à mão ou pelo banco">
      <RecordList kind="payments" records={history.data.payments} history={history} today={today} assetLabels={assetLabels} />
    </CollapsibleSection>
  </>;
}

export function WealthHistory({ history, today, isFiltered }) {
  if (history.loading || history.error) return <HistoryStatus history={history} />;
  const { snapshots, flows } = history.data;
  const { points } = buildWealthTimeline(snapshots, flows);
  const max = points.reduce((largest, point) => Math.max(largest, point.amount), 1);
  return <>
    <section className="panel portfolio-history-panel">
      <h2>Evolução do patrimônio total</h2>
      <p>{isFiltered ? "O filtro de classe vale apenas para a alocação atual. " : ""}Saldos nas datas registradas. A diferença após fluxos usa apenas aportes e retiradas informados desde o primeiro saldo; não é rentabilidade.</p>
      {points.length < 2 && <p>Registre saldos em pelo menos duas datas para comparar a evolução.</p>}
      {points.map((point) => (
        <div className="portfolio-month" key={point.date}>
          <strong>{dateLabel(point.date)} · {money.format(point.amount)}</strong>
          <div className="portfolio-month-bar" aria-hidden="true"><span style={{ width: `${point.amount / max * 100}%` }} /></div>
          <small>Fluxo líquido desde o primeiro saldo: {money.format(point.netFlows)} · Diferença após fluxos registrados: {money.format(point.growth)}</small>
        </div>
      ))}
    </section>
    <RecordList kind="snapshots" records={snapshots} history={history} today={today} />
    <RecordList kind="flows" records={flows} history={history} today={today} />
  </>;
}
