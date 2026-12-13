# Tools

Put `xorriso.exe`, `extract-xiso.exe` and `chdman.exe` here, or keep them anywhere on the PATH.

A Cygwin or MSYS build of xorriso goes in its own tree, because it needs the DLLs and an
`etc/fstab` to find the drives: `tools/msys64/usr/bin/xorriso.exe` for an MSYS one, or
`tools/cygwin64/bin/xorriso.exe` for a Cygwin one. The extension looks in those places too.

No tool binary is committed to this repository: each one has its own licence and its own download.
The extension's README names the place each comes from.

A build writes only the image you asked for, into the output folder you choose; nothing is written
here.
