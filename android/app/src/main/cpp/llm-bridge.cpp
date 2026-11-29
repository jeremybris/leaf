// The local language model on Android (summaries): llama.cpp, called from LlamaBridge.java. On Windows this is node-llama-cpp, which has no
// Android build; here the same llama.cpp is built into the app (see CMakeLists.txt) and this file is all of it that Leaf needs: load a GGUF
// model, and write an answer to a system prompt and a prompt, piece by piece, on the processor.
#include <jni.h>
#include <string>
#include <vector>
#include <algorithm>
#include <android/log.h>
#include "llama.h"

static const char *TAG = "LeafLlama";

static void log_quietly(enum ggml_log_level level, const char *text, void *) {
  if (level == GGML_LOG_LEVEL_ERROR) __android_log_print(ANDROID_LOG_WARN, TAG, "%s", text);
}

static std::string bytes_of(JNIEnv *env, jbyteArray array) {
  if (!array) return std::string();
  jsize length = env->GetArrayLength(array);
  std::string out(static_cast<size_t>(length), '\0');
  if (length > 0) env->GetByteArrayRegion(array, 0, length, reinterpret_cast<jbyte *>(&out[0]));
  return out;
}

// The prompt as the model was trained to be asked (its own chat template; ChatML when it names none or one llama.cpp does not know).
static std::string as_chat(const llama_model *model, const std::string &system, const std::string &user) {
  std::vector<llama_chat_message> messages;
  if (!system.empty()) messages.push_back({"system", system.c_str()});
  messages.push_back({"user", user.c_str()});
  const char *own = llama_model_chat_template(model, nullptr);
  for (const char *tmpl : {own, "chatml"}) {
    if (!tmpl) continue;
    std::vector<char> buffer(system.size() + user.size() + 2048);
    int32_t size = llama_chat_apply_template(tmpl, messages.data(), messages.size(), true, buffer.data(), static_cast<int32_t>(buffer.size()));
    if (size > static_cast<int32_t>(buffer.size())) { buffer.resize(static_cast<size_t>(size) + 1); size = llama_chat_apply_template(tmpl, messages.data(), messages.size(), true, buffer.data(), static_cast<int32_t>(buffer.size())); }
    if (size > 0) return std::string(buffer.data(), static_cast<size_t>(size));
  }
  return "<|im_start|>system\n" + system + "<|im_end|>\n<|im_start|>user\n" + user + "<|im_end|>\n<|im_start|>assistant\n";
}

// A piece of the prompt as tokens, added to `out`. `special`: the template's own marks (<|im_start|> and the like) are read as marks; in the
// text of a book they are read as plain letters, so that a book that prints such a mark cannot end the prompt or start a turn of its own.
static bool add_tokens(const llama_vocab *vocab, const std::string &text, bool first, bool special, std::vector<llama_token> &out) {
  if (text.empty()) return true;
  int32_t count = -llama_tokenize(vocab, text.data(), static_cast<int32_t>(text.size()), nullptr, 0, first, special);
  if (count < 0) return false;
  if (count == 0) return true;
  const size_t at = out.size();
  out.resize(at + static_cast<size_t>(count));
  return llama_tokenize(vocab, text.data(), static_cast<int32_t>(text.size()), out.data() + at, count, first, special) >= 0;
}

// The whole prompt as tokens: the template around the system prompt and the text, each of those two read as plain text.
static bool prompt_tokens(const llama_vocab *vocab, const std::string &prompt, const std::string &system, const std::string &user, std::vector<llama_token> &out) {
  const size_t user_at = user.empty() ? std::string::npos : prompt.rfind(user);
  if (user_at == std::string::npos) return add_tokens(vocab, prompt, true, true, out);   // (a template that changed the text: as one piece)
  size_t system_at = system.empty() ? std::string::npos : prompt.find(system);
  if (system_at != std::string::npos && system_at + system.size() > user_at) system_at = std::string::npos;
  bool ok = true, first = true;
  auto piece = [&](size_t from, size_t to, bool special) { if (ok && to > from) { ok = add_tokens(vocab, prompt.substr(from, to - from), first, special, out); first = false; } };
  if (system_at != std::string::npos) { piece(0, system_at, true); piece(system_at, system_at + system.size(), false); piece(system_at + system.size(), user_at, true); }
  else piece(0, user_at, true);
  piece(user_at, user_at + user.size(), false);
  piece(user_at + user.size(), prompt.size(), true);
  return ok;
}

extern "C" JNIEXPORT jlong JNICALL
Java_io_github_jeremybris_leaf_LlamaBridge_load(JNIEnv *env, jclass, jstring path) {
  static bool started = false;
  if (!started) { llama_log_set(log_quietly, nullptr); llama_backend_init(); started = true; }
  llama_model_params params = llama_model_default_params();
  params.n_gpu_layers = 0;   // (the processor: the app is built without a graphics backend)
  const char *file = env->GetStringUTFChars(path, nullptr);
  llama_model *model = llama_model_load_from_file(file, params);
  env->ReleaseStringUTFChars(path, file);
  return reinterpret_cast<jlong>(model);
}

