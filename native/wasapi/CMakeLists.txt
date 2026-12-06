cmake_minimum_required(VERSION 3.16)
project(wasapi LANGUAGES CXX)

# Node.js addon using node-addon-api (napi)
list(APPEND CMAKE_MODULE_PATH "${CMAKE_SOURCE_DIR}/../FindNAPI.cmake")
find_package(NAPI REQUIRED)

# Set C++ standard (required for node-addon-api v7+)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Windows-specific libraries - use system library names directly
if(WIN32)
  set(PLATFORM_LIBS user32 ole32 mmdevapi avrt)
endif()

# Include directories
include_directories(${NAPI_INCLUDE_DIRS})
include_directories(${CMAKE_SOURCE_DIR}/../../node_modules/node-addon-api)

# Source files
set(SOURCES
  wasapi.cpp
)

# ---------------------------------------------------------------------------
# Windows: delay-load node.exe (see native/stealth/CMakeLists.txt for details).
# Without this the addon hard-links node.exe and cannot be loaded by Electron.
# ---------------------------------------------------------------------------
if(WIN32)
  set(NODE_DELAY_HOOK "${CMAKE_SOURCE_DIR}/../../node_modules/cmake-js/lib/cpp/win_delay_load_hook.cc")
  if(EXISTS "${NODE_DELAY_HOOK}")
    list(APPEND SOURCES "${NODE_DELAY_HOOK}")
    set(WASAPI_DELAY_LOAD ON)
  else()
    message(WARNING "win_delay_load_hook.cc not found - addon will hard-link node.exe")
  endif()
endif()

# Create the addon
add_library(wasapi MODULE ${SOURCES})
target_link_libraries(wasapi PRIVATE ${NAPI_LIBRARIES} ${PLATFORM_LIBS})

if(WIN32 AND WASAPI_DELAY_LOAD)
  target_link_libraries(wasapi PRIVATE delayimp)
  target_link_options(wasapi PRIVATE "/DELAYLOAD:node.exe")
endif()

# Set output name and properties
set_target_properties(wasapi PROPERTIES
  PREFIX ""
  SUFFIX ".node"
  OUTPUT_NAME "wasapi"
)

# Install
install(TARGETS wasapi DESTINATION ${CMAKE_INSTALL_PREFIX}/native)
