package app.notely.sodium

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.sharedobjects.SharedObject

/** One secretstream. Its state never reaches JavaScript and is wiped when the stream is closed or released. */
class SecretStream(private var handle: Long, val header: ByteArray) : SharedObject() {
  @Synchronized
  fun push(chunk: ByteArray, ad: ByteArray?, final: Boolean): ByteArray =
    Native.push(handle, chunk, ad, final) ?: throw SodiumException("push")

  @Synchronized
  fun pull(cipher: ByteArray, ad: ByteArray?): ByteArray? {
    if (handle == 0L) throw SodiumException("pull")
    return Native.pull(handle, cipher, ad)
  }

  @Synchronized
  fun close() {
    Native.freeState(handle)
    handle = 0L
  }

  override fun sharedObjectDidRelease() = close()
}

/** Names the failed step only: never keys, passphrases or data. */
class SodiumException(step: String) : CodedException("ERR_SODIUM", "libsodium call failed: $step", null)

class SodiumModule : Module() {
  private fun refuseConstruction(): SecretStream = throw SodiumException("constructor")

  override fun definition() = ModuleDefinition {
    Name("NotelySodium")

    Function("version") { Native.version() }

    Function("randomBytes") { n: Int -> Native.randomBytes(n) ?: throw SodiumException("random") }

    AsyncFunction("deriveKey") { passphrase: ByteArray, salt: ByteArray, ops: Double, mem: Double ->
      try {
        Native.deriveKey(passphrase, salt, ops.toLong(), mem.toLong()) ?: throw SodiumException("pwhash")
      } finally {
        passphrase.fill(0)
      }
    }

    Function("openPush") { key: ByteArray ->
      val header = ByteArray(24)
      val handle = Native.initPush(key, header)
      key.fill(0)
      if (handle == 0L) throw SodiumException("init_push")
      SecretStream(handle, header)
    }

    Function("openPull") { key: ByteArray, header: ByteArray ->
      val handle = Native.initPull(key, header)
      key.fill(0)
      if (handle == 0L) throw SodiumException("init_pull")
      SecretStream(handle, header)
    }

    Class(SecretStream::class) {
      // Expo requires a constructor. Streams only ever come from openPush and openPull.
      Constructor { -> refuseConstruction() }
      Property("header") { stream: SecretStream -> stream.header }
      Function("push") { stream: SecretStream, chunk: ByteArray, ad: ByteArray?, final: Boolean ->
        stream.push(chunk, ad, final)
      }
      Function("pull") { stream: SecretStream, cipher: ByteArray, ad: ByteArray? -> stream.pull(cipher, ad) }
      Function("close") { stream: SecretStream -> stream.close() }
    }
  }
}
