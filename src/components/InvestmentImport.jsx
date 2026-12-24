import { useState } from "react";
import { getBondName } from "../lib/bondName";
import { bankInvestmentsKey } from "../lib/bankInvestments";
import { planB3Import, readB3Sheets, resolveB3Import } from "../lib/b3Import";
import { formatDate, formatMoney, getToday } from "../lib/finance";

const investmentTypes = ["Ações", "Fundos imobiliários", "ETFs", "Outros"];
const maximumSize = 15 * 1024 * 1024;
const formatQuantity = (value) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 8 }).format(value);
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

function InvestmentImport({ fixedIncomeInvestments, history, investmentOperations, investments, onClose, onFetchBank, onImport, source }) {
  const [file, setFile] = useState(null);
  const [plan, setPlan] = useState(null);
  const [answers, setAnswers] = useState({ prices: {}, types: {}, bonds: {} });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const today = getToday();
  const isBank = source === "bank";

  function review(content) {
    setFile(content);
    setAnswers({ prices: {}, types: {}, bonds: {} });
    setPlan(planB3Import(content, {
      investments, investmentOperations, fixedIncomeInvestments, payments: history.data.payments,
    }, today));
  }

  async function handleFetchBank() {
    setError("");
    setMessage("");
    setPlan(null);
    setIsBusy(true);
    try {
      const content = await onFetchBank();
      if (content.count === 0) throw new Error("O Meu Pluggy não enviou nenhum investimento. Confira se a conexão da corretora está em PLUGGY_ITEM_IDS, no Render.");
      review(content);
    } catch (problem) {
      setError(problem.message);
    }
    setIsBusy(false);
  }

  async function handleFiles(event) {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length === 0) return;
    setError("");
    setMessage("");
    setIsBusy(true);
    try {
      if (files.some((item) => !/\.xlsx$/i.test(item.name))) throw new Error("Escolha os arquivos em Excel (.xlsx) baixados da B3.");
      if (files.some((item) => item.size > maximumSize)) throw new Error("O arquivo passa de 15 MB.");
      // Carrega o leitor de planilhas só quando ele é usado.
      const { default: readWorkbook } = await import("read-excel-file/browser");
      const sheets = [];
      for (const item of files) {
        try {
          sheets.push(...await readWorkbook(item));
        } catch {
          throw new Error(`Não consegui abrir ${item.name}. Baixe de novo na B3 e não altere o arquivo.`);
        }
      }
      const content = readB3Sheets(sheets, today);
      if (content.kinds.size === 0) throw new Error("Não reconheci estes arquivos. Use os extratos de Negociação, Movimentação ou Posição da B3.");
      review(content);
    } catch (problem) {
      setError(problem.message);
    }
    setIsBusy(false);
  }

  const canSavePayments = !history.loading && !history.error;
  const resolved = plan && resolveB3Import(plan, answers);
  const payments = plan && canSavePayments ? plan.payments : [];
  const linkedIds = new Set(resolved?.fixedIncome.filter((item) => item.isLinked).map((item) => item.existingId));
  const unpriced = plan ? plan.fixedIncome.filter((item) => (
    answers.bonds[item.key]?.target !== "skip" && !resolved.fixedIncome.some((ready) => ready.key === item.key)
  )).map((item) => item.name) : [];
  const missing = plan && isBank && !file.unavailable ? [
    ...plan.missingAssets.filter((ticker) => !file.failed.includes(ticker)),
    ...plan.missingBonds.filter((item) => !linkedIds.has(item.id)).map((item) => item.name),
  ] : [];
  const total = resolved ? resolved.operations.length + resolved.fixedIncome.length + resolved.typeChanges.length + payments.length : 0;
  const assets = plan ? [...new Map([...[...plan.openings, ...plan.operations].filter((item) => item.isNew), ...plan.typeChanges].map((item) => [item.ticker, item])).values()] : [];
  const paymentsTotal = payments.reduce((sum, item) => sum + item.amount, 0);
  const eventNames = file ? [...new Set(file.events.map((item) => `${item.kind} de ${item.ticker} em ${formatDate(item.date)}`))] : [];

  function answer(group, key, value) {
    setAnswers((current) => ({ ...current, [group]: { ...current[group], [key]: value } }));
  }

  async function handleSave() {
    setError("");
    setIsBusy(true);
    const problem = await onImport(resolved) ?? (await history.addPayments(payments))?.message;
    setIsBusy(false);
    // Refaz a comparação na próxima leitura, para não repetir o que já foi salvo.
    setPlan(null);
    if (problem) {
      setError(`A importação parou no meio: ${problem} ${isBank ? "Busque" : "Escolha os arquivos"} de novo para continuar; o que já entrou não se repete.`);
      return;
    }
    if (isBank) localStorage.setItem(bankInvestmentsKey, "1");
    setMessage(`Pronto: ${[
      resolved.operations.length && plural(resolved.operations.length, "operação", "operações"),
      resolved.fixedIncome.length && plural(resolved.fixedIncome.length, "título de renda fixa", "títulos de renda fixa"),
      resolved.typeChanges.length && plural(resolved.typeChanges.length, "classe corrigida", "classes corrigidas"),
      payments.length && plural(payments.length, "provento", "proventos"),
    ].filter(Boolean).join(", ")}.`);
  }

  return (
    <section className="b3-import">
      <section className="panel">
        <div className="panel-title-row">
          <h2>{isBank ? "Trazer investimentos do banco" : "Importar da B3"}</h2>
          <button className="text-button" onClick={onClose} type="button">Voltar para investimentos</button>
        </div>
        {isBank ? (
          <>
            <p>Lê os investimentos das instituições ligadas no Meu Pluggy, como corretora e caixinhas. Você confere tudo antes de salvar.</p>
            <div className="form-actions">
              <button className="primary-button" disabled={isBusy || history.loading} onClick={handleFetchBank} type="button">
                {isBusy && !plan ? "Buscando, pode levar um minuto..." : "Buscar investimentos"}
              </button>
            </div>
          </>
        ) : (
          <>
            <ol>
              <li>Entre na <a href="https://www.investidor.b3.com.br" rel="noreferrer" target="_blank">Área do Investidor da B3</a>. Ela junta todas as suas corretoras.</li>
              <li>Em <strong>Extratos</strong>, baixe em Excel: <strong>Negociação</strong> (compras e vendas) e <strong>Movimentação</strong> (proventos). Escolha o maior período disponível.</li>
              <li>Baixe também a <strong>Posição</strong>, com o que você tem hoje, incluindo Tesouro e renda fixa.</li>
              <li>Escolha os arquivos aqui, todos de uma vez. Eles são lidos só no seu navegador.</li>
            </ol>
            <label className="form-field" htmlFor="b3-files">
              Arquivos da B3 (.xlsx)
              <input accept=".xlsx" disabled={isBusy || history.loading} id="b3-files" multiple onChange={handleFiles} type="file" />
            </label>
          </>
        )}
        {error && <p className="data-error" role="alert">{error}</p>}
        {message && <p className="sync-message" role="status">{message}</p>}
      </section>

      {plan && (
        <>
          <section className="panel">
            <h2>O que encontrei</h2>
            <ul className="import-notes">
              {isBank && <li>{plural(file.count, "investimento lido", "investimentos lidos")}, somando {formatMoney(file.total)} hoje.</li>}
              {file.unavailable > 0 && <li>{plural(file.unavailable, "conexão não respondeu", "conexões não responderam")} e pode faltar investimento. Busque de novo mais tarde.</li>}
              {file.failed?.length > 0 && <li>Não consegui ler o histórico de {file.failed.join(", ")}. Ficou de fora desta vez.</li>}
              {file.rights?.length > 0 && <li>Direitos de subscrição não entram, porque ainda não são cotas: {file.rights.join(", ")}.</li>}
              {file.unsupported?.length > 0 && <li>Ficou de fora, por ser derivativo, estar em outra moeda ou vir sem código: {file.unsupported.join(", ")}.</li>}
              {missing.length > 0 && <li>No Moneta, mas não veio do banco: {missing.join(", ")}. Se vendeu ou resgatou, registre a venda ou exclua.</li>}
              <li>{plan.operations.length > 0 ? `${plural(plan.operations.length, "compra ou venda nova", "compras e vendas novas")}, somadas por dia.` : "Nenhuma compra ou venda nova."}</li>
              <li>{plan.payments.length > 0 ? `${plural(plan.payments.length, "provento novo", "proventos novos")}${canSavePayments ? `, total de ${formatMoney(paymentsTotal)}` : ", mas o histórico de proventos não está disponível e eles não serão salvos"}.` : "Nenhum provento novo."}</li>
              {resolved.rewrites.map((item) => <li key={item.ticker}>{item.ticker}: {formatQuantity(item.quantity)} cotas estavam sem a data real. {plural(item.count, "operação do arquivo entra", "operações do arquivo entram")} no lugar{item.isEstimated ? ", com data aproximada" : ""}{item.remaining ? `, e ${formatQuantity(item.remaining.quantity)} continuam sem compra no arquivo` : ""}. A quantidade não muda.</li>)}
              {!isBank && file.summary.length > 0 && <li>{file.trades.length > 0 ? "O arquivo Resumo foi ignorado, porque a Negociação completa já traz tudo." : "Este é o Resumo da Negociação. Ele junta várias ordens em um período, então algumas datas são aproximadas."}</li>}
              {plan.leftOut.length > 0 && <li>Não estão no Moneta e ficaram de fora: {plan.leftOut.join(", ")}. Pode ser troca de código ou faltar um período nos arquivos.</li>}
              {plan.repeated > 0 && <li>{plural(plan.repeated, "operação já estava no Moneta e não entra", "operações já estavam no Moneta e não entram")} de novo.</li>}
              {!isBank && !file.kinds.has("positions") && !file.kinds.has("fixed") && <li>Sem o arquivo de Posição, não dá para conferir a quantidade atual nem trazer a renda fixa.</li>}
              {!isBank && !file.kinds.has("trades") && file.kinds.has("movements") && <li>Compras e vendas vêm do arquivo de Negociação, que não está entre os escolhidos.</li>}
              {file.skipped > 0 && <li>{plural(file.skipped, "linha ficou", "linhas ficaram")} de fora: opções, termo ou dados incompletos.</li>}
              {plan.surplus.map((item) => <li key={item.ticker}>{item.ticker}: o Moneta fica com {formatQuantity(item.current)} e {isBank ? "o banco" : "a B3"} mostra {formatQuantity(item.expected)}. Confira se falta uma venda.</li>)}
              {eventNames.length > 0 && <li>Estes eventos mudam a quantidade e precisam de conferência: {eventNames.slice(0, 8).join("; ")}{eventNames.length > 8 && ` e mais ${eventNames.length - 8}`}.</li>}
            </ul>
          </section>

          {plan.openings.length > 0 && (
            <section className="panel">
              <h2>Confira o preço médio</h2>
              <p>{isBank ? "O histórico do banco não mostra a compra destas cotas." : "Estas cotas não têm a compra nos arquivos."} Informe o preço médio da posição inteira, como aparece no app da corretora. O Moneta calcula o preço das cotas que faltam. Sem ele, essas cotas não entram e a quantidade no Moneta fica menor que a real.</p>
              <div className="import-scroll">
                <table className="import-table">
                  <thead><tr><th>Ativo</th><th>Quantidade sem compra</th><th>Preço médio da posição</th></tr></thead>
                  <tbody>
                    {resolved.openings.map((item) => (
                      <tr key={item.ticker}>
                        <td><strong>{item.ticker}</strong>{item.isRequired && <small>Tem venda sem compra: sem o preço, nada deste ativo entra.</small>}{item.hadEvent && <small>Teve evento, como desdobramento ou bonificação. Confira a quantidade antes.</small>}</td>
                        <td>{formatQuantity(item.quantity)}</td>
                        <td><input aria-label={`Preço médio de ${item.ticker}`} min="0" onChange={(event) => answer("prices", item.ticker, event.target.value)} placeholder="0,00" step="any" type="number" value={answers.prices[item.ticker] ?? item.averagePrice ?? ""} />{item.unitPrice > 0 && item.unitPrice !== item.average && <small>Cotas que faltam: {formatMoney(item.unitPrice)} cada</small>}{item.average > 0 && !(item.unitPrice > 0) && <small className="expense-text">Não fecha com as compras já registradas. Confira o valor.</small>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {assets.length > 0 && (
            <section className="panel">
              <h2>Classe dos ativos</h2>
              <p>Confira os ativos novos e os que parecem estar na classe errada.</p>
              <div className="import-scroll">
                <table className="import-table">
                  <thead><tr><th>Ativo</th><th>Classe</th></tr></thead>
                  <tbody>
                    {assets.map((item) => (
                      <tr key={item.ticker}>
                        <td><strong>{item.ticker}</strong>{item.name !== item.ticker && <small>{item.name}</small>}</td>
                        <td><select aria-label={`Classe de ${item.ticker}`} onChange={(event) => answer("types", item.ticker, event.target.value)} value={answers.types[item.ticker] ?? item.type}>{investmentTypes.map((type) => <option key={type}>{type}</option>)}</select></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {plan.fixedIncome.length > 0 && (
            <section className="panel">
              <h2>{isBank ? "Renda fixa, fundos e previdência" : "Tesouro e renda fixa"}</h2>
              <p>{isBank ? "O banco" : "A B3"} nem sempre informa quanto você aplicou e quando. Sem o valor aplicado, o título novo fica de fora.</p>
              <div className="import-scroll">
                <table className="import-table">
                  <thead><tr><th>Título</th><th>Valor hoje</th><th>Valor aplicado</th><th>Data da aplicação</th><th>No Moneta</th></tr></thead>
                  <tbody>
                    {plan.fixedIncome.map((item) => {
                      const target = answers.bonds[item.key]?.target ?? item.suggestedId ?? "new";
                      const isNew = !item.existingId && target === "new";
                      const change = (values) => answer("bonds", item.key, { ...answers.bonds[item.key], ...values });
                      return (
                        <tr key={item.key}>
                          <td><strong>{getBondName(item)}</strong><small>{item.issuer}{item.maturityDate && ` · vence ${formatDate(item.maturityDate)}`}</small></td>
                          <td>{formatMoney(item.currentAmount)}</td>
                          {!isNew ? <td colSpan="2">{target === "skip" ? "Não entra." : "Mantém o cadastro e atualiza o valor."}</td> : (
                            <>
                              <td><input aria-label={`Valor aplicado em ${item.name}`} min="0" onChange={(event) => change({ amountInvested: event.target.value })} placeholder="0,00" step="0.01" type="number" value={answers.bonds[item.key]?.amountInvested ?? item.amountInvested ?? ""} /></td>
                              <td><input aria-label={`Data da aplicação em ${item.name}`} max={item.maturityDate && item.maturityDate < today ? item.maturityDate : today} onChange={(event) => change({ purchaseDate: event.target.value })} type="date" value={answers.bonds[item.key]?.purchaseDate ?? item.purchaseDate} /></td>
                            </>
                          )}
                          <td>{item.existingId ? "Já cadastrado" : (
                            <select aria-label={`O que fazer com ${item.name}`} onChange={(event) => change({ target: event.target.value })} value={target}>
                              <option value="new">Criar novo</option>
                              {plan.missingBonds.filter((bond) => bond.id === target || !linkedIds.has(bond.id)).map((bond) => <option key={bond.id} value={bond.id}>É o mesmo que {getBondName(bond)}</option>)}
                              <option value="skip">Não trazer</option>
                            </select>
                          )}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="form-actions">
            {unpriced.length > 0 && <span className="form-submit-error">Fora por falta de valor aplicado: {unpriced.join(", ")}.</span>}
            {resolved.unpricedAssets.length > 0 && <span className="form-submit-error">Quantidade incompleta, falta o preço médio: {resolved.unpricedAssets.join(", ")}.</span>}
            {resolved.blocked.length > 0 && <span className="form-submit-error">Fora por falta de preço médio: {resolved.blocked.join(", ")}.</span>}
            <button className="secondary-button" disabled={isBusy} onClick={() => setPlan(null)} type="button">Cancelar</button>
            <button className="primary-button" disabled={isBusy || total === 0} onClick={handleSave} type="button">
              {isBusy ? "Importando..." : total === 0 ? "Nada novo para importar" : `Importar ${plural(total, "item", "itens")}`}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export default InvestmentImport;
