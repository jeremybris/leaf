cmake_minimum_required(VERSION 3.22.1)
project(leafnode)

# The Node runtime (nodejs-mobile): its library is in app/libnode/bin/<abi>, its headers in app/libnode/include/node (android/prepare.cjs puts them there).
set(LIBNODE_DIR ${CMAKE_SOURCE_DIR}/../../../libnode)
add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES IMPORTED_LOCATION ${LIBNODE_DIR}/bin/${ANDROID_ABI}/libnode.so)

add_library(leafnode SHARED native-lib.cpp)
target_include_directories(leafnode PRIVATE ${LIBNODE_DIR}/include/node)
target_link_libraries(leafnode node log)
