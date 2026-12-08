# Installing, updating, removing

Builds are on the releases page: <https://github.com/faboshka/napkid/releases>. Each release holds:

| System | File | What it is |
|---|---|---|
| Windows | `.exe` | Installer for your user account. It asks for no administrator rights. |
| Windows | `.zip` with `win` in its name | The app as a folder. Nothing is installed. |
| macOS | `.dmg` or `.zip` with `mac-arm64` in its name | For a Mac with Apple silicon. |
| macOS | `.dmg` or `.zip` with `mac-x64` in its name | For a Mac with an Intel processor. |
| Linux | `.deb` | Debian package. The recommended way on Debian, Ubuntu, and relatives. |
| Linux | `.AppImage` | One file that runs without installation, where the system allows it (see below). |

`SHA256SUMS.txt` lists the checksum of every file, for comparing after the download.
`THIRD-PARTY-NOTICES.txt` holds the license notices of everything that is built into the app; the same
file is inside every build. The file whose name begins with `napkid-migrate` is no part of the app:
it is the program that turns a GitHub Project into a workspace
([migrating from GitHub](migrating-from-github.md)).

## Unsigned builds

The builds are not signed with a certificate of a software publisher and are not notarized by Apple.
Each system warns about such a program before it starts it for the first time. The steps for macOS
below were tried on macOS 27 with Apple silicon. Those for Windows and Linux are the usual ones; the
wording of the warnings differs between versions of a system.

Take builds from the releases page only, and compare the checksum when in doubt.

### Comparing a checksum

`SHA256SUMS.txt` has one line for each file of the release: the checksum, then the name. Work out
the checksum of the file you downloaded, with its name in the place of `FILE`, and compare it
with that line. Capital and small letters make no difference.

| System | Command |
|---|---|
| Windows, in PowerShell | `Get-FileHash FILE -Algorithm SHA256` |
| macOS | `shasum -a 256 FILE` |
| Linux | `sha256sum FILE` |

A file whose checksum differs is not the one of the release. Take it from the releases page again.

## Windows

1. Download the `.exe` file and start it.
2. Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**.
3. The installer puts napkid into your user account, with an entry in the Start menu.

On a computer that is managed by an organization, a policy may block unsigned programs, and then
there is no **Run anyway**. Try the `.zip` file there: unpack it into a folder of your own and start
`napkid.exe` in it. If that is blocked too, only the administrator of the computer can allow the app.
Only a signed build would change this, and there is none.

The unpacked app keeps its preferences in your user profile, as the installed one does.

## macOS

1. Download the `.dmg` file for your processor. **About This Mac** in the Apple menu names it: a chip
   called Apple is Apple silicon.
2. Open the file and drag napkid into the Applications folder.
3. Start napkid. macOS refuses the first start. Its message is headed **"napkid" Not Opened** and
   says: "Apple could not verify "napkid" is free of malware that may harm your Mac or compromise
   your privacy." The app was downloaded, and Apple has not checked it. Choose **Done**, not
   **Move to Trash**.
4. Open Terminal and take the mark of the download off the app:

   ```sh
   xattr -dr com.apple.quarantine /Applications/napkid.app
   ```

5. Start napkid again. It opens.

The command removes the mark that macOS puts on everything that was downloaded, from this one app,
and changes nothing else. Use it only on a build from the releases page of napkid, whose checksum
you can compare. This is needed once for each version that you install.

Some versions of macOS offer another way after the refused start: **Open Anyway**, for napkid,
under **Privacy & Security** in **System Settings**. Where it is offered it does the same. On
macOS 27 it was not offered.

If macOS says instead that napkid is damaged, or napkid ends at once with "quit unexpectedly", the
file is not a whole build. Take it from the releases page again and compare its checksum; a build
that was made for a pull request before version 1.0.0 was released is one that never was whole.

## Linux

Debian package:

```sh
sudo apt install ./napkid-<version>-linux-<processor>.deb
```

Then start napkid from the applications menu, or as `napkid` in a terminal.

AppImage: make the file executable and start it.

```sh
chmod +x napkid-<version>-linux-<processor>.AppImage
./napkid-<version>-linux-<processor>.AppImage
```

On distributions that restrict unprivileged user namespaces, recent Ubuntu versions among them, the
AppImage does not start: the sandbox that protects the app needs them. napkid does not switch its
sandbox off, and starting it with the sandbox switched off is not supported. Use the Debian package
on such a system.

## Updating

napkid has no updater and never looks for updates.

1. Open the releases page. **Help > napkid Releases...** opens it in your browser, after asking.
2. Read the notes of the release. They say what changed and whether the format of the workspace
   changes with it.
3. Close napkid.
4. Install the newer build the same way as the first one. It takes the place of the older one.

Workspaces and preferences are not touched by an update. A workspace that a newer napkid has changed
to a newer format is refused by an older napkid, which writes nothing to it.

## Removing

| System | How |
|---|---|
| Windows, installed | **Settings > Apps > Installed apps**, napkid, **Uninstall**. |
| Windows, unpacked | Delete the folder. |
| macOS | Move napkid from the Applications folder to the Trash. |
| Linux, Debian package | `sudo apt remove napkid` |
| Linux, AppImage | Delete the file. |

Your workspaces are ordinary folders and stay where they are. The preferences of the app and its log
stay in your user profile: **Help > Open Log Folder** shows the `logs` folder, and the folder that
holds it is the one to delete when nothing of napkid is to remain.
