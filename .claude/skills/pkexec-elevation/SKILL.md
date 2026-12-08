---
name: pkexec-elevation
description: Safely ask for admin (root) permission on Linux using the desktop password dialog. Use whenever a command needs admin rights (firewall, packages, systemctl, writing system files, opening privileged ports, etc.) and a graphical session is available. Prefer this over sudo with passwords.
---

# Request Admin Permission Safely (pkexec)

## What this skill does

When the agent needs to run a command that requires **admin/root** rights on a Linux desktop, it must **not** try to type or capture the password itself.

Instead it uses `pkexec`. This makes the normal system password dialog appear. The user types the password into that dialog only. The password never goes into the command line, shell history, or the agent’s context.

## When to use

Use this skill when:
- A command needs root (ufw, apt, systemctl, writing to /etc, opening ports < 1024, etc.)
- The machine has a graphical session (`DISPLAY` or `WAYLAND_DISPLAY` is set)

Do **not** use when:
- There is no graphical session (pure SSH / headless)
- The user already has a passwordless sudo rule and wants that instead

## How to do it

```bash
# Preferred – single command
pkexec ufw allow 3000/tcp

# Multiple commands
pkexec bash -c 'ufw allow 3000/tcp && ufw allow 3010/tcp && ufw reload'
```

What happens:
1. Polkit shows the normal desktop password dialog
2. User enters password (or cancels)
3. If approved, the command runs as root
4. Agent only sees the command output, never the password

## Never do this

```bash
# BAD – password visible / captured
echo "$PASSWORD" | sudo -S ...
sudo -S <<< "$PASSWORD" ...
```

## After the command

- Report only the result (success / error / output)
- If the user cancelled the dialog, treat it as a normal failure and ask what to do next
- Never claim you saw or stored the password

## Quick check before elevating

```bash
if [ -n "$WAYLAND_DISPLAY" ] || [ -n "$DISPLAY" ]; then
  # Safe to use pkexec
else
  # Tell the user a graphical session is needed, or fall back to interactive sudo
fi
```
