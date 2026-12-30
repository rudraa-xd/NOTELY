package app.notely.pdfviewer

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

private const val MAX_PDF_BYTES = 25 * 1024 * 1024

class NotelyPdfViewerModule : Module() {
  private fun fromHex(hex: String): ByteArray? {
    if (hex.length != 64) return null
    return try {
      ByteArray(32) { i -> hex.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
    } catch (_: NumberFormatException) {
      null
    }
  }

  override fun definition() = ModuleDefinition {
    Name("NotelyPdfViewer")

    AsyncFunction("openPdf") { params: Map<String, Any?> ->
      val encPath = params["encPath"] as? String ?: return@AsyncFunction mapOf("ok" to false, "code" to "VALIDATION_FAILED")
      val keyHex = params["keyHex"] as? String ?: return@AsyncFunction mapOf("ok" to false, "code" to "ATTACHMENT_KEY_MISSING")
      val streamHeaderB64 = params["streamHeaderB64"] as? String ?: return@AsyncFunction mapOf("ok" to false, "code" to "ATTACHMENT_CORRUPT")
      val attachmentId = params["attachmentId"] as? String ?: return@AsyncFunction mapOf("ok" to false, "code" to "VALIDATION_FAILED")
      val noteId = params["noteId"] as? String ?: return@AsyncFunction mapOf("ok" to false, "code" to "VALIDATION_FAILED")
      val mimeType = params["mimeType"] as? String ?: "application/pdf"
      val sha256 = params["sha256"] as? String ?: return@AsyncFunction mapOf("ok" to false, "code" to "VALIDATION_FAILED")
      val byteSize = (params["byteSize"] as? Number)?.toInt() ?: 0
      val fileName = params["fileName"] as? String ?: "document.pdf"
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        return@AsyncFunction mapOf("ok" to false, "code" to "ANDROID_VERSION_UNSUPPORTED")
      }
      val ctx = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "code" to "DB_UNAVAILABLE")
      val file = File(encPath)
      if (!file.exists()) return@AsyncFunction mapOf("ok" to false, "code" to "ATTACHMENT_MISSING")
      if (byteSize <= 0 || byteSize > MAX_PDF_BYTES) {
        return@AsyncFunction mapOf("ok" to false, "code" to "ATTACHMENT_TOO_LARGE")
      }
      val key = fromHex(keyHex) ?: return@AsyncFunction mapOf("ok" to false, "code" to "ATTACHMENT_KEY_MISSING")
      val header = try {
        Base64.decode(streamHeaderB64, Base64.DEFAULT)
      } catch (_: IllegalArgumentException) {
        key.fill(0)
        return@AsyncFunction mapOf("ok" to false, "code" to "ATTACHMENT_CORRUPT")
      }
      if (header.size != 24) {
        key.fill(0)
        return@AsyncFunction mapOf("ok" to false, "code" to "ATTACHMENT_CORRUPT")
      }

      val ad = "notely-att-v1|$attachmentId|$noteId|$mimeType".toByteArray(Charsets.UTF_8)
      val grant = NotelyPdfProvider.Companion.Grant(
        encPath = encPath,
        key = key,
        header = header,
        ad = ad,
        sha256Hex = sha256,
        plainSize = byteSize,
        displayName = fileName,
        expiresAtMs = System.currentTimeMillis() + 120_000L,
      )
      val uri = NotelyPdfProvider.registerGrant(ctx, grant)
      if (uri == null) {
        grant.wipeKey()
        return@AsyncFunction mapOf("ok" to false, "code" to "CRYPTO_UNAVAILABLE")
      }

      val viewIntent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/pdf")
        clipData = android.content.ClipData.newRawUri(fileName, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(viewIntent, fileName)
      try {
        val activity = appContext.currentActivity
        if (activity != null) {
          activity.startActivity(chooser)
        } else {
          chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          ctx.startActivity(chooser)
        }
        mapOf("ok" to true)
      } catch (_: ActivityNotFoundException) {
        uri.lastPathSegment?.let { NotelyPdfProvider.revokeToken(it) }
        mapOf("ok" to false, "code" to "NO_VIEWER_APP")
      } catch (_: Throwable) {
        uri.lastPathSegment?.let { NotelyPdfProvider.revokeToken(it) }
        mapOf("ok" to false, "code" to "NO_VIEWER_APP")
      }
    }

    Function("revokeAll") {
      NotelyPdfProvider.revokeAll()
    }
  }
}
