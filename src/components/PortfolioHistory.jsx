import { useState } from "react";
import ConfirmDialog from "./ConfirmDialog";
import { buildWealthTimeline } from "../lib/portfolioHistory";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const labels = { payments: "provento", snapshots: "saldo", flows: "movimentação externa" };
const dateLabel = (date) => date?.split("-").reverse().join("/") || "—";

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

export function RecordList({ kind, records, history, today, assetLabels = [] }) {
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

export function HistoryStatus({ history }) {
  return history.loading ? <p role="status">Carregando histórico…</p> : (
    <div className="panel">
      <p role="alert">Não foi possível carregar o histórico. Verifique se a migração do histórico da carteira foi aplicada no Supabase.</p>
      <button className="secondary-button" type="button" onClick={history.retry}>Tentar novamente</button>
    </div>
  );
}

export function WealthHistory({ history, today }) {
  if (history.loading || history.error) return <HistoryStatus history={history} />;
  const { snapshots, flows } = history.data;
  const { points } = buildWealthTimeline(snapshots, flows);
  const max = points.reduce((largest, point) => Math.max(largest, point.amount), 1);
  return <>
    <section className="panel portfolio-history-panel">
      <h2>Evolução do patrimônio total</h2>
      <p>Saldos nas datas registradas. A diferença após fluxos usa apenas aportes e retiradas informados desde o primeiro saldo; não é rentabilidade.</p>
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
