cmake_minimum_required(VERSION 3.16)
project(stealth LANGUAGES CXX)

# Node.js addon using node-addon-api (napi)
list(APPEND CMAKE_MODULE_PATH "${CMAKE_SOURCE_DIR}/../FindNAPI.cmake")
find_package(NAPI REQUIRED)

# Set C++ standard (required for node-addon-api v7+)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Windows-specific libraries - use system library names directly
if(WIN32)
  set(PLATFORM_LIBS user32 dwmapi kernel32)
endif()

# Include directories
include_directories(${NAPI_INCLUDE_DIRS})
include_directories(${CMAKE_SOURCE_DIR}/../../node_modules/node-addon-api)

# Source files
set(SOURCES
  stealth.cpp
)

# ---------------------------------------------------------------------------
# Windows: delay-load node.exe.
#
# node.lib makes the addon import symbols from "node.exe". That works when the
# host process is literally node.exe, but Electron's host binary is
# electron.exe / SystemHost.exe, so the loader cannot resolve the import and
# the whole process dies on require().
#
# The official Node delay-load hook intercepts the load of node.exe and returns
# a handle to the current process image instead. This is what node-gyp and
# cmake-js do for every addon they build.
# ---------------------------------------------------------------------------
if(WIN32)
  set(NODE_DELAY_HOOK "${CMAKE_SOURCE_DIR}/../../node_modules/cmake-js/lib/cpp/win_delay_load_hook.cc")
  if(EXISTS "${NODE_DELAY_HOOK}")
    list(APPEND SOURCES "${NODE_DELAY_HOOK}")
    set(STEALTH_DELAY_LOAD ON)
  else()
    message(WARNING "win_delay_load_hook.cc not found - addon will hard-link node.exe")
  endif()
endif()

# Create the addon
add_library(stealth MODULE ${SOURCES})
target_link_libraries(stealth PRIVATE ${NAPI_LIBRARIES} ${PLATFORM_LIBS})

if(WIN32 AND STEALTH_DELAY_LOAD)
  target_link_libraries(stealth PRIVATE delayimp)
  target_link_options(stealth PRIVATE "/DELAYLOAD:node.exe")
endif()

# Set output name and properties
set_target_properties(stealth PROPERTIES
  PREFIX ""
  SUFFIX ".node"
  OUTPUT_NAME "stealth"
)

# Install
install(TARGETS stealth DESTINATION ${CMAKE_INSTALL_PREFIX}/native)
