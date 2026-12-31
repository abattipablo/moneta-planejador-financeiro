package com.moneta.widget

import android.content.Context
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/** Conexão e último resumo, cifrados com uma chave que não sai do Android Keystore. */
internal class WidgetStore(context: Context) {
  data class Connection(val url: String, val token: String, val site: String)

  private val prefs = context.getSharedPreferences("moneta.widget", Context.MODE_PRIVATE)

  var connection: Connection?
    get() = read("connection")?.let { Connection(it.getString("url"), it.getString("token"), it.getString("site")) }
    set(value) {
      if (value == null) {
        prefs.edit().remove("connection").remove("summary").remove("updated").remove("failed").apply()
        return
      }
      require(isServer(Uri.parse(value.url)) && value.site.startsWith("https://") && isSecret(value.token)) { "Conexão inválida." }
      write("connection", JSONObject().put("url", value.url).put("token", value.token).put("site", value.site))
    }

  val summary: JSONObject? get() = read("summary")
  val updatedAt: Long get() = prefs.getLong("updated", 0)
  var failed: Boolean
    get() = prefs.getBoolean("failed", false)
    set(value) = prefs.edit().putBoolean("failed", value).apply()

  fun saveSummary(value: JSONObject) {
    write("summary", value)
    prefs.edit().putLong("updated", System.currentTimeMillis()).putBoolean("failed", false).apply()
  }

  fun page(id: Int): Int? = prefs.getInt("page.$id", -1).takeIf { it >= 0 }
  fun setPage(id: Int, page: Int) = prefs.edit().putInt("page.$id", page).apply()
  fun removePage(id: Int) = prefs.edit().remove("page.$id").apply()

  private fun read(name: String): JSONObject? = try {
    prefs.getString(name, null)?.let { stored ->
      val bytes = Base64.decode(stored, Base64.NO_WRAP)
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV_SIZE))
      JSONObject(String(cipher.doFinal(bytes, IV_SIZE, bytes.size - IV_SIZE), Charsets.UTF_8))
    }
  } catch (_: Exception) {
    null // Chave perdida ou dado ilegível: o widget pede para conectar de novo.
  }

  private fun write(name: String, value: JSONObject) {
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val sealed = cipher.iv + cipher.doFinal(value.toString().toByteArray(Charsets.UTF_8))
    prefs.edit().putString(name, Base64.encodeToString(sealed, Base64.NO_WRAP)).apply()
  }

  companion object {
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val IV_SIZE = 12
    private const val ALIAS = "moneta.widget"

    @Synchronized
    private fun key(): SecretKey {
      val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      (keys.getKey(ALIAS, null) as? SecretKey)?.let { return it }
      return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
        init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        generateKey()
      }
    }
  }
}
