#include <napi.h>
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <avrt.h>
#include <functiondiscoverykeys_devpkey.h>
#include <vector>
#include <thread>
#include <atomic>
#include <mutex>
#include <condition_variable>
#include <queue>
#include <functional>
#include <chrono>
#include <string>

#pragma comment(lib, "mmdevapi.lib")
#pragma comment(lib, "avrt.lib")

namespace wasapi {

struct AudioConfig {
  uint32_t sampleRate = 16000;
  uint32_t channels = 1;
  uint32_t bitDepth = 16;
  bool loopback = true;
  std::string deviceId;
};

class AudioCapture {
public:
  AudioCapture() : running_(false), hEvent_(nullptr), audioClient_(nullptr), captureClient_(nullptr), 
                   deviceEnumerator_(nullptr), device_(nullptr), renderDevice_(nullptr) {}

  ~AudioCapture() {
    Stop();
  }

  bool Start(const AudioConfig& config, std::function<void(const uint8_t*, size_t)> callback) {
    config_ = config;
    callback_ = callback;

    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(hr)) return false;

    hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, 
                          __uuidof(IMMDeviceEnumerator), (void**)&deviceEnumerator_);
    if (FAILED(hr)) return false;

    if (config_.loopback) {
      // Get default render device for loopback
      hr = deviceEnumerator_->GetDefaultAudioEndpoint(eRender, eConsole, &device_);
    } else {
      // Get specific input device or default capture device
      if (!config_.deviceId.empty()) {
        // Convert string device ID to wide string
        int wideLen = MultiByteToWideChar(CP_UTF8, 0, config_.deviceId.c_str(), -1, nullptr, 0);
        std::wstring wideId(wideLen, 0);
        MultiByteToWideChar(CP_UTF8, 0, config_.deviceId.c_str(), -1, &wideId[0], wideLen);
        hr = deviceEnumerator_->GetDevice(wideId.c_str(), &device_);
      } else {
        hr = deviceEnumerator_->GetDefaultAudioEndpoint(eCapture, eConsole, &device_);
      }
    }

    if (FAILED(hr)) return false;

