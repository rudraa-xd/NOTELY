package app.notely.sodium

/** JNI signatures only. See notely_sodium.c. */
internal object Native {
  init {
    System.loadLibrary("notely_sodium")
    check(init()) { "libsodium failed to initialise" }
  }

  @JvmStatic external fun init(): Boolean
  @JvmStatic external fun version(): String
  @JvmStatic external fun randomBytes(n: Int): ByteArray?
  @JvmStatic external fun deriveKey(passphrase: ByteArray, salt: ByteArray, ops: Long, mem: Long): ByteArray?
  @JvmStatic external fun initPush(key: ByteArray, headerOut: ByteArray): Long
  @JvmStatic external fun initPull(key: ByteArray, header: ByteArray): Long
  @JvmStatic external fun push(handle: Long, chunk: ByteArray, ad: ByteArray?, final: Boolean): ByteArray?
  @JvmStatic external fun pull(handle: Long, cipher: ByteArray, ad: ByteArray?): ByteArray?
  @JvmStatic external fun freeState(handle: Long)
  @JvmStatic external fun allocPlainBuffer(size: Long): Long
  @JvmStatic external fun writePlainBuffer(handle: Long, cap: Long, offset: Int, src: ByteArray, len: Int): Boolean
  @JvmStatic external fun readPlainBuffer(handle: Long, cap: Long, offset: Int, len: Int): ByteArray?
  @JvmStatic external fun freePlainBuffer(handle: Long, cap: Long)
}
