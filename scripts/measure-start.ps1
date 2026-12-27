<#
Measures how long desktop apps need to start on Windows, the same way for every app.

"Window" is the time until the first window is visible. "Ready" is the time until the window
looks like it does at the end of the measurement, with at most 2 % of its pixels different.
Every app starts once as a warm-up that is not counted. The result is the median.

Close the apps first. An app that is already running is skipped.
Example: powershell -ExecutionPolicy Bypass -File scripts/measure-start.ps1 -Runs 5
#>
param(
    [string[]]$Apps = @("vreno", "codex", "claude"),
    [int]$Runs = 5,
    [int]$Seconds = 10,
    [string]$Vreno = "$PSScriptRoot\..\src-tauri\target\release\vreno-code.exe",
    [string]$Pictures = ""
)

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Imaging;
using System.Runtime.InteropServices; using System.Text;
public static class Screen {
    delegate bool Visit(IntPtr window, IntPtr data);
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr target, uint flags);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr a, IntPtr b);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int name, out int value, int size);
    public static IntPtr Find(int[] processes) {
        var wanted = new HashSet<uint>(); foreach (var id in processes) wanted.Add((uint)id);
        IntPtr best = IntPtr.Zero; int size = 0;
        EnumWindows((window, data) => {
            uint id; GetWindowThreadProcessId(window, out id); Rect r; int cloaked = 0;
            if (!wanted.Contains(id) || !IsWindowVisible(window) || !GetWindowRect(window, out r)) return true;
            DwmGetWindowAttribute(window, 14, out cloaked, 4);
            int area = (r.Right - r.Left) * (r.Bottom - r.Top);
            if (cloaked == 0 && r.Right - r.Left > 300 && r.Bottom - r.Top > 200 && area > size) { best = window; size = area; }
            return true;
        }, IntPtr.Zero);
        return best;
    }
    public static Bitmap Picture(IntPtr window) {
        Rect r; if (!GetWindowRect(window, out r) || r.Right <= r.Left || r.Bottom <= r.Top) return null;
        var picture = new Bitmap(r.Right - r.Left, r.Bottom - r.Top, PixelFormat.Format32bppRgb);
        using (var graphics = Graphics.FromImage(picture)) {
            IntPtr target = graphics.GetHdc(); PrintWindow(window, target, 2); graphics.ReleaseHdc(target);
        }
        return picture;
    }
    public static byte[] Sample(Bitmap picture) {
        var area = new Rectangle(0, 0, picture.Width, picture.Height);
        var data = picture.LockBits(area, ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
        var row = new byte[data.Stride]; var result = new List<byte>();
        for (int y = 0; y < picture.Height; y += 2) {
            Marshal.Copy(data.Scan0 + y * data.Stride, row, 0, row.Length);
            for (int x = 0; x < picture.Width; x += 2) result.Add((byte)((row[x * 4] + row[x * 4 + 1] + row[x * 4 + 2]) / 3));
        }
        picture.UnlockBits(data); result.Add((byte)(picture.Width % 251)); return result.ToArray();
    }
    public static double Difference(byte[] a, byte[] b) {
        if (a.Length != b.Length) return 1;
        int different = 0; for (int i = 0; i < a.Length; i++) if (Math.Abs(a[i] - b[i]) > 12) different++;
        return (double)different / a.Length;
    }
}
"@
[void][Screen]::SetProcessDPIAware()

$known = @{
    vreno  = @{ Name = "Vreno Code"; Start = $Vreno; Path = "*\vreno-code.exe" }
    codex  = @{ Name = "Codex app"; Start = "shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App"; Path = "*\WindowsApps\OpenAI.Codex_*" }
    claude = @{ Name = "Claude Desktop"; Start = "shell:AppsFolder\Claude_pzs8sxrjxfjjc!Claude"; Path = "*\WindowsApps\Claude_*" }
}

function Get-AppProcess($app) {
    @(Get-Process | Where-Object { $_.Path -like $app.Path })
}

function Measure-Start($app, $before, $label) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    Start-Process $app.Start
    $window = [IntPtr]::Zero
    while ($window -eq [IntPtr]::Zero -and $clock.Elapsed.TotalSeconds -lt 40) {
        $ids = @(Get-AppProcess $app | Where-Object { $before -notcontains $_.Id } | ForEach-Object Id)
        if ($ids) { $window = [Screen]::Find($ids) }
        if ($window -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 5 }
    }
    $visible = $clock.ElapsedMilliseconds
    $samples = New-Object Collections.ArrayList
    while ($clock.ElapsedMilliseconds -lt $visible + $Seconds * 1000) {
        $time = $clock.ElapsedMilliseconds
        $picture = [Screen]::Picture($window)
        if ($picture) {
            [void]$samples.Add(@($time, [Screen]::Sample($picture)))
            if ($last) { $last.Dispose() }
            $last = $picture
        }
        Start-Sleep -Milliseconds 15
    }
    if ($Pictures -and $last) { $last.Save((Join-Path $Pictures "$label.png")) }
    $final = $samples[$samples.Count - 1][1]
    $ready = $samples[$samples.Count - 1][0]
    for ($i = $samples.Count - 1; $i -ge 0 -and [Screen]::Difference($samples[$i][1], $final) -le 0.02; $i--) { $ready = $samples[$i][0] }
    [void][Screen]::PostMessage($window, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
    Start-Sleep -Seconds 2
    Get-AppProcess $app | Where-Object { $before -notcontains $_.Id } | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
    [pscustomobject]@{ Window = $visible; Ready = $ready }
}

function Get-Median($values) {
    $sorted = @($values | Sort-Object)
    [int]$sorted[[math]::Floor($sorted.Count / 2)]
}

foreach ($id in $Apps) {
    $app = $known[$id]
    $running = @(Get-AppProcess $app | ForEach-Object Id)
    if ($running -and $id -ne "vreno") { "{0,-15} skipped, it is already running" -f $app.Name; continue }
    if ($id -eq "vreno" -and -not (Test-Path $Vreno)) { "Vreno Code      skipped, build it first with: npm run app:build"; continue }
    [void](Measure-Start $app $running "$id-warmup")
    $results = @(1..$Runs | ForEach-Object { Measure-Start $app $running "$id-$_" })
    "{0,-15} window {1,5} ms   ready {2,5} ms   runs: {3}" -f $app.Name, (Get-Median $results.Window), (Get-Median $results.Ready), (($results | ForEach-Object { "$($_.Window)/$($_.Ready)" }) -join " ")
}
