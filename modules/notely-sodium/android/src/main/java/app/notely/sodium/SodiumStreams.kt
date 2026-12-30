package app.notely.sodium

/**
 * Public Kotlin entry point to the approved libsodium 1.0.22 binding without requiring an Expo
 * AppContext or React Native runtime. Safe to call from ContentProvider or background workers.
 */
object SodiumStreams {
  const val TAG_MESSAGE = 0
  const val TAG_FINAL = 3

  fun version(): String = Native.version()

  fun randomBytes(n: Int): ByteArray? = Native.randomBytes(n)

  class PullStream internal constructor(private var handle: Long) : AutoCloseable {
    @Synchronized
    fun pull(cipher: ByteArray, ad: ByteArray?): ByteArray? {
      if (handle == 0L) return null
      return Native.pull(handle, cipher, ad)
    }

    @Synchronized
    override fun close() {
      if (handle != 0L) {
        Native.freeState(handle)
        handle = 0L
      }
    }
  }

  /**
   * Native C-heap buffer capped at 25 MiB and wiped with sodium_memzero on close(). Avoids JVM
   * heap pressure and plaintext disk temp files for seekable ContentProvider descriptors.
   */
  class NativePlainBuffer(val size: Int) : AutoCloseable {
    private var handle: Long = Native.allocPlainBuffer(size.toLong())

    init {
      check(handle != 0L) { "Failed to allocate native buffer of size $size" }
    }

    @Synchronized
    fun write(offset: Int, src: ByteArray, len: Int): Boolean {
      if (handle == 0L) return false
      return Native.writePlainBuffer(handle, size.toLong(), offset, src, len)
    }

    @Synchronized
    fun read(offset: Int, len: Int): ByteArray? {
      if (handle == 0L) return null
      return Native.readPlainBuffer(handle, size.toLong(), offset, len)
    }

    @Synchronized
    override fun close() {
      if (handle != 0L) {
        Native.freePlainBuffer(handle, size.toLong())
        handle = 0L
      }
    }
  }

  fun openPull(key: ByteArray, header: ByteArray): PullStream? {
    val keyCopy = key.copyOf()
    return try {
      val handle = Native.initPull(keyCopy, header)
      if (handle == 0L) null else PullStream(handle)
    } finally {
      keyCopy.fill(0)
    }
  }
}
