package com.moneta.widget

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import kotlin.concurrent.thread
import org.json.JSONObject

/** Busca o resumo fora da tela. O servidor pode levar alguns segundos, mais do que um widget pode esperar. */
class RefreshJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    thread(name = "moneta-widget") {
      val store = WidgetStore(this)
      try {
        store.connection?.let { load(store, it) }
      } catch (_: Exception) {
        store.failed = true // Fica o último resumo, com o horário dele. A próxima hora tenta de novo.
      }
      DayWidget.renderAll(this)
      jobFinished(params, false)
    }
    return true
  }

  override fun onStopJob(params: JobParameters) = true

  private fun load(store: WidgetStore, connection: WidgetStore.Connection) {
    val (status, text) = callMoneta(connection.url, connection.token, "{}", 90_000)
    // Se a pessoa trocou ou desligou a conexão enquanto isso, esta resposta não vale mais.
    if (store.connection != connection) return
    when (status) {
      200 -> store.saveSummary(JSONObject(text).also { check(it.getJSONArray("pages").length() > 0) })
      401 -> store.connection = null
      else -> store.failed = true
    }
  }

  companion object {
    private const val JOB = 4711

    fun start(context: Context) {
      context.getSystemService(JobScheduler::class.java).schedule(
        JobInfo.Builder(JOB, ComponentName(context, RefreshJob::class.java))
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setOverrideDeadline(0).build(),
      )
    }

    fun stop(context: Context) = context.getSystemService(JobScheduler::class.java).cancel(JOB)
  }
}
