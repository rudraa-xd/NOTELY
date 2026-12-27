// Forwards to libsodium. No cryptographic logic lives here: only argument checks, copying and wiping.
#include <jni.h>
#include <sodium.h>
#include <stdlib.h>

#define JNI_FN(ret, name) JNIEXPORT ret JNICALL Java_app_notely_sodium_Native_##name
#define KEY_BYTES crypto_secretstream_xchacha20poly1305_KEYBYTES
#define HEADER_BYTES crypto_secretstream_xchacha20poly1305_HEADERBYTES
#define OVERHEAD crypto_secretstream_xchacha20poly1305_ABYTES
typedef crypto_secretstream_xchacha20poly1305_state stream_state;

typedef struct {
    unsigned char *data;
    size_t length;
} buffer;

static void release(buffer *b) {
    if (b->data != NULL) {
        sodium_memzero(b->data, b->length);
        free(b->data);
        b->data = NULL;
    }
}
// Copies a Java array. A null array is an empty buffer. Returns 0 when out of memory.
static int acquire(JNIEnv *env, jbyteArray array, buffer *out) {
    out->length = array == NULL ? 0 : (size_t) (*env)->GetArrayLength(env, array);
    out->data = malloc(out->length + 1);
    if (out->data == NULL) return 0;
    if (out->length > 0) (*env)->GetByteArrayRegion(env, array, 0, (jsize) out->length, (jbyte *) out->data);
    return 1;
}
static jbyteArray to_java(JNIEnv *env, const unsigned char *data, size_t length) {
    jbyteArray out = (*env)->NewByteArray(env, (jsize) length);
    if (out != NULL) (*env)->SetByteArrayRegion(env, out, 0, (jsize) length, (const jbyte *) data);
    return out;
}

JNI_FN(jboolean, init)(JNIEnv *env, jclass cls) {
    (void) env;
    (void) cls;
    return sodium_init() >= 0;
}

JNI_FN(jstring, version)(JNIEnv *env, jclass cls) {
    (void) cls;
    return (*env)->NewStringUTF(env, sodium_version_string());
}

JNI_FN(jbyteArray, randomBytes)(JNIEnv *env, jclass cls, jint n) {
    (void) cls;
    if (n < 0) return NULL;
    unsigned char *bytes = malloc((size_t) n + 1);
    if (bytes == NULL) return NULL;
    randombytes_buf(bytes, (size_t) n);
    jbyteArray out = to_java(env, bytes, (size_t) n);
    sodium_memzero(bytes, (size_t) n);
    free(bytes);
    return out;
}

// Argon2id, 32-byte output. Null when the parameters are invalid or memory cannot be allocated.
JNI_FN(jbyteArray, deriveKey)(JNIEnv *env, jclass cls, jbyteArray passphrase, jbyteArray salt, jlong ops, jlong mem) {
    (void) cls;
    buffer p = {0}, s = {0};
    unsigned char key[KEY_BYTES];
    jbyteArray out = NULL;
    if (ops > 0 && mem > 0 && acquire(env, passphrase, &p) && acquire(env, salt, &s) &&
        s.length == crypto_pwhash_SALTBYTES &&
        crypto_pwhash(key, sizeof key, (const char *) p.data, p.length, s.data, (unsigned long long) ops, (size_t) mem,
                      crypto_pwhash_ALG_ARGON2ID13) == 0) {
        out = to_java(env, key, sizeof key);
    }
    sodium_memzero(key, sizeof key);
    release(&p);
    release(&s);
    return out;
}

// The state lives in native memory only. 0 means failure.
JNI_FN(jlong, initPush)(JNIEnv *env, jclass cls, jbyteArray key, jbyteArray headerOut) {
    (void) cls;
    buffer k = {0};
    unsigned char header[HEADER_BYTES];
    stream_state *state = malloc(sizeof *state);
    int ok = state != NULL && acquire(env, key, &k) && k.length == KEY_BYTES &&
             (*env)->GetArrayLength(env, headerOut) == HEADER_BYTES &&
             crypto_secretstream_xchacha20poly1305_init_push(state, header, k.data) == 0;
    release(&k);
    if (!ok) {
        free(state);
        return 0;
    }
    (*env)->SetByteArrayRegion(env, headerOut, 0, HEADER_BYTES, (const jbyte *) header);
    return (jlong) (intptr_t) state;
}

JNI_FN(jlong, initPull)(JNIEnv *env, jclass cls, jbyteArray key, jbyteArray header) {
    (void) cls;
    buffer k = {0}, h = {0};
    stream_state *state = malloc(sizeof *state);
    int ok = state != NULL && acquire(env, key, &k) && acquire(env, header, &h) && k.length == KEY_BYTES &&
             h.length == HEADER_BYTES && crypto_secretstream_xchacha20poly1305_init_pull(state, h.data, k.data) == 0;
    release(&k);
    release(&h);
    if (!ok) {
        free(state);
        return 0;
    }
    return (jlong) (intptr_t) state;
}

JNI_FN(jbyteArray, push)(JNIEnv *env, jclass cls, jlong handle, jbyteArray chunk, jbyteArray ad, jboolean final) {
    (void) cls;
    buffer m = {0}, a = {0};
    unsigned char *c = NULL;
    jbyteArray out = NULL;
    if (handle != 0 && acquire(env, chunk, &m) && acquire(env, ad, &a) && (c = malloc(m.length + OVERHEAD)) != NULL) {
        unsigned long long n = 0;
        unsigned char tag = final ? crypto_secretstream_xchacha20poly1305_TAG_FINAL
                                  : crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
        if (crypto_secretstream_xchacha20poly1305_push((stream_state *) (intptr_t) handle, c, &n, m.data, m.length,
                                                       a.data, a.length, tag) == 0)
            out = to_java(env, c, (size_t) n);
    }
    free(c);
    release(&m);
    release(&a);
    return out;
}

// Returns the tag byte followed by the plaintext, or null when authentication fails.
JNI_FN(jbyteArray, pull)(JNIEnv *env, jclass cls, jlong handle, jbyteArray cipher, jbyteArray ad) {
    (void) cls;
    buffer c = {0}, a = {0}, m = {0};
    jbyteArray out = NULL;
    if (handle != 0 && acquire(env, cipher, &c) && acquire(env, ad, &a) && c.length >= OVERHEAD) {
        m.length = c.length - OVERHEAD + 1;
        m.data = malloc(m.length);
        unsigned long long n = 0;
        if (m.data != NULL &&
            crypto_secretstream_xchacha20poly1305_pull((stream_state *) (intptr_t) handle, m.data + 1, &n, m.data,
                                                       c.data, c.length, a.data, a.length) == 0)
            out = to_java(env, m.data, (size_t) n + 1);
    }
    release(&c);
    release(&a);
    release(&m);
    return out;
}

JNI_FN(void, freeState)(JNIEnv *env, jclass cls, jlong handle) {
    (void) env;
    (void) cls;
    if (handle == 0) return;
    sodium_memzero((void *) (intptr_t) handle, sizeof(stream_state));
    free((void *) (intptr_t) handle);
}
