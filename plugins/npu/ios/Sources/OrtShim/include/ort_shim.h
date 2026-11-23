// A small C face on ONNX Runtime's C API for NPUPlugin.swift: open a model (Core ML on the Neural Engine,
// or the CPU), list its outputs, run one float input called "input". ONNX Runtime's own Swift package
// (which had an Objective-C API) is gone from GitHub, so the plugin uses the official C library from
// Microsoft's NuGet package instead (scripts/onnx-ios.mjs fetches it).
#ifndef GS_ORT_SHIM_H
#define GS_ORT_SHIM_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct GSOrtSession GSOrtSession;

/// Opens a model. coreml: 1 = Core ML (Neural Engine and CPU, as an ML Program, compiled once into
/// cacheDir when it isn't empty), 0 = ONNX Runtime on the CPU with `threads` threads (0 = its choice).
/// NULL on failure, with the reason in err.
GSOrtSession *gs_ort_open(const char *modelPath, int coreml, const char *cacheDir, int threads, char *err, size_t errLen);

size_t gs_ort_output_count(const GSOrtSession *s);
/// The output's name; owned by the session.
const char *gs_ort_output_name(const GSOrtSession *s, size_t i);

/// Runs the model on one float32 tensor named "input". For each of the n outputs named, outs[i] gets a
/// malloc'd copy of its bytes (free it with gs_ort_free) and lens[i] its length in bytes.
/// 0 on success; on failure nothing needs freeing and err has the reason.
int gs_ort_run(GSOrtSession *s, const float *data, size_t count, const int64_t *shape, size_t rank,
               const char *const *names, size_t n, void **outs, size_t *lens, char *err, size_t errLen);

void gs_ort_free(void *p);
void gs_ort_close(GSOrtSession *s);

#ifdef __cplusplus
}
#endif

#endif
