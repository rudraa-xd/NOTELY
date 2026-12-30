package app.notely.pdfviewer

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import android.os.ProxyFileDescriptorCallback
import android.os.storage.StorageManager
import android.provider.OpenableColumns
import app.notely.sodium.SodiumStreams
import java.io.File
import java.io.FileInputStream
import java.io.FileNotFoundException
import java.io.IOException
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * Non-exported ContentProvider serving encrypted PDF attachments to external Android viewers via
 * StorageManager.openProxyFileDescriptor (API 26+) backed by sodium_memzero-wiped native memory.
 * Zero plaintext files are written to flash storage.
 */
class NotelyPdfProvider : ContentProvider() {
  companion object {
    private const val CHUNK_PLAIN = 65_536
    private const val CHUNK_OVERHEAD = 17
    private const val MAX_BYTES = 25 * 1024 * 1024
    private const val MAX_CONCURRENT_BUFFERS = 2

    fun authorityFor(context: Context): String = "${context.packageName}.attachments.pdf"

    class Grant(
      val encPath: String,
      val key: ByteArray,
      val header: ByteArray,
      val ad: ByteArray,
      val sha256Hex: String,
      val plainSize: Int,
      val displayName: String,
      val expiresAtMs: Long,
      val maxOpens: Int = 8,
      val opens: AtomicInteger = AtomicInteger(0),
    ) {
      @Synchronized
      fun wipeKey() {
        key.fill(0)
      }
    }

    private val grants = ConcurrentHashMap<String, Grant>()
    private val activeBuffers = AtomicInteger(0)
    private val proxyThread by lazy { HandlerThread("NotelyPdfProxy").apply { start() } }
    private val proxyHandler by lazy { Handler(proxyThread.looper) }

    fun registerGrant(context: Context, grant: Grant): Uri? {
      purgeExpired()
      val rand = SodiumStreams.randomBytes(16) ?: return null
      val token = rand.joinToString("") { "%02x".format(it) }
      grants[token] = grant
      return Uri.Builder().scheme("content").authority(authorityFor(context)).appendPath(token).build()
    }

    fun revokeToken(token: String) {
      grants.remove(token)?.wipeKey()
    }

    fun revokeAll() {
      for (g in grants.values) g.wipeKey()
      grants.clear()
    }

    private fun purgeExpired() {
      val now = System.currentTimeMillis()
      val it = grants.entries.iterator()
      while (it.hasNext()) {
        val e = it.next()
        if (now > e.value.expiresAtMs) {
          e.value.wipeKey()
          it.remove()
        }
      }
    }
  }

  override fun onCreate(): Boolean = true

  private fun lookup(uri: Uri): Grant? {
    purgeExpired()
    val token = uri.pathSegments.singleOrNull() ?: return null
    val g = grants[token] ?: return null
    if (System.currentTimeMillis() > g.expiresAtMs) {
      grants.remove(token)
      g.wipeKey()
      return null
    }
    return g
  }

  override fun getType(uri: Uri): String? = if (lookup(uri) != null) "application/pdf" else null

