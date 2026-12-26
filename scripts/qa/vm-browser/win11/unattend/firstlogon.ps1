# Runs once at first logon, from the unattend ISO. Installs virtio drivers and OpenSSH, turns off sleep and lock.
# build.sh replaces __SSH_PUBKEY__ with the host's public key.
$ErrorActionPreference = 'Continue'
Start-Transcript -Path C:\firstlogon.log -Force
# Drivers from the virtio-win ISO (network, GPU, input), found by drive scan.
foreach ($d in 'D','E','F','G','H') {
  if (Test-Path ($d + ':\NetKVM\w11\ARM64\netkvm.inf')) {
    pnputil /add-driver ($d + ':\NetKVM\w11\ARM64\netkvm.inf') /install
    if (Test-Path ($d + ':\viogpudo\w11\ARM64\viogpudo.inf')) { pnputil /add-driver ($d + ':\viogpudo\w11\ARM64\viogpudo.inf') /install }
    if (Test-Path ($d + ':\vioinput\w11\ARM64\vioinput.inf')) { pnputil /add-driver ($d + ':\vioinput\w11\ARM64\vioinput.inf') /install }
    break
  }
}
# Wait for the network (QEMU user-net gateway is 10.0.2.2).
for ($i = 0; $i -lt 60; $i++) { if (Test-Connection -Count 1 -Quiet 10.0.2.2) { break }; Start-Sleep 2 }
powercfg /change standby-timeout-ac 0; powercfg /change monitor-timeout-ac 0; powercfg /hibernate off
reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\Personalization" /v NoLockScreen /t REG_DWORD /d 1 /f
# OpenSSH server. The Win32-OpenSSH release zip first (a few seconds); the Windows capability (Windows Update, minutes to never
# on a loaded host: it stalled for 15+ min in the first build) only as the fallback.
try {
  $zip = 'C:\Windows\Temp\OpenSSH-ARM64.zip'
  Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Uri 'https://github.com/PowerShell/Win32-OpenSSH/releases/latest/download/OpenSSH-ARM64.zip' -OutFile $zip
  Expand-Archive $zip 'C:\Program Files' -Force
  & 'C:\Program Files\OpenSSH-ARM64\install-sshd.ps1'
} catch { Write-Host "zip install failed: $_" }
if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) { Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0 }
Set-Service sshd -StartupType Automatic; Start-Service sshd
New-NetFirewallRule -Name sshd -DisplayName 'OpenSSH' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22 -ErrorAction SilentlyContinue
New-ItemProperty -Path 'HKLM:\SOFTWARE\OpenSSH' -Name DefaultShell -Value 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -PropertyType String -Force
New-Item -ItemType Directory -Force C:\ProgramData\ssh | Out-Null
$ak = 'C:\ProgramData\ssh\administrators_authorized_keys'
Set-Content -Path $ak -Value '__SSH_PUBKEY__' -Encoding ascii
icacls $ak /inheritance:r /grant 'Administrators:F' /grant 'SYSTEM:F'
Restart-Service sshd
New-Item -ItemType File -Force C:\firstlogon.done | Out-Null
Stop-Transcript