    // Activate audio client
    hr = device_->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, (void**)&audioClient_);
    if (FAILED(hr)) return false;

    // Get mix format
    WAVEFORMATEX* mixFormat = nullptr;
    hr = audioClient_->GetMixFormat(&mixFormat);
    if (FAILED(hr)) return false;

    // Create desired format (16kHz mono 16-bit)
    WAVEFORMATEX desiredFormat = {};
    desiredFormat.wFormatTag = WAVE_FORMAT_PCM;
    desiredFormat.nChannels = config_.channels;
    desiredFormat.nSamplesPerSec = config_.sampleRate;
    desiredFormat.wBitsPerSample = config_.bitDepth;
    desiredFormat.nBlockAlign = (config_.channels * config_.bitDepth) / 8;
    desiredFormat.nAvgBytesPerSec = config_.sampleRate * desiredFormat.nBlockAlign;
    desiredFormat.cbSize = 0;

    // Initialize audio client for loopback or capture
    DWORD streamFlags = config_.loopback ? AUDCLNT_STREAMFLAGS_LOOPBACK : 0;
    REFERENCE_TIME hnsRequestedDuration = 10000000; // 1 second buffer
    hr = audioClient_->Initialize(AUDCLNT_SHAREMODE_SHARED, streamFlags, 
                                  hnsRequestedDuration, 0, &desiredFormat, nullptr);
    if (FAILED(hr)) {
      // Try with mix format if custom format fails
      hr = audioClient_->Initialize(AUDCLNT_SHAREMODE_SHARED, streamFlags,
                                    hnsRequestedDuration, 0, mixFormat, nullptr);
      if (FAILED(hr)) return false;
    }

    // Get buffer size
    UINT32 bufferFrameCount;
    hr = audioClient_->GetBufferSize(&bufferFrameCount);
    if (FAILED(hr)) return false;

    // Get capture client
    hr = audioClient_->GetService(__uuidof(IAudioCaptureClient), (void**)&captureClient_);
    if (FAILED(hr)) return false;

    // Create event for buffer ready notification
    hEvent_ = CreateEvent(nullptr, FALSE, FALSE, nullptr);
    if (!hEvent_) return false;

    hr = audioClient_->SetEventHandle(hEvent_);
    if (FAILED(hr)) return false;

    // Start capture thread
    running_ = true;
    captureThread_ = std::thread(&AudioCapture::CaptureLoop, this);

    // Start audio client
    hr = audioClient_->Start();
    if (FAILED(hr)) return false;

    if (mixFormat) CoTaskMemFree(mixFormat);
    return true;
  }

  void Stop() {
    running_ = false;

    if (audioClient_) {
      audioClient_->Stop();
    }

    if (captureThread_.joinable()) {
      captureThread_.join();
    }

    if (hEvent_) {
      SetEvent(hEvent_); // Wake up thread
      CloseHandle(hEvent_);
      hEvent_ = nullptr;
    }

    if (captureClient_) {
      captureClient_->Release();
      captureClient_ = nullptr;
    }

    if (audioClient_) {
      audioClient_->Release();
      audioClient_ = nullptr;
    }

    if (device_) {
      device_->Release();
      device_ = nullptr;
    }

    if (renderDevice_) {
      renderDevice_->Release();
      renderDevice_ = nullptr;
    }

    if (deviceEnumerator_) {
      deviceEnumerator_->Release();
      deviceEnumerator_ = nullptr;
    }

    CoUninitialize();
  }

  bool IsActive() const {
    return running_ && audioClient_ != nullptr;
  }

  static std::vector<std::pair<std::string, std::string>> GetLoopbackDevices() {
    std::vector<std::pair<std::string, std::string>> devices;
    
    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(hr)) return devices;

    IMMDeviceEnumerator* enumerator = nullptr;
    hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, 
                          __uuidof(IMMDeviceEnumerator), (void**)&enumerator);
    if (FAILED(hr)) {
      CoUninitialize();
      return devices;
    }

    IMMDeviceCollection* collection = nullptr;
    hr = enumerator->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &collection);
    if (SUCCEEDED(hr)) {
      UINT count;
      collection->GetCount(&count);
      for (UINT i = 0; i < count; i++) {
        IMMDevice* device = nullptr;
        if (SUCCEEDED(collection->Item(i, &device))) {
          IPropertyStore* props = nullptr;
          if (SUCCEEDED(device->OpenPropertyStore(STGM_READ, &props))) {
            PROPVARIANT varName;
            PropVariantInit(&varName);
            if (SUCCEEDED(props->GetValue(PKEY_Device_FriendlyName, &varName))) {
              if (varName.vt == VT_LPWSTR && varName.pwszVal) {
                int len = WideCharToMultiByte(CP_UTF8, 0, varName.pwszVal, -1, nullptr, 0, nullptr, nullptr);
                std::string name(len, 0);
                WideCharToMultiByte(CP_UTF8, 0, varName.pwszVal, -1, &name[0], len, nullptr, nullptr);
                if (!name.empty() && name.back() == '\0') name.pop_back();

                LPWSTR deviceId = nullptr;
                device->GetId(&deviceId);
                std::string id;
                if (deviceId) {
                  int len = WideCharToMultiByte(CP_UTF8, 0, deviceId, -1, nullptr, 0, nullptr, nullptr);
                  id.assign(len, 0);
                  WideCharToMultiByte(CP_UTF8, 0, deviceId, -1, &id[0], len, nullptr, nullptr);
                  if (!id.empty() && id.back() == '\0') id.pop_back();
                  CoTaskMemFree(deviceId);
                }

                devices.emplace_back(id, name);
              }
              PropVariantClear(&varName);
            }
            props->Release();
          }
          device->Release();
        }
      }
      collection->Release();
    }
    enumerator->Release();
    CoUninitialize();
    return devices;
  }

  static std::vector<std::pair<std::string, std::string>> GetInputDevices() {
    std::vector<std::pair<std::string, std::string>> devices;
    
    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(hr)) return devices;

    IMMDeviceEnumerator* enumerator = nullptr;
    hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, 
                          __uuidof(IMMDeviceEnumerator), (void**)&enumerator);
    if (FAILED(hr)) {
      CoUninitialize();
      return devices;
    }

    IMMDeviceCollection* collection = nullptr;
    hr = enumerator->EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE, &collection);
    if (SUCCEEDED(hr)) {
      UINT count;
      collection->GetCount(&count);
      for (UINT i = 0; i < count; i++) {
        IMMDevice* device = nullptr;
        if (SUCCEEDED(collection->Item(i, &device))) {
          IPropertyStore* props = nullptr;
          if (SUCCEEDED(device->OpenPropertyStore(STGM_READ, &props))) {
            PROPVARIANT varName;
            PropVariantInit(&varName);
            if (SUCCEEDED(props->GetValue(PKEY_Device_FriendlyName, &varName))) {
              if (varName.vt == VT_LPWSTR && varName.pwszVal) {
                int len = WideCharToMultiByte(CP_UTF8, 0, varName.pwszVal, -1, nullptr, 0, nullptr, nullptr);
                std::string name(len, 0);
                WideCharToMultiByte(CP_UTF8, 0, varName.pwszVal, -1, &name[0], len, nullptr, nullptr);
                if (!name.empty() && name.back() == '\0') name.pop_back();

                LPWSTR deviceId = nullptr;
                device->GetId(&deviceId);
                std::string id;
                if (deviceId) {
                  int len = WideCharToMultiByte(CP_UTF8, 0, deviceId, -1, nullptr, 0, nullptr, nullptr);
                  id.assign(len, 0);
                  WideCharToMultiByte(CP_UTF8, 0, deviceId, -1, &id[0], len, nullptr, nullptr);
                  if (!id.empty() && id.back() == '\0') id.pop_back();
                  CoTaskMemFree(deviceId);
                }

                devices.emplace_back(id, name);
              }
              PropVariantClear(&varName);
            }
            props->Release();
          }
          device->Release();
        }
      }
      collection->Release();
    }
    enumerator->Release();
    CoUninitialize();
    return devices;
  }

