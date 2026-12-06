# FindNAPI.cmake - CMake module to find Node-API (NAPI) headers and libraries
# This works with cmake-js which provides node headers and libs

# Set NAPI_ROOT to cmake-js's node headers directory
if(CMAKE_JS_INC)
  # CMAKE_JS_INC is like .../include/node, so root is two levels up
  get_filename_component(NAPI_ROOT "${CMAKE_JS_INC}/../.." ABSOLUTE)
elseif(NODE_RUNTIMEVERSION)
  # Try to find cmake-js cache
  set(NAPI_ROOT "${CMAKE_CURRENT_BINARY_DIR}/.cmake-js/node-x64/v${NODE_RUNTIMEVERSION}")
endif()

# If NAPI_ROOT is not set, try to find it relative to CMAKE_JS_INC
if(NOT NAPI_ROOT AND CMAKE_JS_INC)
  get_filename_component(NAPI_ROOT "${CMAKE_JS_INC}/../.." ABSOLUTE)
endif()

message(STATUS "NAPI_ROOT: ${NAPI_ROOT}")

# Find include directory - node_api.h is in include/node/
find_path(NAPI_INCLUDE_DIR
  NAMES node_api.h
  PATHS ${NAPI_ROOT}/include/node ${NAPI_ROOT}/include
  NO_DEFAULT_PATH
)

# Find library
find_library(NAPI_LIBRARY
  NAMES node
  PATHS ${NAPI_ROOT}/x64 ${NAPI_ROOT}/win-x64
  NO_DEFAULT_PATH
)

message(STATUS "NAPI_INCLUDE_DIR: ${NAPI_INCLUDE_DIR}")
message(STATUS "NAPI_LIBRARY: ${NAPI_LIBRARY}")

# Handle QUIETLY and REQUIRED arguments
include(FindPackageHandleStandardArgs)
find_package_handle_standard_args(NAPI
  REQUIRED_VARS NAPI_INCLUDE_DIR NAPI_LIBRARY
)

if(NAPI_FOUND)
  set(NAPI_INCLUDE_DIRS ${NAPI_INCLUDE_DIR})
  set(NAPI_LIBRARIES ${NAPI_LIBRARY})
  set(NAPI_DEFINITIONS "")
  message(STATUS "Found NAPI: ${NAPI_INCLUDE_DIRS}")
endif()

mark_as_advanced(NAPI_INCLUDE_DIR NAPI_LIBRARY)