#!/usr/bin/env bash
# Windows 11 arm64 test VM on hoth: QEMU + HVF, unattended install, SSH + CDP reachable from the host.
#
#   win-vm.sh fetch      download the Windows 11 arm64 ISO (needs a fresh link from microsoft.com, see below) and virtio-win
#   win-vm.sh build      create disk + unattend ISO, run the unattended install, wait until SSH answers, then power off
#   win-vm.sh start      boot the installed VM in the background (PID in $VM_DIR/qemu.pid)
#   win-vm.sh stop       ACPI shutdown, then kill by recorded PID only
#   win-vm.sh edge       start Edge with remote debugging (then: win-vm.sh tunnel, CDP_URL=http://127.0.0.1:9333)
#   win-vm.sh status | shot OUT.png | keys CHORD | type TEXT | click X Y | ssh [cmd...] | tunnel
#
# Everything big lives in $VM_DIR (default $HOME/vms/win11-arm64), outside any repo.
# The ISO link from microsoft.com/software-download/windows11arm64 is time-limited: open the page in Agent Brave,
# choose "Windows 11 (multi-edition ISO for Arm64)" + English, and pass the link as WIN_ISO_URL, or put the file at
# $VM_DIR/iso/Win11_arm64.iso yourself.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
VM_DIR="${VM_DIR:-$HOME/vms/win11-arm64}"
CPUS="${CPUS:-8}"; MEM="${MEM:-8192}"; DISK_GB="${DISK_GB:-96}"
RES_X="${RES_X:-1600}"; RES_Y="${RES_Y:-900}"
SSH_PORT="${SSH_PORT:-2222}"
# ramfb works with the in-box display driver (used during install, 800x600); virtio-gpu-pci needs the viogpudo driver, which firstlogon.ps1 installs, so `start` defaults to it (verified 1600x900).
GPU_DEV="${GPU_DEV:-}"
export GUEST_W="${GUEST_W:-$RES_X}" GUEST_H="${GUEST_H:-$RES_Y}"
QEMU_SHARE="$(dirname "$(readlink -f "$(command -v qemu-system-aarch64)")")/../share/qemu"
KEY="$VM_DIR/id_ed25519"
PIDF="$VM_DIR/qemu.pid"; QMP="$VM_DIR/qmp.sock"
mkdir -p "$VM_DIR/iso"

ssh_opts=(-i "$KEY" -p "$SSH_PORT" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=5)

