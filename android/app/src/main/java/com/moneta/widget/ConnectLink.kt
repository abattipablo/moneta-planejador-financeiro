package com.moneta.widget

import android.net.Uri

private val secret = Regex("[0-9a-f]{64}")

internal fun isSecret(value: String?) = value != null && secret.matches(value)

private fun isSafe(url: Uri) = url.scheme == "https" && !url.host.isNullOrEmpty() && url.userInfo == null && url.port == -1

/** Só a função do Moneta no Supabase. O link vem de fora do app, então nada nele é confiável. */
internal fun isServer(url: Uri) =
  isSafe(url) && url.host!!.endsWith(".supabase.co") && url.path == "/functions/v1/notify" && url.query == null && url.fragment == null

internal data class ConnectLink(val code: String, val url: String, val site: String) {
  companion object {
    /** Nulo quando falta algo ou o endereço não é o esperado. */
    fun parse(link: Uri?): ConnectLink? {
      if (link == null || link.scheme != "monetawidget" || link.host != "connect") return null
      val code = link.getQueryParameter("code")
      val url = Uri.parse(link.getQueryParameter("url").orEmpty())
      val site = Uri.parse(link.getQueryParameter("site").orEmpty())
      return if (isSecret(code) && isServer(url) && isSafe(site)) ConnectLink(code!!, url.toString(), "https://${site.host}") else null
    }
  }
}
