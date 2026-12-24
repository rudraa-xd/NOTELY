# notely-sodium

A thin Android binding to the **official, unmodified libsodium 1.0.22** (ISC license), used only by the backup
engine through `CryptoPort` ([ADR-020](../../docs/DECISIONS.md#adr-020)). It contains no cryptographic logic.

| File                                     | Purpose                                                                                      |
| ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| `vendor/libsodium-1.0.22.tar.gz`         | The release archive from <https://github.com/jedisct1/libsodium/releases/tag/1.0.22-RELEASE> |
| `vendor/libsodium-1.0.22.tar.gz.minisig` | Its signature                                                                                |
| `android/CMakeLists.txt`                 | Checks the pinned SHA-256, unpacks into the build folder and compiles it                     |
| `android/src/main/cpp/notely_sodium.c`   | JNI: argument checks, copying, wiping                                                        |

SHA-256 `adbdd8f16149e81ac6078a03aca6fc03b592b89ef7b5ed83841c086191be3349`. Verify the signature with
[minisign](https://jedisct1.github.io/minisign/) and libsodium's public key:

    minisign -Vm vendor/libsodium-1.0.22.tar.gz -P RWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3

To update: replace the archive and signature, verify, then change the hash and version in `CMakeLists.txt` and here,
and run the on-device known-answer test. The compile definitions come from libsodium's own `./configure` for each ABI.
