import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import BottomNav from "./components/BottomNav.jsx";
import PageTabs from "./components/PageTabs";
import Sidebar from "./components/Sidebar";
import Accounts from "./pages/Accounts";
import Alerts from "./pages/Alerts";
import Auth from "./pages/Auth";
import Budgets from "./pages/Budgets";
import Export from "./pages/Export";
import Goals from "./pages/Goals";
import Investments from "./pages/Investments";
import OpenFinance from "./pages/OpenFinance";
import Overview from "./pages/Overview";
import Recurring from "./pages/Recurring";
import Retirement from "./pages/Retirement";
import Today from "./pages/Today";
import Tools from "./pages/Tools";
import Transactions from "./pages/Transactions";
import { getMonthBudgets } from "./lib/budgets";
import { prepareTransactions, readSharing } from "./lib/ownership";
import { findMenuItem } from "./lib/menuItems";
import { buildPortfolio } from "./lib/investmentPortfolio";
import { planB3Import } from "./lib/b3Import";
import { readLocalGoals } from "./lib/portfolioGoals";
import { useProfileItem } from "./lib/useProfileItem";
import { usePriceTargets } from "./lib/usePriceTargets";
import { bankInvestmentsKey, readBankInvestments } from "./lib/bankInvestments";
import { getOpeningBalance, planBankImport, readBankFeed } from "./lib/bankImport";
import { CARD_TYPE, allCategories, baseCategories, getToday, merchantKey } from "./lib/finance";
import { supabase } from "./lib/supabase";
import { callMarketData, useMarketData } from "./lib/useMarketData";

const accountColumns = "id, name, type";
const transactionColumns = "id, account_id, description, category, value, type, date, note";
// Colunas criadas pela migração do Open Finance.
const bankAccountColumns = `${accountColumns}, opening_balance, bank_id, bank_info, bank_synced_at`;
const bankTransactionColumns = `${transactionColumns}, external_id, classification, ignored, method, counterpart`;
const investmentColumns = "id, name, ticker, type, current_price, price_updated_at";
const operationColumns = "id, investment_id, operation_type, quantity, unit_price, fees, operation_date, created_at";
const fixedIncomeColumns = "*"; // Inclui index_percent quando a atualização do banco já foi aplicada.
const pageSize = 1000;
const syncInterval = 6 * 60 * 60 * 1000;
// Quem abre direto na página Hoje quer ver os gastos de agora.
const todaySyncInterval = 60 * 60 * 1000;

function formatAccountFromDatabase(account) {
  return {
    ...account,
    openingBalance: Number(account.opening_balance ?? 0),
    bankId: account.bank_id ?? null,
    bankInfo: account.bank_info ?? null,
    bankSyncedAt: account.bank_synced_at ?? null,
  };
}

// O Supabase devolve no máximo mil linhas por consulta, então busca em páginas.
async function fetchAllRows(table, columns, dateColumn) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .order(dateColumn, { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);

    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < pageSize) return { data: rows, error: null };
  }
}

const fetchAllTransactions = (columns) => fetchAllRows("transactions", columns, "date");

// Sem a migração, o app continua funcionando com as colunas antigas.
async function fetchAccountsAndTransactions() {
  const [accountsResult, transactionsResult] = await Promise.all([
    supabase.from("accounts").select(bankAccountColumns).order("created_at", { ascending: false }),
    fetchAllTransactions(bankTransactionColumns),
  ]);
  const missingColumn = [accountsResult, transactionsResult].some(({ error }) => error?.code === "42703");
  if (!missingColumn) return { accountsResult, transactionsResult, bankReady: true };

  const [oldAccounts, oldTransactions] = await Promise.all([
    supabase.from("accounts").select(accountColumns).order("created_at", { ascending: false }),
    fetchAllTransactions(transactionColumns),
  ]);
  return { accountsResult: oldAccounts, transactionsResult: oldTransactions, bankReady: false };
}

function formatTransactionFromDatabase(transaction) {
  return {
    ...transaction,
    accountId: transaction.account_id,
    classification: transaction.classification ?? "ordinary",
    externalId: transaction.external_id ?? null,
    ignored: transaction.ignored ?? false,
    value: Number(transaction.value),
  };
}

function formatBudgetFromDatabase(budget) {
  return {
    ...budget,
    limitAmount: Number(budget.limit_amount),
  };
}

function formatGoalFromDatabase(goal) {
  return {
    ...goal,
    targetAmount: Number(goal.target_amount),
    savedAmount: Number(goal.saved_amount),
  };
}

function formatInvestmentFromDatabase(investment) {
  return {
    ...investment,
    currentPrice: investment.current_price === null
      ? null
      : Number(investment.current_price),
    priceUpdatedAt: investment.price_updated_at,
  };
}

function formatInvestmentOperationFromDatabase(operation) {
  return {
    ...operation,
    investmentId: operation.investment_id,
    createdAt: operation.created_at,
    operationDate: operation.operation_date,
    operationType: operation.operation_type,
    quantity: Number(operation.quantity),
    unitPrice: Number(operation.unit_price),
    // A carteira ignora taxas: o preço médio usa só quantidade e preço. O valor antigo segue no banco de dados.
    fees: 0,
  };
}

/** Regras antigas da tabela recusam cripto e percentual do CDI até a atualização ser aplicada. */
function getSaveError(error) {
  return error.code === "23514" || (["42703", "PGRST204"].includes(error.code) && error.message.includes("index_percent"))
    ? "Falta atualizar o banco de dados para este tipo de ativo. Execute o arquivo 20261223210000_allow_any_asset.sql no SQL Editor do Supabase."
    : error.message;
}

function formatFixedIncomeFromDatabase(investment) {
  return {
    ...investment,
    annualRate: Number(investment.annual_rate),
    amountInvested: Number(investment.amount_invested),
    currentAmount: investment.current_amount === null
      ? null
      : Number(investment.current_amount),
    indexPercent: Number(investment.index_percent ?? 100),
    maturityDate: investment.maturity_date,
    purchaseDate: investment.purchase_date,
  };
}

/** Título já cadastrado recebe o valor de hoje. O valor aplicado só muda se o banco informar. */
function getFixedIncomeUpdate(item) {
  return {
    current_amount: item.currentAmount,
    ...(item.isBank && item.amountInvested > 0 ? { amount_invested: item.amountInvested } : {}),
    ...(item.isLinked ? { name: item.name, issuer: item.issuer, maturity_date: item.maturityDate } : {}),
  };
}