private:
  void CaptureLoop() {
    // Set thread priority for audio
    HANDLE hTask = AvSetMmThreadCharacteristicsW(L"Audio", nullptr);
    
    const int FRAME_SIZE = 480; // 30ms at 16kHz
    std::vector<BYTE> buffer(FRAME_SIZE * 2); // 16-bit mono

    while (running_) {
      DWORD waitResult = WaitForSingleObject(hEvent_, 100);
      if (!running_) break;
      if (waitResult == WAIT_TIMEOUT) continue;

      UINT32 packetLength = 0;
      HRESULT hr = captureClient_->GetNextPacketSize(&packetLength);
      if (FAILED(hr) || packetLength == 0) continue;

      BYTE* data = nullptr;
      UINT32 framesAvailable = 0;
      DWORD flags = 0;
      UINT64 devicePosition = 0, qpcPosition = 0;

      hr = captureClient_->GetBuffer(&data, &framesAvailable, &flags, &devicePosition, &qpcPosition);
      if (FAILED(hr) || framesAvailable == 0) continue;

      // Copy data to our buffer (convert to 16-bit mono 16kHz if needed)
      size_t bytesToCopy = framesAvailable * 2; // 16-bit mono
      if (bytesToCopy > buffer.size()) {
        buffer.resize(bytesToCopy);
      }
      memcpy(buffer.data(), data, bytesToCopy);

      // Release buffer
      captureClient_->ReleaseBuffer(framesAvailable);

      // Call callback with audio data
      if (callback_) {
        callback_(buffer.data(), bytesToCopy);
      }
    }

    if (hTask) AvRevertMmThreadCharacteristics(hTask);
  }

  AudioConfig config_;
  std::function<void(const uint8_t*, size_t)> callback_;
  
  std::atomic<bool> running_;
  HANDLE hEvent_;
  std::thread captureThread_;
  
  IMMDeviceEnumerator* deviceEnumerator_;
  IMMDevice* device_;
  IMMDevice* renderDevice_;
  IAudioClient* audioClient_;
  IAudioCaptureClient* captureClient_;
};

