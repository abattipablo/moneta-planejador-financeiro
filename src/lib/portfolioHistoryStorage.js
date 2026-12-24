import { supabase } from "./supabase";

const collections = {
  payments: {
    table: "portfolio_income_payments",
    columns: "id,asset_label,status,payment_date,ex_date,eligible_quantity,amount_per_unit,amount",
    encode: (record) => ({
      asset_label: record.assetLabel.trim(),
      status: record.status,
      payment_date: record.paymentDate,
      ex_date: record.exDate || null,
      eligible_quantity: record.eligibleQuantity === "" ? null : record.eligibleQuantity ?? null,
      amount_per_unit: record.amountPerUnit === "" ? null : record.amountPerUnit ?? null,
      amount: record.amount,
    }),
    decode: (row) => ({
      id: row.id,
      assetLabel: row.asset_label,
      status: row.status,
      paymentDate: row.payment_date,
      exDate: row.ex_date,
      eligibleQuantity: row.eligible_quantity == null ? null : Number(row.eligible_quantity),
      amountPerUnit: row.amount_per_unit == null ? null : Number(row.amount_per_unit),
      amount: Number(row.amount),
    }),
    dateKey: "paymentDate",
  },
  snapshots: {
    table: "portfolio_balance_snapshots",
    columns: "id,date,amount",
    encode: ({ date, amount }) => ({ date, amount }),
    decode: ({ id, date, amount }) => ({ id, date, amount: Number(amount) }),
    dateKey: "date",
  },
  flows: {
    table: "portfolio_external_flows",
    columns: "id,date,type,amount",
    encode: ({ date, type, amount }) => ({ date, type, amount }),
    decode: ({ id, date, type, amount }) => ({ id, date, type, amount: Number(amount) }),
    dateKey: "date",
  },
};

function getCollection(kind) {
  return Object.hasOwn(collections, kind) ? collections[kind] : null;
}

async function loadCollection(userId, collection) {
  const records = [];
  let lastId;

  // Páginas ordenadas por ID evitam depender do limite máximo do servidor.
  for (;;) {
    let query = supabase.from(collection.table).select(collection.columns)
      .eq("user_id", userId).order("id").limit(500);
    if (lastId) query = query.gt("id", lastId);
    const { data, error } = await query;
    if (error) return { data: null, error };
    if (!data.length) break;
    records.push(...data.map(collection.decode));
    lastId = data.at(-1).id;
  }

  return {
    data: records.sort((a, b) => b[collection.dateKey].localeCompare(a[collection.dateKey])),
    error: null,
  };
}

export async function loadPortfolioHistory(userId) {
  const kinds = Object.keys(collections);
  const results = await Promise.all(kinds.map((kind) => loadCollection(userId, collections[kind])));
  const failure = results.find((result) => result.error);
  if (failure) return { data: null, error: failure.error };
  return {
    data: Object.fromEntries(kinds.map((kind, index) => [kind, results[index].data])),
    error: null,
  };
}

export async function savePortfolioHistoryRecord(userId, kind, record) {
  const collection = getCollection(kind);
  if (!collection) return { data: null, error: new Error("Tipo de registro inválido.") };
  const payload = collection.encode(record);
  const query = record.id
    ? supabase.from(collection.table).update(payload).eq("user_id", userId).eq("id", record.id)
    : supabase.from(collection.table).insert({ ...payload, user_id: userId });
  const { data, error } = await query.select(collection.columns).single();
  if (kind === "snapshots" && error?.code === "23505") {
    return { data: null, error: new Error("Já existe um saldo nessa data. Edite o registro existente.") };
  }
  return { data: error ? null : collection.decode(data), error };
}

export async function insertPortfolioPayments(userId, payments) {
  const { columns, decode, encode, table } = collections.payments;
  const { data, error } = await supabase.from(table)
    .insert(payments.map((payment) => ({ ...encode(payment), user_id: userId }))).select(columns);
  return { data: error ? null : data.map(decode), error };
}

export async function deletePortfolioHistoryRecord(userId, kind, id) {
  const collection = getCollection(kind);
  if (!collection) return { data: null, error: new Error("Tipo de registro inválido.") };
  return supabase.from(collection.table).delete().eq("user_id", userId).eq("id", id)
    .select("id").single();
}