async function getFunctionErrorMessage(error) {
  if (!error?.context) return error?.message ?? "Não foi possível consultar os dados.";

  try {
    const response = await error.context.json();
    return response.error ?? error.message;
  } catch {
    return error.message;
  }
}

/** O toque em um aviso abre o app com a página no endereço. */
function readStartPage() {
  const page = new URLSearchParams(window.location.search).get("pagina");
  return findMenuItem(page) ? page : "Visão Geral";
}

function App() {
  // O App guarda os dados que precisam ser usados em mais de uma página.
  const [activePage, setActivePage] = useState(readStartPage);
  const [accounts, setAccounts] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [goals, setGoals] = useState([]);
  const [investments, setInvestments] = useState([]);
  const [investmentOperations, setInvestmentOperations] = useState([]);
  const [investmentQuotes, setInvestmentQuotes] = useState({});
  const [fixedIncomeInvestments, setFixedIncomeInvestments] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [session, setSession] = useState(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [bankReady, setBankReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState({ isSyncing: false, error: "", message: "" });
  const [transactionFilters, setTransactionFilters] = useState({});
  const isSyncingRef = useRef(false);
  const autoSyncUserRef = useRef(null);
  const userId = session?.user.id;
  const priceTargets = usePriceTargets(session?.user);
  const portfolioGoals = useProfileItem(session?.user, "portfolio_goals", readLocalGoals);
  const alertSettings = useProfileItem(session?.user, "notifications");
  const budgetMonth = useProfileItem(session?.user, "budget_month");
  const goalPlans = useProfileItem(session?.user, "goal_plans");
  const investingPlan = useProfileItem(session?.user, "investing_plan");
  const retirementPlan = useProfileItem(session?.user, "retirement_plan");
  const sharing = useProfileItem(session?.user, "sharing");
  // As pendentes entram nas telas e nas somas, mas não podem ser editadas nem gravadas.
  const allTransactions = useMemo(
    () => prepareTransactions(accounts, transactions, sharing.value), [accounts, sharing.value, transactions],
  );
  const saveSharing = (changes) => sharing.save({ ...readSharing(sharing.value), ...changes });
  const copiedBudgetsRef = useRef(null);
  const [dataError, setDataError] = useState("");
  const [theme, setTheme] = useState(() => {
    const savedTheme = localStorage.getItem("moneta-theme");

    if (savedTheme) return savedTheme;

    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  });
  const [sidebarSize, setSidebarSize] = useState(
    () => localStorage.getItem("moneta-sidebar-size") ?? "expanded",
  );
  const [isCompactScreen, setIsCompactScreen] = useState(
    () => window.matchMedia("(max-width: 760px)").matches,
  );
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const isSidebarHidden = isCompactScreen && !isMobileMenuOpen;

  useEffect(() => {
    if (window.location.search.includes("pagina=")) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#070709" : "#f5eedf");
    localStorage.setItem("moneta-theme", theme);
  }, [theme]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 760px)");

    function updateScreenSize(event) {
      setIsCompactScreen(event.matches);
      setIsMobileMenuOpen(false);
    }

    mediaQuery.addEventListener("change", updateScreenSize);

    return () => mediaQuery.removeEventListener("change", updateScreenSize);
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadSession() {
      const {
        data: { session: currentSession },
      } = await supabase.auth.getSession();

      if (isMounted) {
        setSession(currentSession);
        setIsLoadingSession(false);
      }
    }

    loadSession();

    // Atualiza a interface quando o usuário entra, sai ou confirma o e-mail.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setSession(currentSession);
      setIsLoadingSession(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId) return undefined;

    let isMounted = true;

    async function loadFinancialData() {
      setIsLoadingData(true);
      setDataError("");

      const [
        { accountsResult, transactionsResult, bankReady: hasBankColumns },
        budgetsResult,
        goalsResult,
        investmentsResult,
        investmentOperationsResult,
        fixedIncomeResult,
      ] = await Promise.all([
        fetchAccountsAndTransactions(),
        supabase
          .from("budgets")
          .select("id, category, month, limit_amount")
          .order("month", { ascending: false }),
        supabase
          .from("goals")
          .select("id, name, target_amount, saved_amount, deadline")
          .order("created_at", { ascending: false }),
        supabase
          .from("investments")
          .select("id, name, ticker, type, current_price, price_updated_at")
          .order("created_at", { ascending: false }),
        fetchAllRows("investment_operations", operationColumns, "operation_date"),
        supabase
          .from("fixed_income_investments")
          .select(fixedIncomeColumns)
          .order("purchase_date", { ascending: false }),
      ]);

      if (!isMounted) return;

      if (
        accountsResult.error ||
        transactionsResult.error ||
        budgetsResult.error ||
        goalsResult.error ||
        investmentsResult.error ||
        investmentOperationsResult.error ||
        fixedIncomeResult.error
      ) {
        setDataError("Não foi possível carregar seus dados. Tente atualizar a página.");
      } else {
        setBankReady(hasBankColumns);
        setAccounts(accountsResult.data.map(formatAccountFromDatabase));
        setTransactions(transactionsResult.data.map(formatTransactionFromDatabase));
        setBudgets(budgetsResult.data.map(formatBudgetFromDatabase));
        setGoals(goalsResult.data.map(formatGoalFromDatabase));
        const formattedInvestments = investmentsResult.data.map(
          formatInvestmentFromDatabase,
        );
        setInvestments(formattedInvestments);
        setInvestmentQuotes(Object.fromEntries(
          formattedInvestments
            .filter((investment) => investment.currentPrice !== null)
            .map((investment) => [investment.ticker, {
              ticker: investment.ticker,
              name: investment.name,
              price: investment.currentPrice,
              updatedAt: investment.priceUpdatedAt,
            }]),
        ));
        setInvestmentOperations(
          investmentOperationsResult.data.map(formatInvestmentOperationFromDatabase),
        );
        setFixedIncomeInvestments(
          fixedIncomeResult.data.map(formatFixedIncomeFromDatabase),
        );
      }

      setIsLoadingData(false);
    }

    loadFinancialData();

    return () => {
      isMounted = false;
    };
    // Depende só do usuário: a renovação automática da sessão não recarrega a tela.
  }, [userId]);

  const fetchBankSources = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke("bank-feed", { body: {} });
    if (error) {
      throw new Error(error.context?.status === 404
        ? "A função bank-feed ainda não foi publicada no Supabase."
        : await getFunctionErrorMessage(error));
    }
    return readBankFeed(data);
  }, []);

  /** Aplica os vínculos escolhidos, grava o que for novo e acerta os saldos com o banco. */
  const importBankSources = useCallback(async (sources, choices) => {
    const check = ({ data, error }) => {
      if (error) throw new Error(error.message);
      return data;
    };
    const load = async () => {
      const result = await fetchAccountsAndTransactions();
      return {
        accounts: check(result.accountsResult).map(formatAccountFromDatabase),
        transactions: check(result.transactionsResult).map(formatTransactionFromDatabase),
      };
    };
    const updateAccount = async (id, values) => check(
      await supabase.from("accounts").update(values).eq("id", id).select("id").single(),
    );

    try {
      let current = await load();
      if (choices) {
        const linkedTo = (bankId) => current.accounts.find((account) => account.bankId === bankId);
        // Solta os vínculos trocados antes de criar os novos, porque cada um é único.
        for (const source of sources) {
          const linked = linkedTo(source.id);
          if (linked && choices[source.id] !== linked.id) {
            await updateAccount(linked.id, { bank_id: null, bank_info: null, bank_synced_at: null });
          }
        }
        for (const source of sources) {
          const choice = choices[source.id];
          if (choice === "new") {
            check(await supabase.from("accounts").insert({
              user_id: userId, name: source.name, bank_id: source.id,
              type: source.kind === "card" ? CARD_TYPE : "Conta corrente",
            }).select("id").single());
          } else if (choice && choice !== "skip" && linkedTo(source.id)?.id !== choice) {
            await updateAccount(choice, { bank_id: source.id });
          }
        }
        current = await load();
      }

      const { inserts, matches } = planBankImport(sources, current.accounts, current.transactions);
      let imported = 0;
      for (let index = 0; index < inserts.length; index += 500) {
        const rows = inserts.slice(index, index + 500).map((row) => ({ ...row, user_id: userId }));
        imported += check(await supabase
          .from("transactions")
          .upsert(rows, { onConflict: "user_id,external_id", ignoreDuplicates: true })
          .select("id")).length;
      }
      for (const match of matches) {
        check(await supabase.from("transactions").update(match.values).eq("id", match.id).select("id").single());
      }

      current = await load();
      const syncedAt = new Date().toISOString();
      for (const source of sources) {
        const account = current.accounts.find((item) => item.bankId === source.id);
        if (!account) continue;
        await updateAccount(account.id, {
          bank_info: source.info,
          bank_synced_at: syncedAt,
          ...(source.balance === null ? {} : {
            opening_balance: getOpeningBalance(account, source.balance, current.transactions, getToday()),
          }),
        });
      }
      return { imported, matched: matches.length };
    } finally {
      // Mostra o que ficou gravado mesmo se a importação parar no meio.
      const result = await fetchAccountsAndTransactions();
      if (!result.accountsResult.error && !result.transactionsResult.error) {
        setAccounts(result.accountsResult.data.map(formatAccountFromDatabase));
        setTransactions(result.transactionsResult.data.map(formatTransactionFromDatabase));
      }
    }
  }, [userId]);

  const fetchBankInvestments = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke("bank-feed", { body: { resource: "investments" } });
    if (error) {
      throw new Error(error.context?.status === 404
        ? "A função bank-feed ainda não foi publicada no Supabase."
        : await getFunctionErrorMessage(error));
    }
    return readBankInvestments(data, getToday());
  }, []);

  /** Atualiza sozinho o valor dos títulos já importados. O que é novo espera a conferência na tela. */
  const refreshBankInvestments = useCallback(async () => {
    const content = await fetchBankInvestments();
    const { data, error } = await supabase.from("fixed_income_investments").select(fixedIncomeColumns);
    if (error) throw new Error(error.message);
    const plan = planB3Import({ ...content, trades: [], positions: [], payments: [] }, {
      investments: [], investmentOperations: [], payments: [],
      fixedIncomeInvestments: data.map(formatFixedIncomeFromDatabase),
    }, getToday());
    for (const item of plan.fixedIncome.filter((bond) => bond.existingId)) {
      const result = await supabase.from("fixed_income_investments")
        .update(getFixedIncomeUpdate(item)).eq("id", item.existingId).select(fixedIncomeColumns).single();
      if (result.error) throw new Error(result.error.message);
      const saved = formatFixedIncomeFromDatabase(result.data);
      setFixedIncomeInvestments((current) => current.map((investment) => (investment.id === saved.id ? saved : investment)));
    }
  }, [fetchBankInvestments]);

  const syncBank = useCallback(async (sources, choices) => {
    if (isSyncingRef.current) return false;
    isSyncingRef.current = true;
    setSyncStatus({ isSyncing: true, error: "", message: "" });
    try {
      const { imported, matched } = await importBankSources(sources ?? await fetchBankSources(), choices);
      let investmentsNote = "";
      if (localStorage.getItem(bankInvestmentsKey)) {
        investmentsNote = await refreshBankInvestments().then(
          () => " Valores da renda fixa atualizados.",
          (error) => ` Os investimentos não foram atualizados: ${error.message}`,
        );
      }
      setSyncStatus({
        isSyncing: false,
        error: "",
        message: (imported + matched === 0
          ? "Tudo em dia. Nenhum lançamento novo."
          : `${imported} ${imported === 1 ? "lançamento importado" : "lançamentos importados"}${matched ? ` e ${matched} ${matched === 1 ? "reconhecido" : "reconhecidos"} entre os que você já tinha digitado` : ""}.`) + investmentsNote,
      });
      return true;
    } catch (error) {
      setSyncStatus({ isSyncing: false, error: error.message, message: "" });
      return false;
    } finally {
      isSyncingRef.current = false;
    }
  }, [fetchBankSources, importBankSources, refreshBankInvestments]);

  // Ao abrir o app, atualiza sozinho se a última consulta ao banco já tem algumas horas.
  useEffect(() => {
    if (!userId || isLoadingData || !bankReady || autoSyncUserRef.current === userId) return;
    const linked = accounts.filter((account) => account.bankId);
    if (linked.length === 0) return;
    autoSyncUserRef.current = userId;
    const oldest = Math.min(...linked.map((account) => Date.parse(account.bankSyncedAt ?? 0) || 0));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- inicia uma consulta externa
    if (Date.now() - oldest > (activePage === "Hoje" ? todaySyncInterval : syncInterval)) syncBank();
  }, [accounts, activePage, bankReady, isLoadingData, syncBank, userId]);

  /** Grava as categorias escolhidas em grupo. "Resgate" vira transferência, que não conta como receita. */
  async function handleCategorize(changes) {
    for (const { category, direction, ids } of changes) {
      const values = category === "Resgate"
        ? { category: "Transferência", classification: "transfer" }
        : {
          category,
          ...(direction === "purchase" ? { type: category === "Investimentos" ? "investment" : "expense" } : {}),
        };

      for (let index = 0; index < ids.length; index += 100) {
        const block = ids.slice(index, index + 100);
        const { error } = await supabase.from("transactions").update(values).in("id", block);

        if (error) return error.message;

        setTransactions((currentTransactions) => currentTransactions.map((item) => (
          block.includes(item.id) ? { ...item, ...values } : item
        )));
      }
    }

    return null;
  }

  async function handleToggleIgnored(transaction) {
    const { error } = await supabase
      .from("transactions")
      .update({ ignored: !transaction.ignored })
      .eq("id", transaction.id)
      .select("id")
      .single();

    if (error) return error.message;

    setTransactions((currentTransactions) => currentTransactions.map((item) => (
      item.id === transaction.id ? { ...item, ignored: !transaction.ignored } : item
    )));

    return null;
  }

  async function handleAddTransaction(newTransaction) {
    const { data, error } = await supabase
      .from("transactions")
      .insert({
        user_id: session.user.id,
        account_id: newTransaction.accountId,
        description: newTransaction.description,
        category: newTransaction.category,
        value: newTransaction.value,
        type: newTransaction.type,
        date: newTransaction.date,
        note: newTransaction.note || null,
      })
      .select(bankReady ? bankTransactionColumns : transactionColumns)
      .single();

    if (error) return error.message;

    setTransactions((currentTransactions) => [
      formatTransactionFromDatabase(data),
      ...currentTransactions,
    ]);

    return null;
  }

  async function handleDeleteTransaction(transactionId) {
    const { error } = await supabase
      .from("transactions")
      .delete()
      .eq("id", transactionId);

    if (error) return error.message;

    setTransactions((currentTransactions) =>
      currentTransactions.filter((transaction) => transaction.id !== transactionId),
    );

    return null;
  }

  async function handleUpdateTransaction(updatedTransaction, applyToMerchant = false) {
    const { data, error } = await supabase
      .from("transactions")
      .update({
        account_id: updatedTransaction.accountId,
        description: updatedTransaction.description,
        category: updatedTransaction.category,
        value: updatedTransaction.value,
        type: updatedTransaction.type,
        date: updatedTransaction.date,
        note: updatedTransaction.note || null,
      })
      .eq("id", updatedTransaction.id)
      .select(bankReady ? bankTransactionColumns : transactionColumns)
      .single();

    if (error) return error.message;

    setTransactions((currentTransactions) =>
      currentTransactions.map((transaction) =>
        transaction.id === data.id
          ? formatTransactionFromDatabase(data)
          : transaction,
      ),
    );

    if (applyToMerchant) {
      const key = merchantKey(data);
      const similarIds = transactions
        .filter((item) => (
          item.id !== data.id && item.type === data.type && item.classification === "ordinary" &&
          item.category !== data.category && merchantKey(item) === key
        ))
        .map((item) => item.id);

      // Em blocos, para o endereço da consulta não passar do tamanho aceito.
      for (let index = 0; index < similarIds.length; index += 100) {
        const ids = similarIds.slice(index, index + 100);
        const { error: similarError } = await supabase
          .from("transactions")
          .update({ category: data.category })
          .in("id", ids);

        if (similarError) return similarError.message;

        setTransactions((currentTransactions) => currentTransactions.map((item) => (
          ids.includes(item.id) ? { ...item, category: data.category } : item
        )));
      }
    }

    return null;
  }

  async function handleAddAccount(newAccount) {
    const { data, error } = await supabase
      .from("accounts")
      .insert({
        user_id: session.user.id,
        name: newAccount.name,
        type: newAccount.type,
        ...(bankReady ? { opening_balance: newAccount.openingBalance } : {}),
      })
      .select(bankReady ? bankAccountColumns : accountColumns)
      .single();

    if (error) return error.message;

    setAccounts((currentAccounts) => [formatAccountFromDatabase(data), ...currentAccounts]);

    return null;
  }

  async function handleUpdateAccount(account) {
    const { data, error } = await supabase
      .from("accounts")
      .update({
        name: account.name,
        type: account.type,
        ...(bankReady ? { opening_balance: account.openingBalance } : {}),
      })
      .eq("id", account.id)
      .select(bankReady ? bankAccountColumns : accountColumns)
      .single();

    if (error) return error.message;

    setAccounts((currentAccounts) => currentAccounts.map((item) => (
      item.id === data.id ? formatAccountFromDatabase(data) : item
    )));

    return null;
  }

  async function handleDeleteAccount(accountId) {
    const accountHasTransactions = transactions.some(
      (transaction) => transaction.accountId === accountId,
    );

    if (accountHasTransactions) {
      return "Não é possível excluir uma conta que possui lançamentos.";
    }

    const { error } = await supabase.from("accounts").delete().eq("id", accountId);

    if (error) return error.message;

    setAccounts((currentAccounts) =>
      currentAccounts.filter((account) => account.id !== accountId),
    );

    return null;
  }

  /** Linhas da categoria deste mês em diante. O orçamento é geral, então mudam todas juntas. */
  const findBudgetIds = (category) => budgets
    .filter((item) => item.category === category && item.month.slice(0, 7) >= getToday().slice(0, 7)).map((item) => item.id);

  async function changeBudgets(ids, values) {
    const { data, error } = await supabase.from("budgets").update(values).in("id", ids).select("id, category, month, limit_amount");
    if (error) return error.message;
    const changed = new Map(data.map((item) => [item.id, formatBudgetFromDatabase(item)]));
    setBudgets((current) => current.map((item) => changed.get(item.id) ?? item));
    return null;
  }

  async function handleAddBudgets(newBudgets) {
    const { data, error } = await supabase
      .from("budgets")
      .insert(newBudgets.map((budget) => ({
        user_id: session.user.id,
        category: budget.category,
        month: `${getToday().slice(0, 7)}-01`,
        limit_amount: budget.limitAmount,
      })))
      .select("id, category, month, limit_amount");
    if (error) return error.message;
    setBudgets((current) => [...data.map(formatBudgetFromDatabase), ...current]);

    // Meses futuros que já tinham um limite próprio passam a seguir o novo.
    for (const { category, limitAmount } of newBudgets) {
      const later = findBudgetIds(category);
      const laterError = later.length > 0 ? await changeBudgets(later, { limit_amount: limitAmount }) : null;
      if (laterError) return laterError;
    }
    return null;
  }

  async function handleUpdateBudget(budget, { category, limitAmount }) {
    const ids = findBudgetIds(budget.category);
    // Sem linha deste mês em diante, o limite ainda é o repetido de um mês anterior.
    return ids.length > 0 ? changeBudgets(ids, { category, limit_amount: limitAmount }) : handleAddBudgets([{ category, limitAmount }]);
  }

  async function handleDeleteBudget({ category }) {
    const ids = findBudgetIds(category);
    if (ids.length === 0) return "Os limites deste mês ainda estão sendo preparados. Recarregue a página e tente de novo.";
    const { error } = await supabase.from("budgets").delete().in("id", ids);
    if (error) return error.message;
    setBudgets((current) => current.filter((item) => !ids.includes(item.id)));
    return null;
  }

  /** De onde vem o dinheiro da meta e quanto a pessoa guarda por mês. */
  function handleSaveGoalPlan(goalId, plan) {
    const ids = new Set([...goals.map((goal) => goal.id), goalId]);
    const kept = Object.entries(goalPlans.value ?? {}).filter(([id]) => id !== goalId && ids.has(id));
    return goalPlans.save(Object.fromEntries(plan ? [...kept, [goalId, plan]] : kept));
  }

  async function handleAddGoal(newGoal) {
    const { data, error } = await supabase
      .from("goals")
      .insert({
        user_id: session.user.id,
        name: newGoal.name,
        target_amount: newGoal.targetAmount,
        saved_amount: newGoal.savedAmount,
        deadline: newGoal.deadline,
      })
      .select("id, name, target_amount, saved_amount, deadline")
      .single();

    if (error) return error.message;

    setGoals((currentGoals) => [formatGoalFromDatabase(data), ...currentGoals]);
    // A meta já existe: devolver erro aqui faria a pessoa criar outra igual.
    setDataError(await handleSaveGoalPlan(data.id, newGoal.plan)
      ? "A meta foi salva, mas o plano dela não. Abra a meta em Editar e salve de novo." : "");

    return null;
  }

  async function handleUpdateGoal(updatedGoal) {
    const { data, error } = await supabase
      .from("goals")
      .update({
        name: updatedGoal.name,
        target_amount: updatedGoal.targetAmount,
        saved_amount: updatedGoal.savedAmount,
        deadline: updatedGoal.deadline,
      })
      .eq("id", updatedGoal.id)
      .select("id, name, target_amount, saved_amount, deadline")
      .single();

    if (error) return error.message;

    setGoals((currentGoals) =>
      currentGoals.map((goal) =>
        goal.id === data.id ? formatGoalFromDatabase(data) : goal,
      ),
    );

    return handleSaveGoalPlan(data.id, updatedGoal.plan);
  }

  async function handleDeleteGoal(goalId) {
    const { error } = await supabase.from("goals").delete().eq("id", goalId);

    if (error) return error.message;

    setGoals((currentGoals) => currentGoals.filter((goal) => goal.id !== goalId));
    // Um plano que sobrar não aparece em lugar nenhum, então não vale mostrar erro.
    if (goalPlans.value?.[goalId]) await handleSaveGoalPlan(goalId, null);

    return null;
  }

  async function handleAddInvestmentOperation(newOperation) {
    let investment = investments.find(
      (item) => item.ticker === newOperation.ticker,
    );
    let createdInvestment = null;

    if (!investment && newOperation.operationType === "sell") {
      return "Cadastre uma compra antes de registrar uma venda.";
    }

    if (!investment) {
      const cachedQuote = investmentQuotes[newOperation.ticker];
      const { data, error } = await supabase
        .from("investments")
        .insert({
          current_price: cachedQuote?.price ?? null,
          user_id: session.user.id,
          name: newOperation.name,
          price_updated_at: cachedQuote ? new Date().toISOString() : null,
          ticker: newOperation.ticker,
          type: newOperation.type,
        })
        .select("id, name, ticker, type, current_price, price_updated_at")
        .single();

      if (error) return getSaveError(error);

      investment = formatInvestmentFromDatabase(data);
      createdInvestment = investment;
    }

    const { data, error } = await supabase
      .from("investment_operations")
      .insert({
        user_id: session.user.id,
        investment_id: investment.id,
        operation_type: newOperation.operationType,
        quantity: newOperation.quantity,
        unit_price: newOperation.unitPrice,
        fees: 0,
        operation_date: newOperation.operationDate,
      })
      .select("id, investment_id, operation_type, quantity, unit_price, fees, operation_date, created_at")
      .single();

    if (error) {
      if (createdInvestment) {
        await supabase.from("investments").delete().eq("id", createdInvestment.id);
      }

      return error.message;
    }

    if (createdInvestment) {
      setInvestments((currentInvestments) => [
        createdInvestment,
        ...currentInvestments,
      ]);
    }

    setInvestmentOperations((currentOperations) => [
      formatInvestmentOperationFromDatabase(data),
      ...currentOperations,
    ]);

    return null;
  }

  /** Consulta a brapi em partes, porque ela aceita até 20 códigos por vez. */
  async function fetchStockQuotes(tickers) {
    const quotes = [];
    for (let index = 0; index < tickers.length; index += 20) {
      const { data, error } = await supabase.functions.invoke("brapi-quotes", {
        body: { tickers: tickers.slice(index, index + 20) },
      });
      if (error) return { error: await getFunctionErrorMessage(error), quotes };
      if (data.error) return { error: data.error, quotes };
      quotes.push(...data.quotes ?? []);
    }
    return { error: null, quotes };
  }

  async function saveQuotes(quotes) {
    const priceUpdatedAt = new Date().toISOString();
    const priceUpdates = await Promise.all(quotes.map((quote) => supabase
      .from("investments")
      .update({ current_price: quote.price, price_updated_at: priceUpdatedAt })
      .eq("ticker", quote.ticker)));

    setInvestmentQuotes((currentQuotes) => ({
      ...currentQuotes,
      ...Object.fromEntries(quotes.map((quote) => [quote.ticker, { ...quote, updatedAt: priceUpdatedAt }])),
    }));
    return priceUpdates.some((result) => result.error) ? "Os preços foram consultados, mas não puderam ser salvos." : null;
  }

  /** Salva os preços do mercado e procura na brapi os que a fonte principal não trouxe. */
  async function handleMarketPrices(prices, tickers) {
    const found = new Set(prices.map((item) => item.ticker));
    const missing = tickers.filter((ticker) => !found.has(ticker) && investments.some((item) => (
      item.ticker === ticker && item.type !== "Criptomoedas"
    )));
    const { quotes } = missing.length > 0 ? await fetchStockQuotes(missing) : { quotes: [] };
    return saveQuotes([...prices, ...quotes.filter((quote) => quote.price > 0)]);
  }

  /** Confirma o ativo antes do cadastro, com o nome e o preço de agora. */
  async function handleFindAsset(ticker, type) {
    let quote = null;
    let failure = null;
    try {
      const data = await callMarketData({ action: "assets", assets: [{ ticker, type }], startDate: getToday() });
      const asset = data.assets.find((item) => item.price > 0);
      if (asset) quote = { ticker, name: asset.name ?? ticker, price: asset.price };
    } catch (error) {
      failure = error.message;
    }
    // A brapi tem cota mensal, por isso só entra quando a fonte principal não conhece o código.
    if (!quote && type !== "Criptomoedas") {
      const result = await fetchStockQuotes([ticker]);
      failure ??= result.error;
      quote = result.quotes[0] ?? null;
    }
    if (!quote) return { error: failure ?? "Não encontrei esse código. Confira se ele e o tipo estão certos.", quote: null };
    setInvestmentQuotes((current) => ({ ...current, [quote.ticker]: { ...quote, updatedAt: new Date().toISOString() } }));
    return { error: null, quote };
  }

  async function handleGetMarketIndicators() {
    const { data, error } = await supabase.functions.invoke("market-data", {
      body: { action: "macro" },
    });

    if (error) {
      return { error: await getFunctionErrorMessage(error), indicators: [] };
    }
    if (data.error) return { error: data.error, indicators: [] };

    return { error: null, indicators: data.indicators ?? [] };
  }

  /**
   * Grava o que foi conferido na importação da B3. Cada parte aparece na tela assim que é salva;
   * se algo falhar no meio, importar de novo continua de onde parou, sem duplicar.
   */
  async function handleImportInvestments({ operations, fixedIncome, typeChanges = [], rewrites = [] }) {
    // Sai primeiro o que será trocado: se a gravação parar aqui, importar de novo completa as compras.
    for (const { id, remaining } of rewrites) {
      const table = supabase.from("investment_operations");
      const { data, error } = await (remaining
        ? table.update({ quantity: remaining.quantity, unit_price: remaining.unitPrice, operation_date: remaining.date }).eq("id", id)
        : table.delete().eq("id", id)).select(operationColumns).single();

      if (error) return error.message;

      setInvestmentOperations((current) => current.flatMap((operation) => (
        operation.id !== id ? [operation] : remaining ? [formatInvestmentOperationFromDatabase(data)] : []
      )));
    }

    for (const item of typeChanges) {
      const { error } = await supabase.from("investments").update({ type: item.type }).eq("id", item.id).select("id").single();

      if (error) return error.message;

      setInvestments((current) => current.map((investment) => (
        investment.id === item.id ? { ...investment, type: item.type } : investment
      )));
    }

    const known = new Map(investments.map((item) => [item.ticker, item]));
    const missing = [...new Map(operations
      .filter((item) => !known.has(item.ticker))
      .map((item) => [item.ticker, item])).values()];

    if (missing.length > 0) {
      const { data, error } = await supabase
        .from("investments")
        .insert(missing.map((item) => ({
          user_id: session.user.id,
          name: item.name,
          ticker: item.ticker,
          type: item.type,
          current_price: item.currentPrice ?? null,
          price_updated_at: item.currentPrice ? new Date().toISOString() : null,
        })))
        .select(investmentColumns);

      if (error) return error.message;

      const created = data.map(formatInvestmentFromDatabase);
      for (const item of created) known.set(item.ticker, item);
      setInvestments((current) => [...created, ...current]);
      setInvestmentQuotes((current) => ({
        ...current,
        ...Object.fromEntries(created.filter((item) => item.currentPrice !== null).map((item) => [
          item.ticker,
          { ticker: item.ticker, name: item.name, price: item.currentPrice, updatedAt: item.priceUpdatedAt },
        ])),
      }));
    }

    // O horário crescente mantém a ordem dos negócios do mesmo dia (compra antes de venda).
    const start = Date.now();
    const rows = operations.map((item, index) => ({
      user_id: session.user.id,
      investment_id: known.get(item.ticker).id,
      operation_type: item.operationType,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      fees: 0,
      operation_date: item.date,
      created_at: new Date(start + index).toISOString(),
    }));
    for (let index = 0; index < rows.length; index += 500) {
      const { data, error } = await supabase
        .from("investment_operations")
        .insert(rows.slice(index, index + 500))
        .select(operationColumns);

      if (error) return error.message;

      setInvestmentOperations((current) => [...data.map(formatInvestmentOperationFromDatabase), ...current]
        .sort((first, second) => second.operationDate.localeCompare(first.operationDate)));
    }

    for (const item of fixedIncome) {
      const query = item.existingId
        ? supabase.from("fixed_income_investments").update(getFixedIncomeUpdate(item)).eq("id", item.existingId)
        : supabase.from("fixed_income_investments").insert({
          user_id: session.user.id,
          name: item.name,
          category: item.category,
          issuer: item.issuer,
          indexer: item.indexer,
          annual_rate: item.annualRate ?? 0,
          amount_invested: item.amountInvested,
          current_amount: item.currentAmount,
          purchase_date: item.purchaseDate,
          maturity_date: item.maturityDate,
        });
      const { data, error } = await query.select(fixedIncomeColumns).single();

      if (error) return error.message;

      const saved = formatFixedIncomeFromDatabase(data);
      setFixedIncomeInvestments((current) => [saved, ...current.filter((investment) => investment.id !== saved.id)]);
    }

    return null;
  }

  async function handleDeleteInvestmentOperation(operationId) {
    const { error } = await supabase
      .from("investment_operations")
      .delete()
      .eq("id", operationId);

    if (error) return error.message;

    setInvestmentOperations((currentOperations) =>
      currentOperations.filter((operation) => operation.id !== operationId),
    );

    return null;
  }

  async function handleUpdateInvestmentOperation(operationId, updatedOperation) {
    const { data, error } = await supabase
      .from("investment_operations")
      .update({
        operation_date: updatedOperation.operationDate,
        quantity: updatedOperation.quantity,
        unit_price: updatedOperation.unitPrice,
      })
      .eq("id", operationId)
      .select("id, investment_id, operation_type, quantity, unit_price, fees, operation_date, created_at")
      .single();

    if (error) return error.message;

    setInvestmentOperations((currentOperations) => currentOperations.map(
      (operation) => operation.id === operationId
        ? formatInvestmentOperationFromDatabase(data)
        : operation,
    ));

    return null;
  }

  async function handleDeleteInvestment(investmentId) {
    const { error } = await supabase
      .from("investments")
      .delete()
      .eq("id", investmentId);

    if (error) return error.message;

    setInvestments((currentInvestments) =>
      currentInvestments.filter((investment) => investment.id !== investmentId),
    );
    setInvestmentOperations((currentOperations) =>
      currentOperations.filter(
        (operation) => operation.investmentId !== investmentId,
      ),
    );
    return null;
  }

  async function handleSaveFixedIncome(investment, editingId) {
    const values = {
      amount_invested: investment.amountInvested,
      annual_rate: investment.annualRate,
      category: investment.category,
      current_amount: investment.currentAmount ?? null,
      issuer: investment.issuer,
      indexer: investment.indexer,
      liquidity: investment.liquidity || null,
      maturity_date: investment.maturityDate || null,
      name: investment.name,
      purchase_date: investment.purchaseDate,
      user_id: session.user.id,
      // Só envia quando muda algo, para funcionar também antes da atualização do banco.
      ...((investment.indexPercent ?? 100) !== 100 || fixedIncomeInvestments.some((item) => item.id === editingId && item.indexPercent !== 100)
        ? { index_percent: investment.indexPercent ?? 100 } : {}),
    };

    const query = editingId
      ? supabase.from("fixed_income_investments").update(values).eq("id", editingId)
      : supabase.from("fixed_income_investments").insert(values);
    const { data, error } = await query
      .select(fixedIncomeColumns)
      .single();

    if (error) return getSaveError(error);

    const formattedInvestment = formatFixedIncomeFromDatabase(data);
    setFixedIncomeInvestments((currentInvestments) => editingId
      ? currentInvestments.map((item) => (
        item.id === editingId ? formattedInvestment : item
      ))
      : [formattedInvestment, ...currentInvestments]);

    return null;
  }

  async function handleDeleteFixedIncome(investmentId) {
    const { error } = await supabase
      .from("fixed_income_investments")
      .delete()
      .eq("id", investmentId);

    if (error) return error.message;

    setFixedIncomeInvestments((currentInvestments) => (
      currentInvestments.filter((investment) => investment.id !== investmentId)
    ));

    return null;
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
  }

  function handleToggleSidebarSize() {
    setSidebarSize((currentSize) => {
      const nextSize = currentSize === "expanded" ? "compact" : "expanded";
      localStorage.setItem("moneta-sidebar-size", nextSize);

      return nextSize;
    });
  }

  const market = useMarketData({
    userId, isReady: !isLoadingData, investments, operations: investmentOperations,
    fixedIncome: fixedIncomeInvestments, today: getToday(), onPrices: handleMarketPrices,
  });

  // Os limites se repetem: na primeira abertura do mês, copia os do último mês que tinha.
  const hasBudgetMonth = budgetMonth.version > 0;
  useEffect(() => {
    const month = getToday().slice(0, 7);
    if (!userId || isLoadingData || !hasBudgetMonth || budgets.length === 0 || budgetMonth.value === month) return;
    if (copiedBudgetsRef.current === `${userId}:${month}`) return;
    copiedBudgetsRef.current = `${userId}:${month}`;
    const repeated = getMonthBudgets(budgets, month, budgetMonth.value ?? null).filter((item) => !item.month.startsWith(month));
    async function repeat() {
      if (repeated.length > 0 && await handleAddBudgets(repeated)) return;
      await budgetMonth.save(month);
    }
    repeat();
    // Roda uma vez por mês, então só acompanha o que diz se os dados já chegaram.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isLoadingData, hasBudgetMonth, budgetMonth.value, budgets.length]);

  const portfolio = useMemo(() => buildPortfolio({
    investments, investmentOperations, investmentQuotes, fixedIncomeInvestments: market.fixedIncome,
  }), [investments, investmentOperations, investmentQuotes, market.fixedIncome]);

  if (isLoadingSession) {
    return <main className="auth-loading">Carregando Moneta...</main>;
  }

  if (!session) {
    return <Auth />;
  }

  if (isLoadingData) {
    return <main className="auth-loading">Carregando seus dados...</main>;
  }

  const categories = bankReady ? allCategories : baseCategories;

  function handleNavigate(page) {
    setTransactionFilters({});
    setActivePage(page);
    if (isCompactScreen) {
      setIsMobileMenuOpen(false);
      window.scrollTo(0, 0);
    }
  }

  function openTransactions(filters = {}) {
    setTransactionFilters(filters);
    setActivePage("Lançamentos");
  }

  return (
    <div
      className={`app sidebar-${sidebarSize} ${
        isSidebarHidden ? "sidebar-hidden" : ""
      }`}
    >
      {isSidebarHidden && (
        <BottomNav activePage={activePage} onNavigate={handleNavigate} onOpenMenu={() => setIsMobileMenuOpen(true)} />
      )}

      {isCompactScreen && isMobileMenuOpen && (
        <button
          aria-label="Fechar menu"
          className="mobile-menu-backdrop"
          onClick={() => setIsMobileMenuOpen(false)}
          type="button"
        />
      )}

      <Sidebar
        activePage={activePage}
        onNavigate={handleNavigate}
        onSignOut={handleSignOut}
        onToggleTheme={() => {
          setTheme((currentTheme) => currentTheme === "light" ? "dark" : "light");
        }}
        onToggleSize={handleToggleSidebarSize}
        sidebarSize={sidebarSize}
        theme={theme}
        user={session.user}
      />

      <main className="content">
        {dataError && <p className="data-error" role="alert">{dataError}</p>}

        <PageTabs activePage={activePage} onNavigate={handleNavigate} />

        {activePage === "Visão Geral" && (
          <Overview
            accounts={accounts}
            budgets={budgets}
            fixedIncomeInvestments={market.fixedIncome}
            investmentOperations={investmentOperations}
            investmentQuotes={investmentQuotes}
            investments={investments}
            marketAssets={market.assets}
            onNavigate={setActivePage}
            onSync={() => syncBank()}
            onViewTransactions={openTransactions}
            syncStatus={syncStatus}
            transactions={allTransactions}
            userId={userId}
          />
        )}

        {activePage === "Hoje" && (
          <Today
            accounts={accounts}
            budgetMonth={budgetMonth.value}
            budgets={budgets}
            investmentOperations={investmentOperations}
            investments={investments}
            marketAssets={market.assets}
            onNavigate={handleNavigate}
            onSync={() => syncBank()}
            syncStatus={syncStatus}
            transactions={allTransactions}
            userId={userId}
          />
        )}

        {activePage === "Exportar" && (
          <Export
            accounts={accounts}
            fixedIncomeInvestments={fixedIncomeInvestments}
            investmentOperations={investmentOperations}
            investments={investments}
            market={market}
            transactions={allTransactions}
            userId={userId}
          />
        )}

        {activePage === "Avisos" && <Alerts settings={alertSettings} />}

        {activePage === "Lançamentos" && (
          <Transactions
            accounts={accounts}
            categories={categories}
            canCategorize={bankReady}
            initialFilters={transactionFilters}
            onCategorize={handleCategorize}
            onAddTransaction={handleAddTransaction}
            onDeleteTransaction={handleDeleteTransaction}
            onKeepMine={(id) => saveSharing({ mine: [...readSharing(sharing.value).mine, id].slice(-200) })}
            onToggleIgnored={handleToggleIgnored}
            onUpdateTransaction={handleUpdateTransaction}
            onViewAccounts={() => setActivePage("Contas")}
            transactions={allTransactions}
          />
        )}

        {activePage === "Contas" && (
          <Accounts
            accounts={accounts}
            bankReady={bankReady}
            onAddAccount={handleAddAccount}
            onConnectBank={() => setActivePage("Open Finance")}
            onDeleteAccount={handleDeleteAccount}
            onUpdateAccount={handleUpdateAccount}
            transactions={transactions}
          />
        )}

        {activePage === "Orçamentos" && (
          <Budgets
            budgetMonth={budgetMonth.value ?? null}
            budgets={budgets}
            categories={categories}
            investingPlan={investingPlan.value}
            onAddBudgets={handleAddBudgets}
            onDeleteBudget={handleDeleteBudget}
            onSaveInvesting={investingPlan.save}
            onSaveSharing={saveSharing}
            onUpdateBudget={handleUpdateBudget}
            sharing={sharing.value}
            transactions={allTransactions}
          />
        )}

        {activePage === "Recorrências" && (
          <Recurring
            accounts={accounts}
            onSaveSharing={saveSharing}
            onViewTransactions={openTransactions}
            sharing={sharing.value}
            transactions={allTransactions}
          />
        )}

        {activePage === "Open Finance" && (
          <OpenFinance
            accounts={accounts}
            bankReady={bankReady}
            onFetch={fetchBankSources}
            onImport={syncBank}
            syncStatus={syncStatus}
          />
        )}

        {activePage === "Metas" && (
          <Goals
            accounts={accounts}
            fixedIncome={market.fixedIncome}
            goals={goals}
            onAddGoal={handleAddGoal}
            onDeleteGoal={handleDeleteGoal}
            onSavePlan={handleSaveGoalPlan}
            onUpdateGoal={handleUpdateGoal}
            plans={goalPlans.value ?? {}}
            portfolio={portfolio}
            transactions={allTransactions}
          />
        )}

        {activePage === "Aposentadoria" && (
          <Retirement key={retirementPlan.version} plan={retirementPlan} portfolioValue={portfolio.summary.currentValue} />
        )}

        {activePage === "Ferramentas" && (
          <Tools
            investments={investments}
            onGetMarketIndicators={handleGetMarketIndicators}
            priceTargets={priceTargets}
            transactions={allTransactions}
          />
        )}

        {activePage === "Investimentos" && (
          <Investments
            key={session.user.id}
            fixedIncomeInvestments={market.fixedIncome}
            investmentOperations={investmentOperations}
            investmentQuotes={investmentQuotes}
            investments={investments}
            onAddOperation={handleAddInvestmentOperation}
            onDeleteFixedIncome={handleDeleteFixedIncome}
            onDeleteInvestment={handleDeleteInvestment}
            onDeleteOperation={handleDeleteInvestmentOperation}
            market={market}
            onFindAsset={handleFindAsset}
            onFetchBankInvestments={fetchBankInvestments}
            onImport={handleImportInvestments}
            onGetMarketIndicators={handleGetMarketIndicators}
            onSaveFixedIncome={handleSaveFixedIncome}
            onUpdateOperation={handleUpdateInvestmentOperation}
            portfolioGoals={portfolioGoals}
            priceTargets={priceTargets}
            userId={session.user.id}
          />
        )}
      </main>
    </div>
  );
}

export default App;
