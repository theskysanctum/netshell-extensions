# NetStar Disc Builder

Makes the discs the **Disc Loader** reads, and a few other disc images for burning or for an
emulator. It is a front end for three command-line tools, and it does not ship any of them.

## Loader discs

The main job turns a folder of games into a disc in the loader's own shape: one folder per platform
key, and inside it one folder per game with `root`, `emu`, `rom` and the ROM itself.

Put the games in a folder by platform key, using the same keys as NetStar Shell's ROM folders:

```
MyDisc/
  megadrive/
    Sonic The Hedgehog (USA, Europe).md
    Sonic 3D Blast (USA, Europe, Korea) (En).md
  snes/
    Sonic Blast Man (USA).sfc
```

Pick that folder, and the job writes:

```
<disc>/megadrive/Sonic The Hedgehog (USA, Europe)/root, emu, rom, Sonic The Hedgehog (USA, Europe).md
<disc>/megadrive/Sonic 3D Blast (USA, Europe, Korea) (En)/root, emu, rom, …
<disc>/snes/Sonic Blast Man (USA)/root, emu, rom, Sonic Blast Man (USA).sfc
```

Then mount or burn the result and the loader shows one collection per platform, with one disc per
game. Two jobs do this:

| Job | Result |
| --- | --- |
| Loader disc → ISO | `<source>.iso` from a staged tree, with xorriso |
| Loader disc → folder | `<source>-disc/` in the output folder, for any burner or a folder the loader can read |

A folder that is not a platform key is refused with its name, because the loader would not know
which emulator to use. A game name over 64 characters is refused too, because a Joliet disc cannot
hold it.

## The other jobs

| Job | Source | Result |
| --- | --- | --- |
| Folder → ISO | any folder | `<folder>.iso` |
| Folder → Xbox ISO | a game folder with its `default.xbe` | `<folder>.iso` |
| Disc image → CHD | an `.iso`, `.cue`, `.gdi` or `.bin` | `<image>.chd` |
| DVD CHD → ISO | a CHD made from a DVD image | `<image>.iso` |
| CD CHD → CUE/BIN | a CHD made from a CD image | `<image>.cue` and its `.bin` files |
| GameCube/Wii image → RVZ | an ISO, GCM, WBFS, GCZ, WIA or RVZ | `<image>.rvz`, with zstd level 5 and 128 KiB blocks |

The label is used for the ISO's volume name, and it is cleaned to A–Z, 0–9 and `_`. A CUE or a GDI
goes to `chdman createcd`; anything else goes to `chdman createdvd`.

## The tools

Each tool is looked for in this extension's `tools` folder first, then on the PATH.

| Tool | What it makes | Where it comes from |
| --- | --- | --- |
| `xorriso` | An ISO9660 + Joliet image from a folder | GNU xorriso. On Windows the MSYS2 build from [dEajL3kA/xorriso-win32](https://github.com/dEajL3kA/xorriso-win32/releases) works; see below for where to put it |
| `extract-xiso` | An Xbox XISO from a folder | [XboxDev/extract-xiso releases](https://github.com/XboxDev/extract-xiso/releases), the Win64 build |
| `chdman` | A CHD from an ISO or a CUE/BIN, and back again | MAME's release package, beside `mame.exe` |
| `DolphinTool` | An RVZ from a GameCube or Wii image | Dolphin's own Windows package: Get tools takes `DolphinTool.exe` out of it |

Dolphin has no releases on GitHub, so its own download page is read for the newest Windows x64
`.7z`, and Windows' own `tar` opens it (7-Zip is used only if that fails). Only `DolphinTool.exe`
is kept, so no Dolphin install is needed. If you already have a Dolphin, **Choose…** on the
DolphinTool row points at its copy and the path is remembered.

The window says which of the three it cannot find. **Get tools** fetches the ones that are missing
from their own newest release: the MSYS2 xorriso zip, the release zip of extract-xiso, MAME's
Windows package (only `chdman.exe` is kept), and Dolphin's Windows package (only `DolphinTool.exe`
is kept). Each goes into this extension's `tools`
folder, and the progress shows in the log. The chdman download is about 84 MB. Nothing is written
outside the tools folder and the output folder you pick. The loader-disc folder job needs no tool
at all.

### A Cygwin or MSYS build of xorriso

The builds that come with `msys-2.0.dll` or `cygwin1.dll` need their own small tree: the DLLs
find their `/c` or `/cygdrive` mount from the folder two levels above `usr/bin`, and that folder
needs an `etc/fstab`. Put the whole thing in the extension's tools folder like this:

```
tools/msys64/usr/bin/xorriso.exe
 tools/msys64/usr/bin/msys-2.0.dll   (and the other DLLs from the package)
tools/msys64/etc/fstab              ->  none / cygdrive binary,posix=0,noacl,user 0 0
```

A Cygwin build goes in `tools/cygwin64/bin/xorriso.exe` in the same way. The extension looks in
these places as well as `tools/xorriso.exe` and the PATH, and it gives such a tool its own form
of path (`/c/...` for MSYS, `/cygdrive/c/...` for Cygwin), so you can keep typing Windows paths.

A plain native Windows build that sits alone in `tools/` needs none of this. Do not use the
rhaslund build: it stops with a heap error when the image asks for Joliet names.

## Run it

The window opens from the **Disc Builder** tile on NetStar Shell's Extensions tab, or alone with `npm
start` in this folder.

A build prints the tool's own words in the log, and the result line names the file and its size.

## Tests

There is no test command. `node --check` on the files, then a live run, is the check. A tool that is
missing says so before any run starts.