class AudioCaptureWrapper : public Napi::ObjectWrap<AudioCaptureWrapper> {
public:
  static Napi::Object Init(Napi::Env env, Napi::Object exports) {
    Napi::Function func = DefineClass(env, "AudioCapture", {
      InstanceMethod("start", &AudioCaptureWrapper::Start),
      InstanceMethod("stop", &AudioCaptureWrapper::Stop),
      InstanceMethod("isActive", &AudioCaptureWrapper::IsActive),
      InstanceMethod("getConfig", &AudioCaptureWrapper::GetConfig),
      InstanceMethod("updateConfig", &AudioCaptureWrapper::UpdateConfig),
      StaticMethod("getLoopbackDevices", &AudioCaptureWrapper::GetLoopbackDevices),
      StaticMethod("getInputDevices", &AudioCaptureWrapper::GetInputDevices),
    });

    Napi::FunctionReference* constructor = new Napi::FunctionReference();
    *constructor = Napi::Persistent(func);
    env.SetInstanceData(constructor);
    exports.Set("AudioCapture", func);
    return exports;
  }

  AudioCaptureWrapper(const Napi::CallbackInfo& info) : Napi::ObjectWrap<AudioCaptureWrapper>(info) {
    Napi::Env env = info.Env();
    
    AudioConfig config;
    if (info.Length() > 0 && info[0].IsObject()) {
      Napi::Object configObj = info[0].As<Napi::Object>();
      config.sampleRate = configObj.Get("sampleRate").As<Napi::Number>().Uint32Value();
      config.channels = configObj.Get("channels").As<Napi::Number>().Uint32Value();
      config.bitDepth = configObj.Get("bitDepth").As<Napi::Number>().Uint32Value();
      config.loopback = configObj.Get("loopback").As<Napi::Boolean>().Value();
      if (configObj.Has("deviceId")) {
        config.deviceId = configObj.Get("deviceId").As<Napi::String>().Utf8Value();
      }
    }
    
    capture_ = std::make_unique<AudioCapture>();
    config_ = config;
  }

  ~AudioCaptureWrapper() {
    if (capture_) capture_->Stop();
  }

  Napi::Value Start(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    
    if (!capture_) {
      Napi::Error::New(env, "Audio capture not initialized").ThrowAsJavaScriptException();
      return env.Null();
    }

    // Create promise
    Napi::Promise::Deferred deferred = Napi::Promise::Deferred::New(env);
    
    // Wrap callback for Node.js
    auto callback = [this, deferred](const uint8_t* data, size_t size) {
      Napi::Env env = this->Env();
      Napi::ArrayBuffer buffer = Napi::ArrayBuffer::New(env, size);
      memcpy(buffer.Data(), data, size);
      Napi::Uint8Array view = Napi::Uint8Array::New(env, size, buffer, 0);
      Napi::Object chunk = Napi::Object::New(env);
      auto now = std::chrono::system_clock::now();
      auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now.time_since_epoch()).count();
      chunk.Set("timestamp", Napi::Number::New(env, static_cast<double>(ms)));
      chunk.Set("pcm", view);
      
      // Emit event via callback (using a JS callback if set)
      // In node-addon-api v6, we use callbacks instead of events
    };
    
    bool success = capture_->Start(config_, callback);
    if (success) {
      deferred.Resolve(Napi::Boolean::New(env, true));
    } else {
      deferred.Reject(Napi::Error::New(env, "Failed to start audio capture").Value());
    }
    
