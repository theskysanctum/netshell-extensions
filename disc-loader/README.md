# NetStar Disc Loader

Reads the disc in a drive and starts its ROM with the emulator that the disc's platform asks for.

## The disc

A drive counts as a disc when its root holds three files:

| File | Holds |
| --- | --- |
| `root` | Nothing is read. Its presence marks the drive as a disc this loader owns. |
| `emu` | One platform key, in NetStar Shell's ROM folder scheme: `psx`, `saturn`, `gamecube`, `dreamcast`, `ps2`, `mega-cd`… |
| `rom` | One line: the ROM file, relative to the disc root. |

```
D:\
  root
  emu        psx
  rom        Crash Bandicoot (USA).chd
  Crash Bandicoot (USA).chd
```

## Collections

A disc can sit at the drive root or inside folders. The drive is read whole, so a folder can hold
several discs, and those nested folders are a collection named after the folder that holds them:

```
D:\
  root / emu / rom        one disc at the root
  Platformers\
    Crash\  root, emu, rom
    Spyro\  root, emu, rom
  Platformers\PS1\
    MediEvil\  root, emu, rom
```

That shows as two collection headings, `Platformers` and `Platformers / PS1`, with the discs under
each. The scan stops four folders down and after 2,000 folders, so a large drive stays quick.

A platform key that the platform table does not know, a missing file, a missing emulator or a ROM
that is not on the disc is said on the disc's own card; that disc does not start.

The key picks the emulator through `netstar-core`: the emulator it maps the platform to, or
RetroArch with the platform's core. What is installed is read from disk, so an emulator that was not
there at the last scan is found on the next one. NetStar Shell's own emulators folder is searched too:
`emulatorsRoot` in `%APPDATA%\netstar-shell\gaming.json`, one level into it, the same place Settings →
Advanced names and NetStar Store installs into. An emulator picked by hand for a platform in
NetStar Shell's registry (`%APPDATA%\NetStar ROMs\emulators.json`) wins, as it does in the launcher.

## Run it

The window opens from the **Disc Loader** tile on NetStar Shell's Extensions tab, or alone with
`npm start` in this folder.

## When the drives are read

The drives are read when the window opens, on **Refresh**, and when the window gets the focus. A
drive that comes or goes also starts a read: the window checks the drive letters and each root's
`root` marker every 5 seconds, which is a handful of checks, not a walk. A folder that changes inside
a drive that is already there waits for **Refresh** or the focus, so a big drive is never walked on a
timer.

## Tests

`NETSTAR_DISC_ROOT` points the scan at one folder instead of the drives, which is how the format is
tried without a disc:

```bash
NETSTAR_DISC_ROOT=C:/tmp/disc npm start
```

It is a test seam, not a setting: the window shows `Folder` in place of a drive letter.

There is no test command. `node --check` on the files, then a live run, is the check.
