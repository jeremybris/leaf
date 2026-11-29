// Starts the Node runtime inside the app (once per process) with the arguments the app hands over, and passes what Node prints to Android's log.
#include <jni.h>
#include <string>
#include <cstdlib>
#include <cstring>
#include <unistd.h>
#include <pthread.h>
#include <android/log.h>
#include "node.h"

static int pipe_stdout[2];
static int pipe_stderr[2];
static pthread_t thread_stdout;
static pthread_t thread_stderr;
static const char *TAG = "LeafNode";

static void *read_pipe(void *arg) {
  int *fds = static_cast<int *>(arg);
  int priority = fds == pipe_stderr ? ANDROID_LOG_WARN : ANDROID_LOG_INFO;
  char buffer[2048];
  ssize_t count;
  while ((count = read(fds[0], buffer, sizeof buffer - 1)) > 0) {
    if (buffer[count - 1] == '\n') --count;
    buffer[count] = 0;
    __android_log_write(priority, TAG, buffer);
  }
  return nullptr;
}

static void redirect_output() {
  setvbuf(stdout, nullptr, _IONBF, 0);
  pipe(pipe_stdout);
  dup2(pipe_stdout[1], STDOUT_FILENO);
  setvbuf(stderr, nullptr, _IONBF, 0);
  pipe(pipe_stderr);
  dup2(pipe_stderr[1], STDERR_FILENO);
  if (pthread_create(&thread_stdout, nullptr, read_pipe, pipe_stdout) == 0) pthread_detach(thread_stdout);
  if (pthread_create(&thread_stderr, nullptr, read_pipe, pipe_stderr) == 0) pthread_detach(thread_stderr);
}

extern "C" JNIEXPORT jint JNICALL
Java_io_github_jeremybris_leaf_MainActivity_startNodeWithArguments(JNIEnv *env, jobject /* this */, jobjectArray arguments) {
  jsize argument_count = env->GetArrayLength(arguments);
  // libuv wants the arguments in one block of memory, one after another.
  size_t size = 0;
  for (jsize i = 0; i < argument_count; i++) {
    jstring item = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
    const char *text = env->GetStringUTFChars(item, nullptr);
    size += strlen(text) + 1;
    env->ReleaseStringUTFChars(item, text);
  }
  char *block = static_cast<char *>(calloc(size, sizeof(char)));
  char **argv = static_cast<char **>(calloc(argument_count + 1, sizeof(char *)));
  char *at = block;
  for (jsize i = 0; i < argument_count; i++) {
    jstring item = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
    const char *text = env->GetStringUTFChars(item, nullptr);
    strcpy(at, text);
    argv[i] = at;
    at += strlen(text) + 1;
    env->ReleaseStringUTFChars(item, text);
  }
  redirect_output();
  return jint(node::Start(argument_count, argv));
}