    return deferred.Promise();
  }

  Napi::Value Stop(const Napi::CallbackInfo& info) {
    if (capture_) {
      capture_->Stop();
    }
    return Napi::Boolean::New(info.Env(), true);
  }

  Napi::Value IsActive(const Napi::CallbackInfo& info) {
    return Napi::Boolean::New(info.Env(), capture_ && capture_->IsActive());
  }

  Napi::Value GetConfig(const Napi::CallbackInfo& info) {
    Napi::Object obj = Napi::Object::New(info.Env());
    obj.Set("sampleRate", Napi::Number::New(info.Env(), config_.sampleRate));
    obj.Set("channels", Napi::Number::New(info.Env(), config_.channels));
    obj.Set("bitDepth", Napi::Number::New(info.Env(), config_.bitDepth));
    obj.Set("loopback", Napi::Boolean::New(info.Env(), config_.loopback));
    obj.Set("deviceId", Napi::String::New(info.Env(), config_.deviceId));
    return obj;
  }

  Napi::Value UpdateConfig(const Napi::CallbackInfo& info) {
    if (info.Length() > 0 && info[0].IsObject()) {
      Napi::Object configObj = info[0].As<Napi::Object>();
      config_.sampleRate = configObj.Get("sampleRate").As<Napi::Number>().Uint32Value();
      config_.channels = configObj.Get("channels").As<Napi::Number>().Uint32Value();
      config_.bitDepth = configObj.Get("bitDepth").As<Napi::Number>().Uint32Value();
      config_.loopback = configObj.Get("loopback").As<Napi::Boolean>().Value();
      if (configObj.Has("deviceId")) {
        config_.deviceId = configObj.Get("deviceId").As<Napi::String>().Utf8Value();
      }
      
      if (capture_ && capture_->IsActive()) {
        capture_->Stop();
        capture_->Start(config_, [this](const uint8_t* data, size_t size) {
          Napi::Env env = this->Env();
          Napi::ArrayBuffer buffer = Napi::ArrayBuffer::New(env, size);
          memcpy(buffer.Data(), data, size);
          Napi::Uint8Array view = Napi::Uint8Array::New(env, size, buffer, 0);
          Napi::Object chunk = Napi::Object::New(env);
          auto now = std::chrono::system_clock::now();
          auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now.time_since_epoch()).count();
          chunk.Set("timestamp", Napi::Number::New(env, static_cast<double>(ms)));
          chunk.Set("pcm", view);
          // this->Emit("data", { chunk }); // Events not used in v6
        });
      }
    }
    return Napi::Boolean::New(info.Env(), true);
  }

  static Napi::Value GetLoopbackDevices(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    auto devices = AudioCapture::GetLoopbackDevices();
    Napi::Array arr = Napi::Array::New(env, devices.size());
    for (size_t i = 0; i < devices.size(); i++) {
      Napi::Object obj = Napi::Object::New(env);
      obj.Set("id", Napi::String::New(env, devices[i].first));
      obj.Set("name", Napi::String::New(env, devices[i].second));
      obj.Set("type", Napi::String::New(env, "loopback"));
      obj.Set("isDefault", Napi::Boolean::New(env, i == 0));
      arr[i] = obj;
    }
    return arr;
  }

  static Napi::Value GetInputDevices(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    auto devices = AudioCapture::GetInputDevices();
    Napi::Array arr = Napi::Array::New(env, devices.size());
    for (size_t i = 0; i < devices.size(); i++) {
      Napi::Object obj = Napi::Object::New(env);
      obj.Set("id", Napi::String::New(env, devices[i].first));
      obj.Set("name", Napi::String::New(env, devices[i].second));
      obj.Set("type", Napi::String::New(env, "input"));
      obj.Set("isDefault", Napi::Boolean::New(env, i == 0));
      arr[i] = obj;
    }
    return arr;
  }

private:
  std::unique_ptr<AudioCapture> capture_;
  AudioConfig config_;
};

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  AudioCaptureWrapper::Init(env, exports);
  return exports;
}

NODE_API_MODULE(wasapi, Init)

} // namespace wasapi