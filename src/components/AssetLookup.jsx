import { useId, useState } from "react";

/** Campo de busca por código. `onSearch(código, force)` faz a consulta e devolve o aviso para mostrar. */
function AssetLookup({ investments, onSearch, type }) {
  const id = useId();
  const [ticker, setTicker] = useState("");
  const [message, setMessage] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const owned = investments.filter((item) => item.type === type);

  async function search(text, force) {
    const code = text.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}\d{1,2}$/.test(code)) {
      setMessage({ isError: true, text: "Digite o código completo, como PETR4 ou HGLG11." });
      return;
    }
    setMessage(null);
    setIsLoading(true);
    try {
      setMessage({ text: await onSearch(code, force), code });
    } catch (error) {
      setMessage({ isError: true, text: error.message });
    }
    setIsLoading(false);
  }

  return (
    <form className="form-field tool-lookup" onSubmit={(event) => { event.preventDefault(); search(ticker, false); }}>
      <label htmlFor={id}>Buscar pelo código</label>
      <div>
        <input autoComplete="off" id={id} list={`${id}-list`} maxLength="6" onChange={(event) => setTicker(event.target.value)} placeholder={type === "Ações" ? "Ex.: PETR4" : "Ex.: HGLG11"} type="text" value={ticker} />
        <button className="secondary-button" disabled={isLoading} type="submit">{isLoading ? "Buscando..." : "Buscar"}</button>
      </div>
      <datalist id={`${id}-list`}>{owned.map((item) => <option key={item.id} value={item.ticker}>{item.name}</option>)}</datalist>
      {message && <small className={message.isError ? "expense-text" : undefined} role={message.isError ? "alert" : "status"}>{message.text}</small>}
      {message?.code && <button className="text-button" onClick={() => search(message.code, true)} type="button">Atualizar todos os dados de {message.code}</button>}
    </form>
  );
}

export default AssetLookup;
