// See include/ort_shim.h.
#include "ort_shim.h"

#include <onnxruntime/onnxruntime_c_api.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct GSOrtSession {
    OrtSession *session;
    size_t outputs;
    char **names;
};

static const OrtApi *api(void) {
    static const OrtApi *a;
    if (!a) a = OrtGetApiBase()->GetApi(ORT_API_VERSION);
    return a;
}

// One environment for every model, made on first use.
static OrtEnv *env;
static pthread_mutex_t envLock = PTHREAD_MUTEX_INITIALIZER;

// Takes the status: 1 (and the message in err) if it was an error.
static int failed(OrtStatus *st, char *err, size_t errLen) {
    if (!st) return 0;
    if (err && errLen) snprintf(err, errLen, "%s", api()->GetErrorMessage(st));
    api()->ReleaseStatus(st);
    return 1;
}

static void say(char *err, size_t errLen, const char *msg) {
    if (err && errLen) snprintf(err, errLen, "%s", msg);
}

GSOrtSession *gs_ort_open(const char *modelPath, int coreml, const char *cacheDir, int threads, char *err, size_t errLen) {
    const OrtApi *o = api();
    if (!o) { say(err, errLen, "this ONNX Runtime does not have the API version the app was built with"); return NULL; }
    pthread_mutex_lock(&envLock);
    int bad = !env && failed(o->CreateEnv(ORT_LOGGING_LEVEL_WARNING, "gamescroll-npu", &env), err, errLen);
    pthread_mutex_unlock(&envLock);
    if (bad) return NULL;

    OrtSessionOptions *opts = NULL;
    if (failed(o->CreateSessionOptions(&opts), err, errLen)) return NULL;
    OrtSession *session = NULL;
    if (coreml) {
        const char *keys[4] = { "MLComputeUnits", "ModelFormat", "RequireStaticInputShapes", "ModelCacheDirectory" };
        const char *vals[4] = { "CPUAndNeuralEngine", "MLProgram", "1", cacheDir };
        size_t n = (cacheDir && *cacheDir) ? 4 : 3;
        if (failed(o->SessionOptionsAppendExecutionProvider(opts, "CoreML", keys, vals, n), err, errLen)) goto done;
    } else if (threads > 0) {
        if (failed(o->SetIntraOpNumThreads(opts, threads), err, errLen)) goto done;
    }
    if (failed(o->CreateSession(env, modelPath, opts, &session), err, errLen)) session = NULL;
done:
    o->ReleaseSessionOptions(opts);
    if (!session) return NULL;

    GSOrtSession *s = calloc(1, sizeof *s);
    if (!s) { o->ReleaseSession(session); say(err, errLen, "out of memory"); return NULL; }
    s->session = session;
    OrtAllocator *alloc = NULL;
    if (failed(o->GetAllocatorWithDefaultOptions(&alloc), err, errLen) ||
        failed(o->SessionGetOutputCount(session, &s->outputs), err, errLen)) { gs_ort_close(s); return NULL; }
    s->names = calloc(s->outputs ? s->outputs : 1, sizeof(char *));
    if (!s->names) { gs_ort_close(s); say(err, errLen, "out of memory"); return NULL; }
    for (size_t i = 0; i < s->outputs; i++) {
        char *name = NULL;
        if (failed(o->SessionGetOutputName(session, i, alloc, &name), err, errLen)) { gs_ort_close(s); return NULL; }
        size_t len = strlen(name) + 1;
        s->names[i] = malloc(len);
        if (s->names[i]) memcpy(s->names[i], name, len);
        failed(o->AllocatorFree(alloc, name), NULL, 0);
        if (!s->names[i]) { gs_ort_close(s); say(err, errLen, "out of memory"); return NULL; }
    }
    return s;
}

size_t gs_ort_output_count(const GSOrtSession *s) { return s ? s->outputs : 0; }

const char *gs_ort_output_name(const GSOrtSession *s, size_t i) {
    return (s && i < s->outputs) ? s->names[i] : NULL;
}

static size_t elementSize(ONNXTensorElementDataType t) {
    switch (t) {
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT: case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32: case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT32: return 4;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_DOUBLE: case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64: case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT64: return 8;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16: case ONNX_TENSOR_ELEMENT_DATA_TYPE_BFLOAT16:
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT16: case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT16: return 2;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT8: case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT8: case ONNX_TENSOR_ELEMENT_DATA_TYPE_BOOL: return 1;
        default: return 0;
    }
}

int gs_ort_run(GSOrtSession *s, const float *data, size_t count, const int64_t *shape, size_t rank,
               const char *const *names, size_t n, void **outs, size_t *lens, char *err, size_t errLen) {
    const OrtApi *o = api();
    if (!s || !o) { say(err, errLen, "no session"); return 1; }
    for (size_t i = 0; i < n; i++) { outs[i] = NULL; lens[i] = 0; }

    OrtMemoryInfo *mem = NULL;
    OrtValue *input = NULL;
    OrtValue **values = calloc(n ? n : 1, sizeof(OrtValue *));
    int rc = 1;
    if (!values) { say(err, errLen, "out of memory"); return 1; }
    if (failed(o->CreateCpuMemoryInfo(OrtArenaAllocator, OrtMemTypeDefault, &mem), err, errLen)) goto done;
    // ONNX Runtime reads the input in place and does not change it.
    if (failed(o->CreateTensorWithDataAsOrtValue(mem, (void *)data, count * sizeof(float), shape, rank,
                                                 ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT, &input), err, errLen)) goto done;
    const char *inName = "input";
    const OrtValue *ins[1] = { input };
    if (failed(o->Run(s->session, NULL, &inName, ins, 1, names, n, values), err, errLen)) goto done;

    for (size_t i = 0; i < n; i++) {
        OrtTensorTypeAndShapeInfo *info = NULL;
        size_t elems = 0;
        ONNXTensorElementDataType type = ONNX_TENSOR_ELEMENT_DATA_TYPE_UNDEFINED;
        void *p = NULL;
        if (failed(o->GetTensorTypeAndShape(values[i], &info), err, errLen)) goto done;
        int bad = failed(o->GetTensorShapeElementCount(info, &elems), err, errLen) ||
                  failed(o->GetTensorElementType(info, &type), err, errLen);
        o->ReleaseTensorTypeAndShapeInfo(info);
        if (bad) goto done;
        size_t size = elementSize(type);
        if (!size) { say(err, errLen, "an output is not a number tensor"); goto done; }
        if (failed(o->GetTensorMutableData(values[i], &p), err, errLen)) goto done;
        lens[i] = elems * size;
        outs[i] = malloc(lens[i] ? lens[i] : 1);
        if (!outs[i]) { say(err, errLen, "out of memory"); goto done; }
        memcpy(outs[i], p, lens[i]);
    }
    rc = 0;
done:
    if (rc) for (size_t i = 0; i < n; i++) { free(outs[i]); outs[i] = NULL; lens[i] = 0; }
    for (size_t i = 0; i < n; i++) if (values[i]) o->ReleaseValue(values[i]);
    free(values);
    if (input) o->ReleaseValue(input);
    if (mem) o->ReleaseMemoryInfo(mem);
    return rc;
}

void gs_ort_free(void *p) { free(p); }

void gs_ort_close(GSOrtSession *s) {
    if (!s) return;
    if (s->names) for (size_t i = 0; i < s->outputs; i++) free(s->names[i]);
    free(s->names);
    if (s->session) api()->ReleaseSession(s->session);
    free(s);
}
