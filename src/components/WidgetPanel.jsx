import { useEffect, useState } from "react";
import { callNotify } from "../lib/pushNotifications";

const functionUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/notify`;
const buildLink = (code) => `monetawidget://connect?${new URLSearchParams({ code, url: functionUrl, site: window.location.origin })}`;

function WidgetPanel() {
  const [devices, setDevices] = useState(null);
  const [link, setLink] = useState(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let isActive = true;
    callNotify({ action: "widgetStatus" }).then(
      (result) => isActive && setDevices(result.devices),
      () => {}, // Sem a situação, ainda dá para conectar.
    );
    return () => {
      isActive = false;
    };
  }, []);

  async function run(action, onDone) {
    setIsBusy(true);
    setError(null);
    try {
      onDone(await callNotify({ action }));
    } catch (failure) {
      setError(failure.message);
    }
    setIsBusy(false);
  }

  return (
    <section className="panel">
      <h2>Widget no celular</h2>
      <p>Mostra gastos, carteira e notícias na tela inicial do Android. Instale antes o app Moneta Widget neste celular. Quem olhar a tela desbloqueada vê os valores.</p>
      {devices > 0 && <p>{devices === 1 ? "1 celular conectado." : `${devices} celulares conectados.`}</p>}
      {link && <p role="status">Tudo pronto. Toque em Abrir o Moneta Widget neste celular, em até 10 minutos.</p>}
      <div className="header-actions">
        {link
          ? <a className="primary-button" href={link} onClick={() => setTimeout(() => setLink(null), 1000)}>Abrir o Moneta Widget</a>
          : <button className="primary-button" disabled={isBusy} onClick={() => run("widgetCode", ({ code }) => setLink(buildLink(code)))} type="button">{isBusy ? "Aguarde..." : "Conectar widget"}</button>}
        {devices > 0 && <button className="secondary-button" disabled={isBusy} onClick={() => run("widgetOff", () => { setDevices(0); setLink(null); })} type="button">Desconectar todos</button>}
      </div>
      {error && <p className="expense-text" role="alert">{error}</p>}
    </section>
  );
}

export default WidgetPanel;
