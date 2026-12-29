# Test only controls owned by this installer process. No simulated mouse input.
# /PORTABLE keeps user settings, shortcuts, and the registry out of the test.
param(
    [Parameter(Mandatory)][string]$Setup,
    [Parameter(Mandatory)][string]$TestRoot
)
$ErrorActionPreference = 'Stop'
$Setup = (Resolve-Path -LiteralPath $Setup).Path
$TestRoot = (Resolve-Path -LiteralPath $TestRoot).Path
$target = Join-Path $TestRoot ("wizard-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
if (Test-Path -LiteralPath $target) { throw 'Use a fresh test directory.' }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Text;
public static class OrionSetupTest {
    public delegate bool Visitor(IntPtr w, IntPtr arg);
    [DllImport("user32.dll")] static extern bool EnumThreadWindows(uint thread, Visitor fn, IntPtr a);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Visitor fn, IntPtr a);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int n);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder text,int n);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr a,StringBuilder b);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr a,IntPtr b);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool PostMessage(IntPtr h,uint m,IntPtr a,IntPtr b);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
    public static IntPtr Find(int pid,string expected) {
        IntPtr match=IntPtr.Zero;
        foreach(System.Diagnostics.ProcessThread thread in System.Diagnostics.Process.GetProcessById(pid).Threads) {
            EnumThreadWindows((uint)thread.Id,(w,p)=>{
                StringBuilder title = new StringBuilder(160);
                GetWindowText(w,title,title.Capacity);
                if(!title.ToString().Contains("Orion Harness")) return true;
                EnumChildWindows(w,(c,z)=>{
                    if(!IsWindowEnabled(c)) return true;
                    StringBuilder cls = new StringBuilder(40);
                    GetClassName(c,cls,cls.Capacity);
                    if(!cls.ToString().Equals("Button",StringComparison.OrdinalIgnoreCase)) return true;
                    StringBuilder text = new StringBuilder(160);
                    SendMessage(c,13,(IntPtr)text.Capacity,text);
                    if(text.ToString().Replace("&","").Trim().StartsWith(expected,StringComparison.OrdinalIgnoreCase)) match=c;
                    return match==IntPtr.Zero;
                }, IntPtr.Zero);
                return match==IntPtr.Zero;
            }, IntPtr.Zero);
            if(match!=IntPtr.Zero)break;
        }
        return match;
    }
    public static bool Checked(IntPtr c) { return SendMessage(c,0x00F0,IntPtr.Zero,IntPtr.Zero).ToInt32()==1; }
    public static void Click(IntPtr c) {
        // Send the standard default button notification on custom nsDialogs pages.
        bool sent = GetDlgCtrlID(c)==1
          ? PostMessage(GetParent(c),0x0111,(IntPtr)1,c)
          : PostMessage(c,0x00F5,IntPtr.Zero,IntPtr.Zero);
        if(!sent) throw new InvalidOperationException("Button click failed");
    }
}
'@
$wizard = Start-Process -FilePath $Setup -ArgumentList "/PORTABLE /D=$target" -WindowStyle Hidden -PassThru
function Find-OrionWizardControl([string]$Label, [int]$Seconds=18) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if ($wizard.HasExited) { throw "Setup exited before $Label" }
        $handle = [OrionSetupTest]::Find($wizard.Id,$Label)
        if ($handle -ne [IntPtr]::Zero) { return $handle }
        Start-Sleep -Milliseconds 180
    }
    throw "Setup did not show $Label"
}
try {
    Write-Output "Testing wizard in $target"
    [OrionSetupTest]::Click((Find-OrionWizardControl 'Next'))
    Start-Sleep -Milliseconds 550
    [OrionSetupTest]::Click((Find-OrionWizardControl 'Next'))
    foreach ($name in @('Create a desktop shortcut','Add Orion Harness to the Start menu')) {
        $box = Find-OrionWizardControl $name
        if (-not [OrionSetupTest]::Checked($box)) { throw "$name not checked by default" }
        Write-Output "Checked by default · $name"
        [OrionSetupTest]::Click($box)
        Start-Sleep -Milliseconds 220
        if ([OrionSetupTest]::Checked($box)) { throw "$name cannot be cleared" }
    }
    Start-Sleep -Milliseconds 500
    [OrionSetupTest]::Click((Find-OrionWizardControl 'Install'))
    $launch = Find-OrionWizardControl 'Launch Orion Harness' 150
    if ([OrionSetupTest]::Checked($launch)) { [OrionSetupTest]::Click($launch) }
    Start-Sleep -Milliseconds 220
    if ([OrionSetupTest]::Checked($launch)) { throw 'Could not clear Launch option.' }
    [OrionSetupTest]::Click((Find-OrionWizardControl 'Finish'))
    if (-not $wizard.WaitForExit(7000) -or $wizard.ExitCode -ne 0) { throw 'Setup did not finish normally.' }
    if (-not (Test-Path -LiteralPath (Join-Path $target 'Orion Harness.exe'))) { throw 'Application was not installed.' }
    if (Test-Path -LiteralPath (Join-Path $target 'Uninstall Orion Harness.exe')) { throw 'Portable flag not respected.' }
    Write-Output 'Installer wizard passed.'
} finally {
    if (-not $wizard.HasExited) { $wizard.Kill(); $wizard.WaitForExit(5000) | Out-Null }
}
