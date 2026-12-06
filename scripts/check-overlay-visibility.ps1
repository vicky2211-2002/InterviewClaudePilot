# Overlay visibility probe
#
# Screen captures cannot see the overlay: WDA_EXCLUDEFROMCAPTURE hides it from
# every capture API by design. This script asks Win32/DWM directly instead.
#
#   visible=True   -> the window has WS_VISIBLE
#   cloaked=0      -> DWM is not hiding it from the user (cloaked=1 == invisible)
#   alpha=255      -> the layered window is fully opaque
#
# Usage:  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-overlay-visibility.ps1

$ErrorActionPreference = 'Stop'

if (-not ('OverlayProbe' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class OverlayProbe {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr l);
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern bool GetLayeredWindowAttributes(IntPtr h, out uint key, out byte alpha, out uint flags);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
}
'@
}

$procs = @(Get-Process SystemHost, electron -ErrorAction SilentlyContinue)
if ($procs.Count -eq 0) {
  Write-Host 'No SystemHost.exe / electron.exe running - the app is not started.' -ForegroundColor Red
  exit 1
}

$ids = $procs | Select-Object -ExpandProperty Id
$rows = New-Object System.Collections.ArrayList

$callback = [OverlayProbe+EnumWindowsProc] {
  param($h, $l)
  $owner = 0
  [OverlayProbe]::GetWindowThreadProcessId($h, [ref]$owner) | Out-Null
  if ($ids -contains $owner) {
    $rect = New-Object OverlayProbe+RECT
    [OverlayProbe]::GetWindowRect($h, [ref]$rect) | Out-Null
    $w = $rect.R - $rect.L
    $ht = $rect.B - $rect.T
    if ($w -gt 500 -and $ht -gt 400) {
      $key = 0; $alpha = 0; $flags = 0
      $hasLayer = [OverlayProbe]::GetLayeredWindowAttributes($h, [ref]$key, [ref]$alpha, [ref]$flags)
      $cloaked = 0
      [OverlayProbe]::DwmGetWindowAttribute($h, 14, [ref]$cloaked, 4) | Out-Null
      $null = $rows.Add([pscustomobject]@{
        HWND    = ('0x{0:X}' -f [int64]$h)
        PID     = $owner
        Visible = [OverlayProbe]::IsWindowVisible($h)
        Cloaked = $cloaked
        Alpha   = $(if ($hasLayer) { $alpha } else { 'n/a' })
        Size    = "${w}x${ht}"
        ExStyle = ('0x{0:X8}' -f [int64][OverlayProbe]::GetWindowLongPtr($h, -20))
      })
    }
  }
  return $true
}

[OverlayProbe]::EnumWindows($callback, [IntPtr]::Zero) | Out-Null

if ($rows.Count -eq 0) {
  Write-Host 'No overlay-sized window found - the renderer window is missing.' -ForegroundColor Red
  exit 1
}

$rows = $rows | Sort-Object { [int](((($_.Size)) -split 'x')[0]) } -Descending
$overlay = $rows[0]

$rows | Format-Table -AutoSize

if ($overlay.Visible -and $overlay.Cloaked -eq 0) {
  Write-Host 'OK: overlay is visible and not DWM-cloaked.' -ForegroundColor Green
  exit 0
}

Write-Host 'FAIL: overlay is hidden. Press Ctrl+\ to show it; if it stays hidden, check the log for [Main] Stealth applied / [Main] overlay hidden.' -ForegroundColor Red
exit 1