extern "C" JNIEXPORT void JNICALL
Java_io_github_jeremybris_leaf_LlamaBridge_free(JNIEnv *, jclass, jlong handle) {
  if (handle) llama_model_free(reinterpret_cast<llama_model *>(handle));
}

// Writes the answer. Every piece of it goes to sink.piece(bytes) as it is made (UTF-8, a letter may be split over two pieces); an empty piece is
// sent while the prompt is still being read, so that the other side can stop the work then too. sink.piece answers false to stop.
// Answers null when it went well (stopped counts), or what went wrong.
extern "C" JNIEXPORT jstring JNICALL
Java_io_github_jeremybris_leaf_LlamaBridge_generate(JNIEnv *env, jclass, jlong handle, jbyteArray systemBytes, jbyteArray userBytes, jint contextSize, jint maxTokens, jfloat temperature, jint threads, jobject sink) {
  llama_model *model = reinterpret_cast<llama_model *>(handle);
  if (!model) return env->NewStringUTF("The language model is not loaded.");
  jmethodID pieceMethod = env->GetMethodID(env->GetObjectClass(sink), "piece", "([B)Z");
  if (!pieceMethod) return env->NewStringUTF("The app's own part of the language model is missing.");
  auto send = [&](const char *data, size_t length) -> bool {
    jbyteArray array = env->NewByteArray(static_cast<jsize>(length));
    if (!array) return false;
    if (length) env->SetByteArrayRegion(array, 0, static_cast<jsize>(length), reinterpret_cast<const jbyte *>(data));
    jboolean more = env->CallBooleanMethod(sink, pieceMethod, array);
    env->DeleteLocalRef(array);
    if (env->ExceptionCheck()) { env->ExceptionClear(); return false; }
    return more == JNI_TRUE;
  };

  const llama_vocab *vocab = llama_model_get_vocab(model);
  const std::string system = bytes_of(env, systemBytes), user = bytes_of(env, userBytes), prompt = as_chat(model, system, user);
  std::vector<llama_token> tokens;
  if (!prompt_tokens(vocab, prompt, system, user, tokens) || tokens.empty()) return env->NewStringUTF("The text could not be read by the language model.");
  const int32_t count = static_cast<int32_t>(tokens.size());

  const int32_t limit = std::max<int32_t>(1, maxTokens);
  llama_context_params params = llama_context_default_params();
  params.n_ctx = static_cast<uint32_t>(std::max<int32_t>(contextSize, count + limit + 16));   // (room for the prompt and the answer, when the text turned out longer than it was counted)
  if (params.n_ctx > 16384) return env->NewStringUTF("The text is too long for the language model.");
  params.n_batch = 256;
  params.n_threads = std::max<int32_t>(1, threads);
  params.n_threads_batch = std::max<int32_t>(1, threads);
  params.no_perf = true;
  llama_context *context = llama_init_from_model(model, params);
  if (!context) return env->NewStringUTF("There is not enough memory for the language model.");
  llama_sampler *sampler = llama_sampler_chain_init(llama_sampler_chain_default_params());
  llama_sampler_chain_add(sampler, llama_sampler_init_top_k(40));
  llama_sampler_chain_add(sampler, llama_sampler_init_top_p(0.95f, 1));
  llama_sampler_chain_add(sampler, llama_sampler_init_temp(temperature > 0 ? temperature : 0.2f));
  llama_sampler_chain_add(sampler, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));

  const char *problem = nullptr;
  bool going = true;
  for (int32_t at = 0; going && at < count; at += static_cast<int32_t>(params.n_batch)) {   // the prompt, read
    const int32_t size = std::min<int32_t>(static_cast<int32_t>(params.n_batch), count - at);
    if (llama_decode(context, llama_batch_get_one(tokens.data() + at, size)) != 0) { problem = "The language model could not read the text."; going = false; break; }
    going = send("", 0);
  }
  char piece[256];
  for (int32_t written = 0; going && written < limit; written++) {   // the answer, written
    llama_token token = llama_sampler_sample(sampler, context, -1);
    if (llama_vocab_is_eog(vocab, token)) break;
    int32_t size = llama_token_to_piece(vocab, token, piece, sizeof piece, 0, false);
    if (size > 0 && !send(piece, static_cast<size_t>(size))) break;
    if (llama_decode(context, llama_batch_get_one(&token, 1)) != 0) { problem = "The language model stopped while writing."; break; }
  }
  llama_sampler_free(sampler);
  llama_free(context);
  return problem ? env->NewStringUTF(problem) : nullptr;
}
