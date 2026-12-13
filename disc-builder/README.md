# NetShell Disc Builder

Makes a disc image you can burn or hand to an emulator, from a folder or from another image. It is a
front end for three command-line tools, and it does not ship any of them.

## The tools

Each tool is looked for in this extension's `tools` folder first, then on the PATH.

| Tool | What it makes | Where it comes from |
| --- | --- | --- |
| `xorriso` | An ISO9660 + Joliet image from a folder | GNU xorriso; on Windows, an MSYS2 install (`pacman -S xorriso`) or a Windows build from the xorriso project |
| `extract-xiso` | An Xbox XISO from a folder | [XboxDev/extract-xiso releases](https://github.com/XboxDev/extract-xiso/releases), the Win64 build |
| `chdman` | A CHD from an ISO or a CUE/BIN, and back again | MAME's release package, beside `mame.exe` |

The window says which of the three it cannot find. Nothing is downloaded here, and nothing is
written outside the output folder you pick.

## The jobs

| Job | Source | Result |
| --- | --- | --- |
| Folder → ISO | a folder | `<folder>.iso` |
| Folder → Xbox ISO | a game folder with its `default.xbe` | `<folder>.iso` |
| Disc image → CHD | an `.iso`, `.cue`, `.gdi` or `.bin` | `<image>.chd` |
| DVD CHD → ISO | a CHD made from a DVD image | `<image>.iso` |
| CD CHD → CUE/BIN | a CHD made from a CD image | `<image>.cue` and its `.bin` files |

The label is used for the ISO's volume name, and it is cleaned to A–Z, 0–9 and `_` because a volume
name cannot hold much else. A CUE or a GDI goes to `chdman createcd`; anything else goes to
`chdman createdvd`.

## Run it

The window opens from the **Disc Builder** tile on NetShell's Extensions tab, or alone with `npm
start` in this folder.

A build prints the tool's own words in the log, and the result line names the file and its size.

## Tests

There is no test command. `node --check` on the files, then a live run, is the check. A tool that is
missing says so before any run starts.
