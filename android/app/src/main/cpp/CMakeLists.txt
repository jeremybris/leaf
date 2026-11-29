cmake_minimum_required(VERSION 3.22.1)
project(leafnode)

# The Node runtime (nodejs-mobile): its library is in app/libnode/bin/<abi>, its headers in app/libnode/include/node (android/prepare.cjs puts them there).
set(LIBNODE_DIR ${CMAKE_SOURCE_DIR}/../../../libnode)
add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES IMPORTED_LOCATION ${LIBNODE_DIR}/bin/${ANDROID_ABI}/libnode.so)

add_library(leafnode SHARED native-lib.cpp)
target_include_directories(leafnode PRIVATE ${LIBNODE_DIR}/include/node)
target_link_libraries(leafnode node log)

# The local language model (summaries): llama.cpp, built from its source when the build is told where it is (-DLEAF_LLAMA_DIR, which Gradle
# takes from the environment variable LEAF_LLAMA_CPP; see android/README.md). Without it the app is built without summaries by the model.
if(LEAF_LLAMA_DIR AND EXISTS "${LEAF_LLAMA_DIR}/CMakeLists.txt")
  add_compile_options(-O3 -DNDEBUG)   # (also in a build made for testing: unoptimized, the model writes a word a minute)
  set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
  foreach(off LLAMA_BUILD_COMMON LLAMA_BUILD_TESTS LLAMA_BUILD_TOOLS LLAMA_BUILD_EXAMPLES LLAMA_BUILD_SERVER LLAMA_BUILD_APP LLAMA_OPENSSL GGML_NATIVE GGML_OPENMP GGML_CCACHE)
    set(${off} OFF CACHE BOOL "" FORCE)
  endforeach()
  if(ANDROID_ABI STREQUAL "x86_64")   # (the emulator: only what every x86_64 Android has)
    foreach(off GGML_AVX GGML_AVX2 GGML_FMA GGML_F16C GGML_BMI2)
      set(${off} OFF CACHE BOOL "" FORCE)
    endforeach()
  endif()
  add_subdirectory("${LEAF_LLAMA_DIR}" llama EXCLUDE_FROM_ALL)
  add_library(leafllm SHARED llm-bridge.cpp)
  target_link_libraries(leafllm llama log)
endif()
