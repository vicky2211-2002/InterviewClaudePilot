# Privacy-safe idle sampler: records only "how long since the last keyboard or
# mouse input", never the input itself. Used to prove whether a WM_HOTKEY fire
# was caused by a real key press.
param(
  [int]$Seconds = 120,
  [string]$Out = "idle-log.txt"
)

$ErrorActionPreference = 'Stop'

if (-not ('IdleProbe' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class IdleProbe {
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
  [DllImport("kernel32.dll")] public static extern uint GetTickCount();
  public static double IdleSeconds() {
    var info = new LASTINPUTINFO();
    info.cbSize = (uint)Marshal.SizeOf(info);
    if (!GetLastInputInfo(ref info)) return -1;
    return (GetTickCount() - info.dwTime) / 1000.0;
  }
}
'@
}

$end = (Get-Date).AddSeconds($Seconds)
$lines = New-Object System.Collections.ArrayList
while ((Get-Date) -lt $end) {
  $null = $lines.Add(('{0} idle={1:N2}s' -f (Get-Date).ToUniversalTime().ToString('HH:mm:ss.fff'), [IdleProbe]::IdleSeconds()))
  Start-Sleep -Milliseconds 500
}
$lines | Set-Content -Path $Out -Encoding ascii
Write-Host "wrote $($lines.Count) samples to $Out"