  override fun query(
    uri: Uri,
    projection: Array<out String>?,
    selection: String?,
    selectionArgs: Array<out String>?,
    sortOrder: String?,
  ): Cursor? {
    val g = lookup(uri) ?: return null
    val cols = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
    val cursor = MatrixCursor(cols, 1)
    val row = Array<Any?>(cols.size) { i ->
      when (cols[i]) {
        OpenableColumns.DISPLAY_NAME -> g.displayName
        OpenableColumns.SIZE -> g.plainSize.toLong()
        else -> null
      }
    }
    cursor.addRow(row)
    return cursor
  }

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw SecurityException("Read-only provider")
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      throw FileNotFoundException("Android 8.0 or later required")
    }
    val g = lookup(uri) ?: throw FileNotFoundException("Invalid or expired attachment grant")
    if (g.opens.incrementAndGet() > g.maxOpens) throw FileNotFoundException("Open limit exceeded")
    if (g.plainSize <= 0 || g.plainSize > MAX_BYTES) throw FileNotFoundException("Invalid size")

    val currentActive = activeBuffers.incrementAndGet()
    if (currentActive > MAX_CONCURRENT_BUFFERS) {
      activeBuffers.decrementAndGet()
      throw FileNotFoundException("Too many open PDF streams")
    }

    val ctx = context ?: run {
      activeBuffers.decrementAndGet()
      throw FileNotFoundException("Missing context")
    }

    var nativeBuf: SodiumStreams.NativePlainBuffer? = null
    try {
      nativeBuf = decryptToNativeBuffer(g)
      val sm = ctx.getSystemService(StorageManager::class.java)
        ?: throw FileNotFoundException("StorageManager unavailable")
      val bufRef = nativeBuf
      return sm.openProxyFileDescriptor(
        ParcelFileDescriptor.MODE_READ_ONLY,
        object : ProxyFileDescriptorCallback() {
          override fun onGetSize(): Long = bufRef.size.toLong()

          override fun onRead(offset: Long, size: Int, data: ByteArray): Int {
            if (offset < 0 || offset >= bufRef.size || size <= 0) return 0
            val avail = minOf(size, (bufRef.size.toLong() - offset).toInt(), data.size)
            val slice = bufRef.read(offset.toInt(), avail) ?: return 0
            System.arraycopy(slice, 0, data, 0, slice.size)
            slice.fill(0)
            return slice.size
          }

          override fun onRelease() {
            try {
              bufRef.close()
            } finally {
              activeBuffers.decrementAndGet()
            }
          }
        },
        proxyHandler,
      )
    } catch (e: Throwable) {
      nativeBuf?.close()
      activeBuffers.decrementAndGet()
      if (e is FileNotFoundException) throw e
      throw FileNotFoundException(e.message ?: "Unable to open attachment")
    }
  }

  private fun decryptToNativeBuffer(g: Grant): SodiumStreams.NativePlainBuffer {
    val file = File(g.encPath)
    if (!file.exists()) throw FileNotFoundException("Attachment missing")
    val stream = SodiumStreams.openPull(g.key, g.header)
      ?: throw FileNotFoundException("Unable to initialize decryption")
    val buf = SodiumStreams.NativePlainBuffer(g.plainSize)
    val digest = MessageDigest.getInstance("SHA-256")
    var offset = 0
    try {
      FileInputStream(file).use { fis ->
        val lenBuf = ByteArray(4)
        var first = true
        var sawFinal = false
        while (true) {
          val r = fis.read(lenBuf)
          if (r == -1) break
          if (r != 4) throw IOException("Truncated chunk header")
          val len = ByteBuffer.wrap(lenBuf).int
          if (len < CHUNK_OVERHEAD || len > CHUNK_PLAIN + CHUNK_OVERHEAD) {
            throw IOException("Invalid chunk size")
          }
          val sealed = ByteArray(len)
          var got = 0
          while (got < len) {
            val n = fis.read(sealed, got, len - got)
            if (n <= 0) throw IOException("Truncated chunk")
            got += n
          }
          val opened = stream.pull(sealed, if (first) g.ad else null)
            ?: throw SecurityException("AUTH_FAILED")
          first = false
          val tag = opened[0].toInt() and 0xFF
          val plainLen = opened.size - 1
          val plainChunk = opened.copyOfRange(1, opened.size)
          opened.fill(0)
          try {
            if (offset + plainLen > g.plainSize) throw IOException("Size mismatch")
            if (!buf.write(offset, plainChunk, plainLen)) throw IOException("Buffer write failed")
            digest.update(plainChunk, 0, plainLen)
            offset += plainLen
          } finally {
            plainChunk.fill(0)
          }
          if (tag == SodiumStreams.TAG_FINAL) {
            sawFinal = true
            break
          }
        }
        if (!sawFinal || fis.read() != -1 || offset != g.plainSize) {
          throw IOException("Incomplete stream")
        }
      }
      val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
      if (actualSha != g.sha256Hex) throw SecurityException("SHA-256 mismatch")
      return buf
    } catch (t: Throwable) {
      buf.close()
      throw t
    } finally {
      stream.close()
    }
  }

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}
