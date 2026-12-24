import { useEffect, useState } from "react";
import { insertPortfolioPayments, loadPortfolioHistory, savePortfolioHistoryRecord, deletePortfolioHistoryRecord } from "./portfolioHistoryStorage";

const empty = { payments: [], snapshots: [], flows: [] };

export function usePortfolioHistory(userId) {
  const [state, setState] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    if (userId) {
      loadPortfolioHistory(userId)
        .then(({ data, error }) => {
          if (active) setState({ userId, revision, data, error });
        })
        .catch(() => {
          if (active) setState({ userId, revision, data: null, error: "Não foi possível carregar o histórico." });
        });
    }
    return () => { active = false; };
  }, [userId, revision]);

  const current = state?.userId === userId && state.revision === revision ? state : null;

  function updateRecords(kind, update) {
    setState((previous) => previous?.userId === userId && previous.revision === revision && !previous.error
      ? { ...previous, data: { ...previous.data, [kind]: update(previous.data[kind]) } }
      : previous);
  }

  async function save(kind, record) {
    const { data, error } = await savePortfolioHistoryRecord(userId, kind, record);
    if (!error) updateRecords(kind, (rows) => [...rows.filter((row) => row.id !== data.id), data]);
    return error;
  }

  async function addPayments(payments) {
    for (let index = 0; index < payments.length; index += 500) {
      const { data, error } = await insertPortfolioPayments(userId, payments.slice(index, index + 500));
      if (error) return error;
      updateRecords("payments", (rows) => [...rows, ...data]);
    }
    return null;
  }

  async function remove(kind, id) {
    const { error } = await deletePortfolioHistoryRecord(userId, kind, id);
    if (!error) updateRecords(kind, (rows) => rows.filter((row) => row.id !== id));
    return error;
  }

  return { data: current?.data ?? empty, error: current?.error, loading: !current, addPayments, save, remove, retry: () => setRevision((value) => value + 1) };
}
