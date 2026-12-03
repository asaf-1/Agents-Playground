# A real terminal window, for the README's k8s-jobs story (scripts/media/record.js):
# a picture of the window taken by its title, or keys typed into it.
#
#   powershell -NoProfile -File scripts/media/terminal-window.ps1 -Title k9s-record -Action capture -Out frame.png
#   powershell -NoProfile -File scripts/media/terminal-window.ps1 -Title k9s-record -Action keys -Keys ":jobs{ENTER}"
#
# The picture is the window's own pixels (PrintWindow with full content, which
# a Windows Terminal window needs), so what the GIF shows is what was on the
# screen. Keys go through Windows' SendKeys after bringing the window forward.
# Windows only, like the recording of that story.

param(
  [Parameter(Mandatory = $true)][string]$Title,
  [ValidateSet("capture", "keys", "exists", "close")][string]$Action = "capture",
  [string]$Out = "",
  [string]$Keys = ""
)

# Pictures, and the few Windows calls needed.
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class TerminalWindow {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr FindWindow(string className, string title);
  [DllImport("user32.dll")]
  public static extern bool PrintWindow(IntPtr window, IntPtr hdc, uint flags);
  [DllImport("user32.dll")]
  public static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")]
  public static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out RECT rect, int size);
  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr window, out RECT rect);
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")]
  public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@

# Real pixels, not scaled ones.
[TerminalWindow]::SetProcessDPIAware() | Out-Null

# The window, by its exact title. [NullString]::Value, not $null: PowerShell
# passes $null as an empty string, which no window's class matches.
$window = [TerminalWindow]::FindWindow([NullString]::Value, $Title)
if ($Action -eq "exists") {
  if ($window -eq [IntPtr]::Zero) { exit 1 } else { exit 0 }
}
if ($window -eq [IntPtr]::Zero) {
  Write-Error "No window titled '$Title'."
  exit 2
}

# Close: ask the window to close (WM_CLOSE), as its X button does. Nothing is
# typed, so nothing can land in another window.
if ($Action -eq "close") {
  [TerminalWindow]::PostMessage($window, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
  exit 0
}

# Keys: bring it forward, and type only once it really is the window in
# front. Windows may refuse to switch windows while someone uses another one;
# keys sent then would land in that other window (2026-12-03: ":q" and
# "exit" did), so after a few tries this stops without typing anything.
if ($Action -eq "keys") {
  $shell = New-Object -ComObject WScript.Shell
  for ($try = 1; $try -le 5; $try++) {
    $null = $shell.AppActivate($Title)
    Start-Sleep -Milliseconds 400
    if ([TerminalWindow]::GetForegroundWindow() -eq $window) {
      $shell.SendKeys($Keys)
      exit 0
    }
  }
  Write-Error "The '$Title' window did not come to the front; nothing was typed."
  exit 3
}

# The picture: the whole window into a bitmap, then cut to the part Windows
# draws (the outer rectangle includes an invisible resize border).
$outer = New-Object TerminalWindow+RECT
[TerminalWindow]::GetWindowRect($window, [ref]$outer) | Out-Null
$visible = New-Object TerminalWindow+RECT
$dwm = [TerminalWindow]::DwmGetWindowAttribute($window, 9, [ref]$visible, 16)
if ($dwm -ne 0) { $visible = $outer }

$width = $outer.Right - $outer.Left
$height = $outer.Bottom - $outer.Top
$bitmap = New-Object System.Drawing.Bitmap $width, $height
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$hdc = $graphics.GetHdc()
[TerminalWindow]::PrintWindow($window, $hdc, 2) | Out-Null
$graphics.ReleaseHdc($hdc)
$graphics.Dispose()

$crop = New-Object System.Drawing.Rectangle (
  ($visible.Left - $outer.Left),
  ($visible.Top - $outer.Top),
  ($visible.Right - $visible.Left),
  ($visible.Bottom - $visible.Top)
)
$cut = $bitmap.Clone($crop, $bitmap.PixelFormat)
$cut.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$cut.Dispose()
$bitmap.Dispose()