running() { [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; }

qemu_run() { # $1 = install|run
  running && { echo "already running (pid $(cat "$PIDF"))"; return; }
  rm -f "$QMP"
  [ -f "$VM_DIR/vars.fd" ] || cp "$QEMU_SHARE/edk2-arm-vars.fd" "$VM_DIR/vars.fd"
  local extra=()
  if [ "$1" = run ] && [ -n "${ATTACH_UNATTEND:-}" ]; then   # rerun firstlogon.ps1 by hand on an existing disk
    extra+=(-drive "if=none,id=cd1,media=cdrom,readonly=on,file=$VM_DIR/iso/unattend.iso" -device usb-storage,drive=cd1)
  fi
  if [ "$1" = install ]; then
    extra+=(-drive "if=none,id=cd0,media=cdrom,readonly=on,file=$VM_DIR/iso/Win11_arm64.iso" -device usb-storage,drive=cd0,bootindex=1
            -drive "if=none,id=cd1,media=cdrom,readonly=on,file=$VM_DIR/iso/unattend.iso" -device usb-storage,drive=cd1)
  fi
  qemu-system-aarch64 \
    -machine virt,highmem=on -accel hvf -cpu host -smp "$CPUS" -m "$MEM" \
    -drive if=pflash,format=raw,readonly=on,file="$QEMU_SHARE/edk2-aarch64-code.fd" \
    -drive if=pflash,format=raw,file="$VM_DIR/vars.fd" \
    -device qemu-xhci -device usb-kbd -device usb-tablet \
    -device nvme,drive=sys,serial=tcwin0,bootindex=0 -drive if=none,id=sys,format=qcow2,file="$VM_DIR/disk.qcow2" \
    -drive if=none,id=vio,media=cdrom,readonly=on,file="$VM_DIR/iso/virtio-win.iso" -device usb-storage,drive=vio \
    -device "${GPU_DEV:-$([ "$1" = install ] && echo ramfb || echo "virtio-gpu-pci,xres=$RES_X,yres=$RES_Y")}" \
    -netdev "user,id=n0,hostfwd=tcp:127.0.0.1:$SSH_PORT-:22" -device virtio-net-pci,netdev=n0 \
    -rtc base=localtime \
    -qmp "unix:$QMP,server,nowait" -display none -daemonize -pidfile "$PIDF" \
    "${extra[@]}"
  echo "qemu pid $(cat "$PIDF")"
}

wait_ssh() { # seconds
  local end=$((SECONDS + $1))
  while [ $SECONDS -lt $end ]; do
    ssh "${ssh_opts[@]}" tester@127.0.0.1 'echo ok' 2>/dev/null | grep -q ok && return 0
    sleep 10
  done
  return 1
}

case "${1:-}" in
  fetch)
    [ -f "$VM_DIR/iso/Win11_arm64.iso" ] || { [ -n "${WIN_ISO_URL:-}" ] && curl -fSL -o "$VM_DIR/iso/Win11_arm64.iso" "$WIN_ISO_URL"; }
    [ -f "$VM_DIR/iso/virtio-win.iso" ] || curl -fSL -o "$VM_DIR/iso/virtio-win.iso" https://fedorapeople.org/groups/virt/virtio-win/direct-downloads/stable-virtio/virtio-win.iso
    ls -l "$VM_DIR/iso" ;;
  build)
    [ -f "$VM_DIR/iso/Win11_arm64.iso" ] && [ -f "$VM_DIR/iso/virtio-win.iso" ] || { echo "run: win-vm.sh fetch"; exit 1; }
    [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N '' -C tc-win-vm -f "$KEY"
    rm -rf "$VM_DIR/unattend-src"; mkdir -p "$VM_DIR/unattend-src"
    cp "$HERE/unattend/autounattend.xml" "$VM_DIR/unattend-src/"
    sed "s|__SSH_PUBKEY__|$(cat "$KEY.pub")|" "$HERE/unattend/firstlogon.ps1" > "$VM_DIR/unattend-src/firstlogon.ps1"
    rm -f "$VM_DIR/iso/unattend.iso"
    hdiutil makehybrid -quiet -iso -joliet -default-volume-name UNATTEND -o "$VM_DIR/iso/unattend.iso" "$VM_DIR/unattend-src"
    rm -f "$VM_DIR/disk.qcow2" "$VM_DIR/vars.fd"
    qemu-img create -q -f qcow2 "$VM_DIR/disk.qcow2" "${DISK_GB}G"
    qemu_run install
    # "Press any key to boot from CD": tap Enter for the first 4 min (firmware start is slow on a loaded host; it was missed once and dropped to the EFI shell).
    for _ in $(seq 1 120); do python3 "$HERE/qmp.py" "$QMP" keys ret 2>/dev/null || true; sleep 2; done
    echo "installing (about 20-40 min); waiting for SSH"
    wait_ssh 5400 || { echo "SSH never answered; inspect with: win-vm.sh shot /tmp/x.png"; exit 1; }
    ssh "${ssh_opts[@]}" tester@127.0.0.1 'Get-Content C:\firstlogon.log -Tail 5; (Get-CimInstance Win32_OperatingSystem).Caption'
    echo "build OK; shutting down"; "$0" stop ;;
  start) qemu_run run ;;
  stop)
    running || { echo "not running"; exit 0; }
    ssh "${ssh_opts[@]}" tester@127.0.0.1 'Stop-Computer -Force' 2>/dev/null || true
    for _ in $(seq 1 30); do running || break; sleep 2; done
    if running; then kill "$(cat "$PIDF")"; fi   # the recorded PID only, never by name
    rm -f "$PIDF"; echo stopped ;;
  status) running && echo "running pid $(cat "$PIDF")" || echo stopped ;;
  shot) python3 "$HERE/qmp.py" "$QMP" shot "$2" ;;
  keys) python3 "$HERE/qmp.py" "$QMP" keys "$2" ;;
  type) python3 "$HERE/qmp.py" "$QMP" type "$2" ;;
  click) python3 "$HERE/qmp.py" "$QMP" click "$2" "$3" ;;
  ssh) shift; ssh "${ssh_opts[@]}" tester@127.0.0.1 "$@" ;;
  edge) # start Edge with CDP on guest loopback (GUEST_CDP_PORT) in the logged-in desktop session (a scheduled task, because ssh runs in session 0)
    shift; ssh "${ssh_opts[@]}" tester@127.0.0.1 "\$e = (Get-Item 'C:\\Program Files*\\Microsoft\\Edge\\Application\\msedge.exe').FullName | Select-Object -First 1; \$a = New-ScheduledTaskAction -Execute \$e -Argument '--remote-debugging-port=${GUEST_CDP_PORT:-9222} --user-data-dir=C:\\tcedge --no-first-run --disable-features=msEdgeSidebarV2 about:blank'; Register-ScheduledTask -Force -TaskName tcedge -Action \$a -Principal (New-ScheduledTaskPrincipal -UserId tester -LogonType Interactive -RunLevel Highest) | Out-Null; Start-ScheduledTask tcedge; \$e" ;;
  tunnel) # CDP guest 9222 -> hoth 9333 (-L); hoth game server $HOST_GAME_PORT (default 7111) -> guest localhost:4173 (-R, a secure context); hoth dev server $HOST_DEV_PORT (default 7125) -> guest localhost:4174. Foreground.
    exec ssh "${ssh_opts[@]}" -N -L 9333:127.0.0.1:${GUEST_CDP_PORT:-9222} -R "4173:127.0.0.1:${HOST_GAME_PORT:-7111}" -R "4174:127.0.0.1:${HOST_DEV_PORT:-7125}" tester@127.0.0.1 ;;
  *) sed -n '2,12p' "$0"; exit 2 ;;
esac
