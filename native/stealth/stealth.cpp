#include <windows.h>
#include <dwmapi.h>
#include <napi.h>

#pragma comment(lib, "dwmapi.lib")
#pragma comment(lib, "user32.lib")

// Undefine Windows max/min macros
#undef max
#undef min

namespace stealth {

// Use Windows SDK definitions directly (already defined in winuser.h)
// WDA_EXCLUDEFROMCAPTURE = 0x00000011
// DWMWA_CLOAK = 14
// GWL_EXSTYLE = -20
// WS_EX_* styles
// LWA_ALPHA = 0x00000002

Napi::Value SetWindowCaptureExclusion(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Expected 2 arguments: hwnd (number/bigint), exclude (boolean)").ThrowAsJavaScriptException();
    return env.Null();
  }

  HWND hwnd = nullptr;
  if (info[0].IsBigInt()) {
    bool lossless;
    hwnd = reinterpret_cast<HWND>(info[0].As<Napi::BigInt>().Int64Value(&lossless));
  } else if (info[0].IsNumber()) {
    hwnd = reinterpret_cast<HWND>(static_cast<intptr_t>(info[0].As<Napi::Number>().Int64Value()));
  } else {
    Napi::TypeError::New(env, "First argument must be a BigInt or Number (HWND)").ThrowAsJavaScriptException();
    return env.Null();
  }

  bool exclude = info[1].As<Napi::Boolean>().Value();

  DWORD affinity = exclude ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE;
  BOOL result = SetWindowDisplayAffinity(hwnd, affinity);

  return Napi::Boolean::New(env, result != FALSE);
}

Napi::Value SetDWMExclusion(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Expected 2 arguments: hwnd (number/bigint), cloak (boolean)").ThrowAsJavaScriptException();
    return env.Null();
  }

  HWND hwnd = nullptr;
  if (info[0].IsBigInt()) {
    bool lossless;
    hwnd = reinterpret_cast<HWND>(info[0].As<Napi::BigInt>().Int64Value(&lossless));
  } else if (info[0].IsNumber()) {
    hwnd = reinterpret_cast<HWND>(static_cast<intptr_t>(info[0].As<Napi::Number>().Int64Value()));
  } else {
    Napi::TypeError::New(env, "First argument must be a BigInt or Number (HWND)").ThrowAsJavaScriptException();
    return env.Null();
  }

  bool cloak = info[1].As<Napi::Boolean>().Value();

  int value = cloak ? 1 : 0;
  HRESULT result = DwmSetWindowAttribute(hwnd, DWMWA_CLOAK, &value, sizeof(value));

  return Napi::Boolean::New(env, SUCCEEDED(result));
}

Napi::Value SetWindowExStyle(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Expected 2 arguments: hwnd (number/bigint), applyStealth (boolean)").ThrowAsJavaScriptException();
    return env.Null();
  }

  HWND hwnd = nullptr;
  if (info[0].IsBigInt()) {
    bool lossless;
    hwnd = reinterpret_cast<HWND>(info[0].As<Napi::BigInt>().Int64Value(&lossless));
  } else if (info[0].IsNumber()) {
    hwnd = reinterpret_cast<HWND>(static_cast<intptr_t>(info[0].As<Napi::Number>().Int64Value()));
  } else {
    Napi::TypeError::New(env, "First argument must be a BigInt or Number (HWND)").ThrowAsJavaScriptException();
    return env.Null();
  }

  bool applyStealth = info[1].As<Napi::Boolean>().Value();

  LONG_PTR exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE);
  LONG_PTR newStyle = exStyle;

  if (applyStealth) {
    newStyle |= WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TRANSPARENT;
  } else {
    newStyle &= ~(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TRANSPARENT);
  }

  SetWindowLongPtr(hwnd, GWL_EXSTYLE, newStyle);

  // If enabling stealth, also set layered window attributes for click-through
  if (applyStealth) {
    SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
  }

  return Napi::Boolean::New(env, true);
}

Napi::Value SetClickThrough(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Expected 2 arguments: hwnd (number/bigint), enable (boolean)").ThrowAsJavaScriptException();
    return env.Null();
  }

  HWND hwnd = nullptr;
  if (info[0].IsBigInt()) {
    bool lossless;
    hwnd = reinterpret_cast<HWND>(info[0].As<Napi::BigInt>().Int64Value(&lossless));
  } else if (info[0].IsNumber()) {
    hwnd = reinterpret_cast<HWND>(static_cast<intptr_t>(info[0].As<Napi::Number>().Int64Value()));
  } else {
    Napi::TypeError::New(env, "First argument must be a BigInt or Number (HWND)").ThrowAsJavaScriptException();
    return env.Null();
  }

  bool enable = info[1].As<Napi::Boolean>().Value();

  LONG_PTR exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE);

  if (enable) {
    // Add WS_EX_LAYERED and WS_EX_TRANSPARENT for click-through
    SetWindowLongPtr(hwnd, GWL_EXSTYLE, exStyle | WS_EX_LAYERED | WS_EX_TRANSPARENT);
    SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
  } else {
    // Remove WS_EX_TRANSPARENT
    SetWindowLongPtr(hwnd, GWL_EXSTYLE, exStyle & ~WS_EX_TRANSPARENT);
  }

  return Napi::Boolean::New(env, true);
}

Napi::Value SetWindowOpacity(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2) {
    Napi::TypeError::New(env, "Expected 2 arguments: hwnd (number/bigint), opacity (number 0-1)").ThrowAsJavaScriptException();
    return env.Null();
  }

  HWND hwnd = nullptr;
  if (info[0].IsBigInt()) {
    bool lossless;
    hwnd = reinterpret_cast<HWND>(info[0].As<Napi::BigInt>().Int64Value(&lossless));
  } else if (info[0].IsNumber()) {
    hwnd = reinterpret_cast<HWND>(static_cast<intptr_t>(info[0].As<Napi::Number>().Int64Value()));
  } else {
    Napi::TypeError::New(env, "First argument must be a BigInt or Number (HWND)").ThrowAsJavaScriptException();
    return env.Null();
  }

  double opacity = info[1].As<Napi::Number>().DoubleValue();
  opacity = std::max(0.0, std::min(1.0, opacity));
  BYTE alpha = static_cast<BYTE>(opacity * 255);

  LONG_PTR exStyle = GetWindowLongPtr(hwnd, GWL_EXSTYLE);
  SetWindowLongPtr(hwnd, GWL_EXSTYLE, exStyle | WS_EX_LAYERED);
  SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA);

  return Napi::Boolean::New(env, true);
}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  exports.Set("setWindowCaptureExclusion", Napi::Function::New(env, SetWindowCaptureExclusion));
  exports.Set("setDWMExclusion", Napi::Function::New(env, SetDWMExclusion));
  exports.Set("setWindowExStyle", Napi::Function::New(env, SetWindowExStyle));
  exports.Set("setClickThrough", Napi::Function::New(env, SetClickThrough));
  exports.Set("setWindowOpacity", Napi::Function::New(env, SetWindowOpacity));
  return exports;
}

NODE_API_MODULE(stealth, Init)

} // namespace stealth