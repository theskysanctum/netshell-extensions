# NetShell Disc Builder

Makes the discs the **Disc Loader** reads, and a few other disc images for burning or for an
emulator. It is a front end for three command-line tools, and it does not ship any of them.

## Loader discs

The main job turns a folder of games into a disc in the loader's own shape: one folder per platform
key, and inside it one folder per game with `root`, `emu`, `rom` and the ROM itself.

Put the games in a folder by platform key, using the same keys as NetShell's ROM folders:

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

The label is used for the ISO's volume name, and it is cleaned to A–Z, 0–9 and `_`. A CUE or a GDI
goes to `chdman createcd`; anything else goes to `chdman createdvd`.

## The tools

Each tool is looked for in this extension's `tools` folder first, then on the PATH.

| Tool | What it makes | Where it comes from |
| --- | --- | --- |
| `xorriso` | An ISO9660 + Joliet image from a folder | GNU xorriso; on Windows, an MSYS2 install (`pacman -S xorriso`) or a Windows build from the xorriso project |
| `extract-xiso` | An Xbox XISO from a folder | [XboxDev/extract-xiso releases](https://github.com/XboxDev/extract-xiso/releases), the Win64 build |
| `chdman` | A CHD from an ISO or a CUE/BIN, and back again | MAME's release package, beside `mame.exe` |

The window says which of the three it cannot find. Nothing is downloaded here, and nothing is
written outside the output folder you pick. The loader-disc folder job needs no tool at all.

## Run it

The window opens from the **Disc Builder** tile on NetShell's Extensions tab, or alone with `npm
start` in this folder.

A build prints the tool's own words in the log, and the result line names the file and its size.

## Tests

There is no test command. `node --check` on the files, then a live run, is the check. A tool that is
missing says so before any run starts.
