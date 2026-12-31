package com.moneta.widget

import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/** Chama a função do Moneta. Devolve o código HTTP e, se deu certo, o texto. */
internal fun callMoneta(url: String, token: String?, body: String, timeout: Int): Pair<Int, String> {
  val request = URL(url).openConnection() as HttpURLConnection
  try {
    request.requestMethod = "POST"
    request.instanceFollowRedirects = false
    request.connectTimeout = minOf(timeout, 15_000)
    request.readTimeout = timeout
    request.doOutput = true
    request.setRequestProperty("Content-Type", "application/json")
    if (token != null) request.setRequestProperty("x-widget-token", token)
    request.outputStream.use { it.write(body.toByteArray()) }
    val status = request.responseCode
    return status to if (status == 200) request.inputStream.bufferedReader().use { it.readText() } else ""
  } finally {
    request.disconnect()
  }
}

/** Troca o código do link pela chave que só lê o resumo. Nulo quando o código venceu ou já foi usado. */
internal fun exchangeCode(link: ConnectLink): String? {
  val (status, text) = callMoneta(link.url, null, JSONObject().put("action", "widgetConnect").put("code", link.code).toString(), 30_000)
  if (status == 400) return null
  check(status == 200) { "HTTP $status" }
  return JSONObject(text).getString("token").also { check(isSecret(it)) }
}

/** Apaga a chave no servidor. Sem internet, ela só sai por "Desconectar todos" no Moneta. */
internal fun revoke(connection: WidgetStore.Connection) {
  runCatching { callMoneta(connection.url, connection.token, "{\"action\":\"widgetOff\"}", 10_000) }
}
