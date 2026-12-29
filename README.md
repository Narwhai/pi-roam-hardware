# Hardware load

Your machine's CPU and GPU load and temperatures in the title bar of every page, to the left of the usage limits. Each
figure is the load over the last second and the temperature: `CPU 12% · 46°`, `GPU 3% · 41°`. Yellow when the CPU
reaches 80 °C or the GPU 85 °C, red at 90 °C and 95 °C. Press it for every figure: the CPU's load and temperature, the
memory in use, and the GPU's load, temperature and memory.

It shows the machine the Pi runs on, read by the server, so a phone or another computer shows the same figures as the
Pi's own screen.

Only owners of this Pi see it.

## Where the numbers come from

On Linux, from the kernel's own files, read once a second while a page is open:

| Figure | Source |
| --- | --- |
| CPU load | `/proc/stat`, the share of the last second's jiffies that weren't idle |
| CPU temperature | the `k10temp`, `zenpower` or `coretemp` chip in `/sys/class/hwmon` (AMD's Tctl, Intel's package); another chip with a sensor named like a CPU's; nothing when there is none |
| Memory | `/proc/meminfo`, by what the kernel says is available |
| GPU | the first card in `/sys/class/drm` with a `gpu_busy_percent` (AMD's `amdgpu`): its load, its edge temperature and its memory in use; else `nvidia-smi`, if it is installed: its load, temperature and memory |

Intel's GPUs don't say how busy they are there, so they aren't shown. Without `/proc/stat` (a Mac), the CPU's load is
the one-minute load average over every core, and the rest is left out. Nothing is stored.

## Develop

Needs Node 26 (Pi's own works: `PATH=~/.local/share/pi/install/current/node/bin:$PATH`). `node_modules` links to
the installed Pi release, as `pi-roam-limits` does: with a copy of Pi Roam inside this folder, the tests refuse the
title bar's import.

```sh
npm run format
npm run check
npm test
npm run test:browser   # also the title bar in Chrome or Chromium (CHROMIUM_BIN), screenshots in /tmp/pi-roam-shots
```

`read.ts` reads the machine; its sums are over the files' text, which `test/read.test.ts` hands it. `server.ts` reads
once a second while any page holds the reading. `web.tsx` is the title bar's item and its popover.
