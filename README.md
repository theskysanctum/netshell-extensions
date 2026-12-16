# NetStar Extensions

Every NetStar Shell extension in one repository, one folder each. A folder is the extension's id, and it
holds the `extension.json` NetStar Shell reads plus the files the extension runs.

```
disc-loader/          extension.json, main.js, its page, its vendored core
```

## Install

NetStar Shell reads extensions from `%APPDATA%\NetStar Shell\Extensions\<id>\`. Copy a folder there, or run the
script, which copies every extension in this repository:

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

The Extensions tab in NetStar Shell draws one tile per folder. That tab needs no restart: reopen the
launcher and the tile is there.

A folder with the same id in `%APPDATA%\NetStar Shell\Extensions\` wins over anything else, so an install
of this repository is the copy NetStar Shell runs.

## What is here

| Folder | What it does |
| --- | --- |
| `disc-loader` | Reads the disc in a drive, or a folder of discs, and starts its ROM with the emulator its platform key asks for. |
| `disc-builder` | Builds a disc the disc loader reads (folder or ISO), and makes an Xbox ISO, a CHD or an RVZ with xorriso, extract-xiso, chdman and DolphinTool. |

Each extension's own README says what it needs and how its files are shaped.

## Adding another

Make a folder whose name is the id: lower case letters, digits, a dash or underscore. Put an
`extension.json` in it:

```json
{
  "name": "Hello",
  "description": "Answers a name with a greeting",
  "version": "1.0.0",
  "kind": "app",
  "glyph": "extension"
}
```

`kind` `app` needs a `package.json` and starts on NetStar Shell's Electron; `kind` `python` needs the
`entry` file (default `main.py`) and runs on the Python of this PC.
