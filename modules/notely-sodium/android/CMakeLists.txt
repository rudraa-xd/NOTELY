cmake_minimum_required(VERSION 3.18)
project(notely_sodium C ASM)

# The official, unmodified libsodium release. The hash is checked on every configure, and the
# .minisig next to it verifies against the project's published key (see modules/notely-sodium/README.md).
set(ARCHIVE "${CMAKE_CURRENT_SOURCE_DIR}/../vendor/libsodium-1.0.22.tar.gz")
file(SHA256 "${ARCHIVE}" ACTUAL_HASH)
if(NOT ACTUAL_HASH STREQUAL "adbdd8f16149e81ac6078a03aca6fc03b592b89ef7b5ed83841c086191be3349")
  message(FATAL_ERROR "The vendored libsodium archive does not match its pinned SHA-256.")
endif()
file(ARCHIVE_EXTRACT INPUT "${ARCHIVE}" DESTINATION "${CMAKE_CURRENT_BINARY_DIR}/src")
set(ROOT "${CMAKE_CURRENT_BINARY_DIR}/src/libsodium-1.0.22")
configure_file("${ROOT}/builds/msvc/version.h" "${ROOT}/src/libsodium/include/sodium/version.h" COPYONLY)

file(GLOB_RECURSE SOURCES "${ROOT}/src/libsodium/*.c" "${ROOT}/src/libsodium/*.S")
add_library(sodium STATIC ${SOURCES})
target_include_directories(sodium
  PUBLIC "${ROOT}/src/libsodium/include"
  PRIVATE "${ROOT}/src/libsodium/include/sodium")

# Exactly what libsodium's own ./configure reports for these ABIs at API 24.
target_compile_definitions(sodium PUBLIC SODIUM_STATIC PRIVATE
  _GNU_SOURCE=1 CONFIGURED=1 NATIVE_LITTLE_ENDIAN=1 TLS=_Thread_local ASM_HIDE_SYMBOL=.hidden
  HAVE_ALLOCA=1 HAVE_ALLOCA_H=1 HAVE_ARC4RANDOM=1 HAVE_ARC4RANDOM_BUF=1 HAVE_ATOMIC_OPS=1
  HAVE_C11_MEMORY_FENCES=1 HAVE_CET_H=1 HAVE_CLOCK_GETTIME=1 HAVE_C_VARARRAYS=1 HAVE_GCC_MEMORY_FENCES=1
  HAVE_GETAUXVAL=1 HAVE_GETPID=1 HAVE_INLINE_ASM=1 HAVE_INTTYPES_H=1 HAVE_MADVISE=1 HAVE_MLOCK=1
  HAVE_MMAP=1 HAVE_MPROTECT=1 HAVE_NANOSLEEP=1 HAVE_POSIX_MEMALIGN=1 HAVE_PTHREAD=1
  HAVE_PTHREAD_PRIO_INHERIT=1 HAVE_RAISE=1 HAVE_STDINT_H=1 HAVE_SYSCONF=1 HAVE_SYS_AUXV_H=1
  HAVE_SYS_MMAN_H=1 HAVE_SYS_PARAM_H=1 HAVE_SYS_RANDOM_H=1 HAVE_THREADS_H=1 HAVE_UNISTD_H=1
  HAVE_WEAK_SYMBOLS=1)
if(ANDROID_ABI STREQUAL "arm64-v8a")
  target_compile_definitions(sodium PRIVATE HAVE_ARMCRYPTO=1 HAVE_TI_MODE=1)
elseif(ANDROID_ABI MATCHES "^x86")
  target_compile_definitions(sodium PRIVATE HAVE_CPUID=1 HAVE_MMINTRIN_H=1 HAVE_EMMINTRIN_H=1
    HAVE_PMMINTRIN_H=1 HAVE_TMMINTRIN_H=1 HAVE_SMMINTRIN_H=1 HAVE_AVXINTRIN_H=1 HAVE_AVX2INTRIN_H=1
    HAVE_AVX512FINTRIN_H=1 HAVE_WMMINTRIN_H=1 HAVE_RDRAND=1)
  if(ANDROID_ABI STREQUAL "x86_64")
    target_compile_definitions(sodium PRIVATE HAVE_TI_MODE=1 HAVE_AMD64_ASM=1 HAVE_AVX_ASM=1)
  endif()
endif()
# -O2 in every build type: an unoptimized Argon2id would make debug builds unusable.
target_compile_options(sodium PRIVATE -O2 -fPIC -fvisibility=hidden -fno-strict-aliasing
  -fno-strict-overflow -fstack-protector -ffunction-sections -fdata-sections -w)
# Line tables only. With full debug info, clang 18 from NDK 27.1 never finishes keccak1600_ref.c for
# armeabi-v7a and takes all memory. The option changes debug info, not machine code.
target_compile_options(sodium PRIVATE -g1)

add_library(notely_sodium SHARED src/main/cpp/notely_sodium.c)
target_compile_options(notely_sodium PRIVATE -O2 -Wall -Wextra -Werror -fvisibility=hidden -fstack-protector-strong)
target_link_libraries(notely_sodium PRIVATE sodium)
target_link_options(notely_sodium PRIVATE -Wl,--gc-sections -Wl,--exclude-libs,ALL -Wl,-z,max-page-size=16384)
