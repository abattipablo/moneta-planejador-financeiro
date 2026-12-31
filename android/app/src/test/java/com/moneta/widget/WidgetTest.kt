package com.moneta.widget

import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.test.core.app.ApplicationProvider
import java.io.*
import java.security.*
import javax.crypto.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.*

object Keys { val map = HashMap<String, Key>() }
class FakeStore : KeyStoreSpi() {
  override fun engineGetKey(a: String, p: CharArray?) = Keys.map[a]
  override fun engineLoad(s: InputStream?, p: CharArray?) {}
  override fun engineGetCertificateChain(a: String?) = null
  override fun engineGetCertificate(a: String?) = null
  override fun engineGetCreationDate(a: String?) = null
  override fun engineSetKeyEntry(a: String?, k: Key?, p: CharArray?, c: Array<out java.security.cert.Certificate>?) {}
  override fun engineSetKeyEntry(a: String?, k: ByteArray?, c: Array<out java.security.cert.Certificate>?) {}
  override fun engineSetCertificateEntry(a: String?, c: java.security.cert.Certificate?) {}
  override fun engineDeleteEntry(a: String?) {}
  override fun engineAliases() = java.util.Collections.enumeration(Keys.map.keys)
  override fun engineContainsAlias(a: String?) = false
  override fun engineSize() = 0
  override fun engineIsKeyEntry(a: String?) = true
  override fun engineIsCertificateEntry(a: String?) = false
  override fun engineGetCertificateAlias(c: java.security.cert.Certificate?) = null
  override fun engineStore(s: OutputStream?, p: CharArray?) {}
}
class FakeGenerator : KeyGeneratorSpi() {
  override fun engineInit(r: SecureRandom?) {}
  override fun engineInit(s: java.security.spec.AlgorithmParameterSpec?, r: SecureRandom?) {}
  override fun engineInit(n: Int, r: SecureRandom?) {}
  override fun engineGenerateKey(): SecretKey = javax.crypto.spec.SecretKeySpec(ByteArray(32) { 3 }, "AES").also { Keys.map["moneta.widget"] = it }
}
class Fake : Provider("AndroidKeyStore", 1.0, "") { init {
  put("KeyStore.AndroidKeyStore", FakeStore::class.java.name); put("KeyGenerator.AES", FakeGenerator::class.java.name)
} }

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
/** Desenha o widget em build/widget, para conferir no computador, e falha se algo ficar cortado. */
class WidgetTest {
  private val folder = File("build/widget").apply { mkdirs() }
  private val token = "a".repeat(64)
  private val today = java.text.SimpleDateFormat("yyyy-MM-dd").apply { timeZone = java.util.TimeZone.getTimeZone("America/Sao_Paulo") }.format(java.util.Date())
  private val json get() = JSONObject(javaClass.getResource("/summary.json")!!.readText()).put("date", today)

