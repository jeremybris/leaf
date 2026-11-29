package io.github.jeremybris.leaf;

/**
 * The local language model (summaries): llama.cpp, built into the app as libleafllm.so (src/main/cpp/llm-bridge.cpp). An app built without
 * llama.cpp's source has no such library: then available() is false and Leaf says that summaries by the model are not in this build.
 */
final class LlamaBridge {
    interface Sink { boolean piece(byte[] bytes); }

    private static Boolean loaded = null;

    static synchronized boolean available() {
        if (loaded == null) { try { System.loadLibrary("leafllm"); loaded = true; } catch (Throwable error) { loaded = false; } }
        return loaded;
    }

    static native long load(String path);
    static native void free(long model);
    static native String generate(long model, byte[] system, byte[] user, int contextSize, int maxTokens, float temperature, int threads, Sink sink);

    private LlamaBridge() { }
}
