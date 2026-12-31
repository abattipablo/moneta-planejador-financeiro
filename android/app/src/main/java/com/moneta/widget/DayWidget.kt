package com.moneta.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import org.json.JSONObject

class DayWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    renderAll(context)
    if (WidgetStore(context).connection != null) RefreshJob.start(context)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
    render(context, manager, id)

  override fun onDeleted(context: Context, ids: IntArray) = ids.forEach { WidgetStore(context).removePage(it) }

  override fun onDisabled(context: Context) = RefreshJob.stop(context)

  override fun onReceive(context: Context, intent: Intent) {
    val manager = AppWidgetManager.getInstance(context)
    val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0)
    when (intent.action) {
      ACTION_PAGE -> {
        val store = WidgetStore(context)
        val count = store.summary?.getJSONArray("pages")?.length() ?: return
        store.setPage(id, Math.floorMod((store.page(id) ?: 0) + intent.getIntExtra(EXTRA_STEP, 1), count))
        render(context, manager, id)
      }
      ACTION_REFRESH -> {
        manager.partiallyUpdateAppWidget(id, RemoteViews(context.packageName, R.layout.day_widget).apply {
          setTextViewText(R.id.widget_note, "Atualizando...")
        })
        RefreshJob.start(context)
      }
      else -> super.onReceive(context, intent)
    }
  }

  companion object {
    private const val ACTION_PAGE = "com.moneta.widget.PAGE"
    private const val ACTION_REFRESH = "com.moneta.widget.REFRESH"
    private const val EXTRA_STEP = "step"
    private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    fun renderAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      manager.getAppWidgetIds(ComponentName(context, DayWidget::class.java)).forEach { render(context, manager, it) }
    }

    private fun render(context: Context, manager: AppWidgetManager, id: Int) {
      val store = WidgetStore(context)
      val pages = store.summary?.getJSONArray("pages")
      if (store.page(id) == null) {
        // Cada widget novo começa em uma página diferente: três deles já formam a pilha completa.
        val index = manager.getAppWidgetIds(ComponentName(context, DayWidget::class.java)).indexOf(id).coerceAtLeast(0)
        store.setPage(id, index % 3)
      }
      val options = manager.getAppWidgetOptions(id)
      val isPortrait = context.resources.configuration.orientation != Configuration.ORIENTATION_LANDSCAPE
      val height = options.getInt(if (isPortrait) AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)
        .takeIf { it > 0 } ?: 180
      val page = pages?.getJSONObject((store.page(id) ?: 0) % pages.length())
      manager.updateAppWidget(id, build(context, id, store, page, pages?.length() ?: 0, height))
    }

    internal fun build(context: Context, id: Int, store: WidgetStore, page: JSONObject?, pageCount: Int, height: Int): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.day_widget)
      val connection = store.connection
      val navigation = if (pageCount > 1) View.VISIBLE else View.GONE
      views.setViewVisibility(R.id.widget_previous, navigation)
      views.setViewVisibility(R.id.widget_next, navigation)
      views.setViewVisibility(R.id.widget_refresh, if (connection != null) View.VISIBLE else View.GONE)
      views.setOnClickPendingIntent(R.id.widget_previous, broadcast(context, id, ACTION_PAGE, -1))
      views.setOnClickPendingIntent(R.id.widget_next, broadcast(context, id, ACTION_PAGE, 1))
      views.setOnClickPendingIntent(R.id.widget_refresh, broadcast(context, id, ACTION_REFRESH, 0))
      val home = if (connection != null) Intent(Intent.ACTION_VIEW, Uri.parse("${connection.site}/?pagina=Hoje"))
        else Intent(context, MainActivity::class.java)
      views.setOnClickPendingIntent(android.R.id.background, open(context, home))
      views.removeAllViews(R.id.widget_lines)

      if (connection == null || page == null) {
        views.setTextViewText(R.id.widget_title, "Resumo do dia")
        views.setViewVisibility(R.id.widget_summary, View.GONE)
        views.addView(R.id.widget_lines, line(context,
          if (connection == null) "Toque para conectar ao Moneta." else if (store.failed) "Não consegui buscar o resumo." else "Buscando o seu resumo..."))
        views.setTextViewText(R.id.widget_note, "")
        return views
      }

      val isPast = store.summary?.optString("date") != format("yyyy-MM-dd", Date())
      views.setTextViewText(R.id.widget_title, page.optString("pastTitle").takeIf { isPast && it.isNotEmpty() } ?: page.getString("title"))
      val hasValue = page.optString("value").isNotEmpty()
      views.setViewVisibility(R.id.widget_summary, if (hasValue) View.VISIBLE else View.GONE)
      views.setTextViewText(R.id.widget_value, page.optString("value"))
      views.setTextColor(R.id.widget_value, tone(context, page.optString("tone")))
      views.setTextViewText(R.id.widget_detail, page.optString("detail"))

      val lines = page.getJSONArray("lines")
      val hasSource = lines.length() > 0 && lines.getJSONObject(0).optString("source").isNotEmpty()
      val scale = context.resources.configuration.fontScale
      // Só entra a linha que cabe inteira. No menor tamanho, o valor basta; sem valor, vai uma manchete sem a fonte.
      val free = height - 59 - (15 + if (hasValue) 34 else 0) * scale
      val limit = (free / (6 + (if (hasSource) 48 else 18) * scale)).toInt()
      for (index in 0 until minOf(lines.length(), limit)) views.addView(R.id.widget_lines, line(context, lines.getJSONObject(index)))
      // Sobrou espaço para mais uma manchete, só que em uma linha.
      if (hasSource && limit in 1 until lines.length() && free - limit * (6 + 48 * scale) >= 6 + 33 * scale) {
        views.addView(R.id.widget_lines, line(context, lines.getJSONObject(limit)).apply { setInt(R.id.line_text, "setMaxLines", 1) })
      }
      if (limit < 1 && !hasValue && lines.length() > 0) {
        views.addView(R.id.widget_lines, line(context, lines.getJSONObject(0).apply { remove("source") }))
      }
      if (lines.length() == 0 && (limit > 0 || !hasValue)) views.addView(R.id.widget_lines, line(context, page.optString("empty")))
      views.setTextViewText(R.id.widget_note, listOf(
        (if (store.failed) "Sem atualizar desde " else "Atualizado ") + format("dd/MM HH:mm", Date(store.updatedAt)), page.optString("note"),
      ).filter { it.isNotEmpty() }.joinToString(" · "))
      return views
    }

    private fun line(context: Context, text: String) = line(context, JSONObject().put("text", text))

    private fun line(context: Context, item: JSONObject) = RemoteViews(context.packageName, R.layout.day_widget_line).apply {
      val source = item.optString("source")
      setTextViewText(R.id.line_text, item.optString("text"))
      setTextViewText(R.id.line_source, source)
      if (source.isNotEmpty()) setInt(R.id.line_text, "setMaxLines", 2)
      setViewVisibility(R.id.line_source, if (source.isEmpty()) View.GONE else View.VISIBLE)
      setTextViewText(R.id.line_value, item.optString("value"))
      setTextColor(R.id.line_value, tone(context, item.optString("tone")))
      val url = Uri.parse(item.optString("url"))
      if (url.scheme == "https") setOnClickPendingIntent(R.id.line_root, open(context, Intent(Intent.ACTION_VIEW, url)))
    }

    private fun tone(context: Context, name: String) =
      context.getColor(when (name) { "good" -> R.color.widget_good; "bad" -> R.color.widget_bad; else -> R.color.widget_text })

    private fun format(pattern: String, date: Date) =
      SimpleDateFormat(pattern, Locale.ROOT).apply { timeZone = TimeZone.getTimeZone("America/Sao_Paulo") }.format(date)

    private fun open(context: Context, intent: Intent) =
      PendingIntent.getActivity(context, 0, intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), FLAGS)

    private fun broadcast(context: Context, id: Int, action: String, step: Int) = PendingIntent.getBroadcast(
      context, id * 3 + step + 1,
      Intent(context, DayWidget::class.java).setAction(action).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(EXTRA_STEP, step), FLAGS,
    )
  }
}
