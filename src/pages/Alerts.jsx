import { useEffect, useState } from "react";
import { alertKinds, readAlertSettings } from "../lib/alerts";
import { digestKinds } from "../lib/digests";
import WidgetPanel from "../components/WidgetPanel";
import { disablePush, enablePush, getPushStatus, testPush } from "../lib/pushNotifications";

const texts = {
  on: "Ligados neste aparelho. O Moneta confere tudo de hora em hora, das 8h às 20h, mesmo com o app fechado.",
  off: "Desligados neste aparelho. Ligue em cada celular ou computador em que quiser receber.",
  blocked: "O navegador está bloqueando os avisos do Moneta. Libere as notificações deste site nas configurações do navegador e abra esta página de novo.",
  install: "No iPhone, os avisos só funcionam com o Moneta na tela de início. No Safari, toque em Compartilhar, depois em Adicionar à Tela de Início, e abra o app por lá.",
  unsupported: "Este navegador não recebe avisos. Tente pelo Chrome, Edge ou Firefox, fora do modo anônimo.",
};

function Alerts({ settings }) {
  const [status, setStatus] = useState(null);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const options = readAlertSettings(settings.value);

  useEffect(() => {
    let isActive = true;
    getPushStatus().then(
      (value) => isActive && setStatus(value),
      (error) => isActive && setMessage({ error: true, text: error.message }),
    );
    return () => {
      isActive = false;
    };
  }, []);

  async function run(task, success) {
    setIsBusy(true);
    setMessage(null);
    try {
      await task();
      setStatus(await getPushStatus());
      if (success) setMessage({ text: success });
    } catch (error) {
      setMessage({ error: true, text: error.message });
    }
    setIsBusy(false);
  }

  async function changeOption(key, value) {
    const error = await settings.save({ ...options, [key]: value });
    setMessage(error ? { error: true, text: error } : { text: "Escolha salva." });
  }

  const renderOption = ({ description, key, label }) => (
    <label className="alert-option" key={key}>
      <span><strong>{label}</strong><small>{description}</small></span>
      <input checked={options[key]} onChange={(event) => changeOption(key, event.target.checked)} type="checkbox" />
    </label>
  );

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Avisos</h1>
          <p>O Moneta avisa no celular o que você precisa saber.</p>
        </div>
      </header>

      <div className="alert-panels">
        <section className="panel">
          <h2>Neste aparelho</h2>
          <p>{status ? texts[status] : message?.error ? "Situação indisponível." : "Verificando..."}</p>
          {status === "off" && <div className="header-actions"><button className="primary-button" disabled={isBusy} onClick={() => run(enablePush)} type="button">{isBusy ? "Ligando..." : "Ligar avisos"}</button></div>}
          {status === "on" && (
            <div className="header-actions">
              <button className="primary-button" disabled={isBusy} onClick={() => run(testPush, "Aviso de teste enviado. Ele deve aparecer em alguns segundos.")} type="button">Enviar um teste</button>
              <button className="secondary-button" disabled={isBusy} onClick={() => run(disablePush)} type="button">Desligar aqui</button>
            </div>
          )}
          {message && <p className={message.error ? "expense-text" : undefined} role={message.error ? "alert" : "status"}>{message.text}</p>}
        </section>

        <section className="panel">
          <h2>O que avisar</h2>
          {alertKinds.map(renderOption)}
          <p>Faturas e orçamentos usam os gastos do banco, atualizados sozinhos algumas vezes por dia enquanto os avisos estiverem ligados.</p>
        </section>

        <section className="panel">
          <h2>Resumos</h2>
          {digestKinds.map(renderOption)}
          <p>Cada resumo chega no máximo uma vez, no horário de Brasília, e abre a página Hoje. O da noite e o de domingo buscam os gastos no banco antes de sair.</p>
        </section>

        <WidgetPanel />
      </div>
    </section>
  );
}

export default Alerts;