  private fun draw(name: String, height: Int, page: Int?, store: WidgetStore, width: Int = 340): View {
    val context = ApplicationProvider.getApplicationContext<Application>()
    val pages = store.summary?.getJSONArray("pages")
    val views = DayWidget.build(context, 1, store, page?.let { pages!!.getJSONObject(it) }, pages?.length() ?: 0, height)
    val parent = FrameLayout(context); val view = views.apply(context, parent)
    val d = context.resources.displayMetrics.density
    view.measure(View.MeasureSpec.makeMeasureSpec((width * d).toInt(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec((height * d).toInt(), View.MeasureSpec.EXACTLY))
    view.layout(0, 0, view.measuredWidth, view.measuredHeight)
    val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888); view.draw(Canvas(bitmap))
    File(folder, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    val lines = view.findViewById<ViewGroup>(R.id.widget_lines)
    val last = lines.getChildAt(lines.childCount - 1)
    println("$name linhas=${lines.childCount} sobra=${(lines.height - (last?.bottom ?: 0)) / d}dp")
    for (index in 0 until lines.childCount) lines.getChildAt(index).let {
      val shown = it.height
      it.measure(View.MeasureSpec.makeMeasureSpec(it.width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
      assertTrue("$name cortado na linha $index", it.bottom <= lines.height && it.measuredHeight <= shown)
    }
    return view
  }

  private fun all(suffix: String) {
    Security.removeProvider("AndroidKeyStore"); Security.insertProviderAt(Fake(), 1)
    val context = ApplicationProvider.getApplicationContext<Application>(); val store = WidgetStore(context)
    draw("vazio$suffix", 180, null, store)
    store.connection = WidgetStore.Connection("https://x.supabase.co/functions/v1/notify", token, "https://m.test")
    assertEquals(token, WidgetStore(context).connection!!.token)
    assertFalse(File(context.applicationInfo.dataDir, "shared_prefs").walk().filter { it.isFile }.any { it.readText().contains(token) })
    store.saveSummary(json)
    for (page in 0..2) for (h in listOf(110, 180, 280)) draw("p$page-$h$suffix", h, page, store)
    store.saveSummary(json.put("date", "2020-01-01")); store.failed = true
    assertTrue(draw("velho$suffix", 180, 0, store).findViewById<TextView>(R.id.widget_title).text.startsWith("7 dias até "))
    store.connection = null
    assertNull(store.summary)
    for (bad in listOf("http://x.supabase.co/functions/v1/notify", "https://x.supabase.co.mal.com/functions/v1/notify"))
      assertThrows(IllegalArgumentException::class.java) { store.connection = WidgetStore.Connection(bad, token, "https://m.test") }
  }

  @Test @Config(qualifiers = "w411dp-h900dp-xhdpi") fun claro() = all("")
  @Test @Config(qualifiers = "w411dp-h900dp-night-xhdpi") fun escuro() { all("-escuro") }
  @Test @Config(qualifiers = "w411dp-h900dp-xhdpi") fun letraGrande() { RuntimeEnvironment.setFontScale(1.3f); all("-grande") }

  @Test fun link() {
    val url = "https://x.supabase.co/functions/v1/notify"
    fun parse(code: String? = token, server: String = url, site: String = "https://m.test/x", base: String = "monetawidget://connect") =
      ConnectLink.parse(Uri.parse(base).buildUpon().appendQueryParameter("url", server).appendQueryParameter("site", site)
        .apply { if (code != null) appendQueryParameter("code", code) }.build())
    assertEquals(ConnectLink(token, url, "https://m.test"), parse())
    assertNull(ConnectLink.parse(null))
    for (wrong in listOf(
      parse(code = null), parse(code = "abc"), parse(base = "https://connect"), parse(site = "javascript:alert(1)"), parse(site = "http://m.test"),
      parse(server = "http://x.supabase.co/functions/v1/notify"), parse(server = "https://x.supabase.co.mal.com/functions/v1/notify"),
      parse(server = "https://a:b@x.supabase.co/functions/v1/notify"), parse(server = "https://x.supabase.co/outra"), parse(server = "$url?x=1"),
    )) assertNull(wrong)
  }

  private fun screen(name: String, intent: Intent, prepare: (WidgetStore) -> Unit = {}): MainActivity {
    Security.removeProvider("AndroidKeyStore"); Security.insertProviderAt(Fake(), 1)
    prepare(WidgetStore(ApplicationProvider.getApplicationContext()))
    val activity = Robolectric.buildActivity(MainActivity::class.java, intent).setup().get()
    val view = activity.window.decorView
    val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888); view.draw(Canvas(bitmap))
    File(folder, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    return activity
  }

  @Test @Config(qualifiers = "w411dp-h800dp-xhdpi") fun telas() {
    val link = "monetawidget://connect?code=$token&url=https%3A%2F%2Fx.supabase.co%2Ffunctions%2Fv1%2Fnotify&site=https%3A%2F%2Fm.test"
    fun isShown(activity: MainActivity, id: Int) = activity.findViewById<View>(id).visibility == View.VISIBLE
    screen("tela-inicio", Intent()).let { assertFalse(isShown(it, R.id.connect)); assertFalse(isShown(it, R.id.add)) }
    screen("tela-pedido", Intent(Intent.ACTION_VIEW, Uri.parse(link))).let { assertTrue(isShown(it, R.id.connect)) }
    screen("tela-invalido", Intent(Intent.ACTION_VIEW, Uri.parse(link.replace("supabase.co", "mal.com")))).let { assertFalse(isShown(it, R.id.connect)) }
    screen("tela-conectado", Intent()) {
      it.connection = WidgetStore.Connection("https://x.supabase.co/functions/v1/notify", token, "https://m.test")
    }.let { assertTrue(isShown(it, R.id.add)); assertTrue(isShown(it, R.id.disconnect)) }
  }
}
