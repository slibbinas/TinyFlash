@echo off
rem TinyLaser boot helper for Windows: puts a Hanboost T1 / T1 Pro into boot mode over USB (CH340).
rem Needed only when the browser can't do it. Writes nothing to the engraver.
rem Source and instructions: https://flash.tinyowllabs.com/tinylaser
title TinyLaser boot helper
set "SELF=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-Expression ((Get-Content -Raw -LiteralPath $env:SELF) -split '#POWERSHELL#')[2]"
echo.
pause
exit /b
#POWERSHELL#
$ErrorActionPreference = 'Stop'
$source = @'
using System; using System.ComponentModel; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class BootHelper {
  [StructLayout(LayoutKind.Sequential)] struct DCB { public uint len, baud, flags; public ushort r1, xon, xoff; public byte size, parity, stop, c1, c2, c3, c4, c5; public ushort r2; }
  [StructLayout(LayoutKind.Sequential)] struct TIMEOUTS { public uint ri, rm, rc, wm, wc; }
  [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr CreateFile(string n, uint a, uint s, IntPtr sec, uint c, uint f, IntPtr t);
  [DllImport("kernel32", SetLastError=true)] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32", SetLastError=true)] static extern bool GetCommState(IntPtr h, ref DCB d);
  [DllImport("kernel32", SetLastError=true)] static extern bool SetCommState(IntPtr h, ref DCB d);
  [DllImport("kernel32", SetLastError=true)] static extern bool SetCommTimeouts(IntPtr h, ref TIMEOUTS t);
  [DllImport("kernel32", SetLastError=true)] static extern bool PurgeComm(IntPtr h, uint f);
  [DllImport("kernel32", SetLastError=true)] static extern bool ReadFile(IntPtr h, byte[] b, uint n, out uint got, IntPtr o);
  [DllImport("kernel32", SetLastError=true)] static extern bool WriteFile(IntPtr h, byte[] b, uint n, out uint put, IntPtr o);
  [DllImport("kernel32", SetLastError=true)] static extern bool DeviceIoControl(IntPtr h, uint code, ref uint i, uint il, IntPtr o, uint ol, out uint ret, IntPtr ov);
  static void Ok(bool b) { if (!b) throw new Win32Exception(Marshal.GetLastWin32Error()); }
  // IOCTL_SERIAL_SET_MODEM_CONTROL: DTR (1) and RTS (2) change in one step. Browsers change them one after another.
  static void Lines(IntPtr h, uint v) { uint r; Ok(DeviceIoControl(h, 0x001B0098, ref v, 4, IntPtr.Zero, 0, out r, IntPtr.Zero)); }
  static string Read(IntPtr h, int ms) {
    var text = new StringBuilder(); var b = new byte[4096]; var end = DateTime.UtcNow.AddMilliseconds(ms);
    while (DateTime.UtcNow < end) { uint n; Ok(ReadFile(h, b, 4096, out n, IntPtr.Zero)); text.Append(Encoding.GetEncoding(28591).GetString(b, 0, (int)n)); }
    return text.ToString();
  }
  // SYNC, the first command of every flasher: only the chip's boot loader answers it.
  static bool Sync(IntPtr h) {
    var cmd = new byte[46]; cmd[0] = cmd[45] = 0xC0; cmd[2] = 0x08; cmd[3] = 0x24;
    cmd[9] = 7; cmd[10] = 7; cmd[11] = 0x12; cmd[12] = 0x20;
    for (int i = 13; i < 45; i++) cmd[i] = 0x55;
    for (int i = 0; i < 5; i++) {
      uint n; PurgeComm(h, 8); Ok(WriteFile(h, cmd, 46, out n, IntPtr.Zero));
      if (Read(h, 150).IndexOf("\u00C0\u0001\u0008", StringComparison.Ordinal) >= 0) return true;
    }
    return false;
  }
  public static bool Answers;
  public static string Run(string com) {
    IntPtr h = CreateFile(@"\\.\" + com, 0xC0000000, 0, IntPtr.Zero, 3, 0, IntPtr.Zero);
    Ok(h != new IntPtr(-1));
    try {
      var d = new DCB(); d.len = (uint)Marshal.SizeOf(typeof(DCB)); Ok(GetCommState(h, ref d));
      d.baud = 115200; d.flags = 1; d.size = 8; d.parity = 0; d.stop = 0;
      Ok(SetCommState(h, ref d));
      var t = new TIMEOUTS { ri = 20, rm = 0, rc = 50, wc = 500 }; Ok(SetCommTimeouts(h, ref t));
      Lines(h, 2); Thread.Sleep(100);   // held in reset
      PurgeComm(h, 8);
      Lines(h, 1); Thread.Sleep(50);    // reset released with IO0 low
      Lines(h, 0);
      var text = Read(h, 650);
      Answers = Sync(h);
      // Leave the port the way the browser opens it (DTR and RTS on), or opening it restarts the engraver.
      Lines(h, 3); d.flags = 0x1011; Ok(SetCommState(h, ref d));
      return text;
    } finally { CloseHandle(h); }
  }
}
'@
try {
  Write-Host 'TinyLaser boot helper' -ForegroundColor Cyan
  Write-Host 'Puts the engraver into boot mode. Nothing is written to it.'
  Write-Host ''
  $ports = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.DeviceID -like 'USB\VID_1A86&PID_7523*' -and $_.Name -match '\(COM\d+\)' })
  if ($ports.Count -eq 0) { throw 'No CH340 port found. Connect both USB-C cables (lower = power, upper = data) and check that the CH340 driver is installed.' }
  $port = $ports[0]
  if ($ports.Count -gt 1) {
    for ($i = 0; $i -lt $ports.Count; $i++) { Write-Host ('  ' + ($i + 1) + '. ' + $ports[$i].Name) }
    $n = 0
    while ($n -lt 1 -or $n -gt $ports.Count) { [void][int]::TryParse((Read-Host 'Which one is the engraver? Number'), [ref]$n) }
    $port = $ports[$n - 1]
  }
  $com = [regex]::Match($port.Name, 'COM\d+').Value
  Add-Type -TypeDefinition $source
  $done = $false
  for ($i = 1; $i -le 5 -and -not $done; $i++) {
    try { $out = [BootHelper]::Run($com) }
    catch {
      $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
      if ($e.NativeErrorCode -eq 5) { throw "$com is in use. Click Disconnect on the flasher page, close other programs that use the port, and run this again." }
      throw "${com}: $($e.Message)"
    }
    $done = [BootHelper]::Answers
    $m = [regex]::Match($out, 'boot:(0x[0-9a-fA-F]{1,2})')
    # Bit 4 is IO0: high = normal start, low = boot mode.
    $normal = $m.Success -and ([Convert]::ToInt32($m.Groups[1].Value, 16) -band 0x10)
    Write-Host ("Try $i on ${com}: " + $(if ($done) { 'boot mode' } elseif ($normal) { 'normal start, ' + $m.Value } elseif ($m.Success) { 'boot mode, ' + $m.Value + ', but the chip does not answer' } else { "no boot message, $($out.Length) characters received" }))
  }
  Write-Host ''
  if (-not $done) { throw 'The engraver did not enter boot mode. Please send us the lines above.' }
  Write-Host 'Done: the engraver is in boot mode.' -ForegroundColor Green
  Write-Host 'Keep the cables in, go back to the flasher page and click "Connect in boot mode".'
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
}
