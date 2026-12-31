package com.moneta.widget

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.TextView
import kotlin.concurrent.thread

/** Conecta ao Moneta do navegador e coloca o widget na tela inicial. */
class MainActivity : Activity() {
  private val store by lazy { WidgetStore(this) }
  private var link: ConnectLink? = null
  private var isBusy = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.main)
    findViewById<Button>(R.id.connect).setOnClickListener { connect() }
    findViewById<Button>(R.id.add).setOnClickListener { addToHome() }
    findViewById<Button>(R.id.open).setOnClickListener { openSite() }
    findViewById<Button>(R.id.disconnect).setOnClickListener { disconnect() }
    if (savedInstanceState == null) readLink(intent) else render()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    readLink(intent)
  }

  private fun readLink(intent: Intent) {
    link = ConnectLink.parse(intent.data)
    render(if (intent.data?.host == "connect" && link == null) "Este link não é válido. Gere outro no Moneta, em Avisos." else "")
  }

  private fun render(message: String = "") {
    val connection = store.connection
    val request = link
    findViewById<TextView>(R.id.status).text = when {
      request != null -> "Conectar ao Moneta em ${Uri.parse(request.site).host}? Confirme só se este for o endereço do seu Moneta."
      connection != null -> "Conectado a ${Uri.parse(connection.site).host}."
      else -> "Abra o Moneta no navegador deste celular, entre em Avisos e toque em Conectar widget."
    }
    fun show(id: Int, isVisible: Boolean) = findViewById<View>(id).run {
      visibility = if (isVisible) View.VISIBLE else View.GONE
      isEnabled = !isBusy
    }
    show(R.id.connect, request != null)
    listOf(R.id.add, R.id.help, R.id.open, R.id.disconnect).forEach { show(it, request == null && connection != null) }
    findViewById<TextView>(R.id.message).text = message
  }

  /** Faz fora da tela o que usa a internet e mostra a mensagem que voltar. */
  private fun run(progress: String, task: () -> String) {
    isBusy = true
    render(progress)
    thread {
      val message = runCatching(task).getOrDefault("O Moneta não respondeu. Confira a internet e tente de novo.")
      runOnUiThread {
        isBusy = false
        render(message)
      }
    }
  }

  private fun connect() {
    val request = link ?: return
    run("Conectando...") {
      val token = exchangeCode(request)
      link = null
      if (token == null) return@run "O código venceu ou já foi usado. Gere outro no Moneta, em Avisos."
      store.connection?.let(::revoke)
      store.connection = null
      store.connection = WidgetStore.Connection(request.url, token, request.site)
      DayWidget.renderAll(applicationContext)
      RefreshJob.start(applicationContext)
      "Pronto. Agora coloque o widget na tela inicial."
    }
  }

  private fun disconnect() = run("Desconectando...") {
    val old = store.connection
    store.connection = null
    DayWidget.renderAll(applicationContext)
    old?.let(::revoke)
    "Desconectado deste celular."
  }

  private fun addToHome() {
    val manager = AppWidgetManager.getInstance(this)
    val isAsked = manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(ComponentName(this, DayWidget::class.java), null, null)
    render(if (isAsked) "Confirme na janela do Android." else "Segure o dedo na tela inicial, toque em Widgets e procure por Moneta Widget.")
  }

  private fun openSite() {
    val site = store.connection?.site ?: return
    try {
      startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("$site/?pagina=Hoje")))
    } catch (_: ActivityNotFoundException) {
      render("Nenhum navegador encontrado neste celular.")
    }
  }
}
