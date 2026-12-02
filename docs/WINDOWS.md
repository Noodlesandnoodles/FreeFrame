# Install FreeFrame from a Windows laptop

Written for a 2023+ Samsung on Tizen 9 (tested path: QN85Q60C class TVs). Plan on 30–45 minutes the first time;
updates later take about a minute. The laptop and TV must be on the same Wi-Fi.

You'll type commands in **PowerShell** (Start → type "PowerShell" → open it).

## 1. Install Python

1. Download Python 3.12 or newer from <https://www.python.org/downloads/windows/>.
2. In the installer, **tick "Add python.exe to PATH"**, then Install Now.
3. Check in PowerShell: `py --version` should print `Python 3.12…` or newer.

(Node.js is only needed to run the browser preview or the checks, not to install on the TV.)

## 2. Unzip FreeFrame

Unzip `freeframe.zip` to, for example, `C:\freeframe`. In PowerShell:

```powershell
cd C:\freeframe
```

## 3. Your settings (optional: you can also set these on the TV later)

```powershell
py scripts\configure.py
notepad config.properties
```

Fill in `tmdb_key=` (free from <https://www.themoviedb.org/settings/api>: make an account, request an API key,
copy the "API Key" or the "API Read Access Token"). Leave latitude/longitude empty and the TV's time zone picks your
city, or put in your own. Add `hide_services=` for any service you don't pay for (e.g. `prime,max`). Save and close.

You can skip this step: FreeFrame's **Settings** tab on the TV lets you type the key and pick your city there.

## 3b. Pictures for the frame (optional)

```powershell
py scripts\get_art.py
```

This downloads 15 public-domain paintings (scenic views, nature and portraits). For your own photos, copy them into
the **`photos\`** folder in the project — that folder is read every time you push. Skip both and the frame shows the
bundled wallpapers.

## 4. Turn on Developer Mode on the TV

1. Find your laptop's IP: in PowerShell run `ipconfig` and note the **IPv4 Address** of your Wi-Fi adapter
   (like `192.168.1.23`).
2. On the TV: open **Apps**, then on the remote press **1 2 3 4 5**. (Samsung's Smart Remote has no number keys:
   press its **123** / color button for the on-screen number pad.)
3. Turn **Developer mode** **On**, enter the laptop's IP in **Host PC IP**, OK.
4. **Restart the TV**: hold the power button on the remote until the Samsung logo appears.
5. Find the TV's IP: Settings → General (or Connection) → Network → Network Status → IP Settings. Write it down
   (like `192.168.1.50`).

## 5. Install Tizen Studio (Samsung's free tools — only to make your certificate)

1. Download **Tizen Studio with IDE installer** for Windows 64-bit from
   <https://developer.tizen.org/development/tizen-studio/download>. Install to the default `C:\tizen-studio`.
2. When it finishes, the **Package Manager** opens (or run `C:\tizen-studio\package-manager\package-manager.exe`).
3. In **Extension SDK**, install **Samsung Certificate Extension** and **TV Extensions** (the newest TV one).
   Accept the Java prompt if it asks.

## 6. Connect Tizen Studio to the TV

1. Open **Device Manager** (`C:\tizen-studio\tools\device-manager\bin\device-manager.exe`).
2. **Remote Device Manager** → **+** → Name `MyTV`, IP = the TV's IP, Port `26101` → Add → flip its switch **On**.
3. The TV shows up in the list as connected. (If not: Developer mode on? Host PC IP = your laptop? TV restarted?)

## 7. Make your Samsung certificate (once)

1. Open Tizen Studio → **Tools → Certificate Manager**.
2. **+** → choose **Samsung** → **TV** → profile name **`FreeFrame`**.
3. **Create a new author certificate**: any name, a password you'll remember. Next.
4. **Sign in with your Samsung account** in the browser window that opens (this is the 2023+ step).
5. **Distributor certificate**: privilege **Public**; for the DUID choose **Read devices currently connected**
   (your TV from step 6 fills in). Next, sign in again if asked, Finish.
6. The `FreeFrame` profile now has a check mark as the active profile.

## 8. Build, sign and install

```powershell
cd C:\freeframe
py scripts\windows_build.py --sign FreeFrame
py scripts\install_tv.py 192.168.1.50
```

(Use your TV's IP.) It copies FreeFrame to the TV, installs it, and opens it.

## 9. Make it feel like the home screen

- **Apps row:** on the TV press Home, go to FreeFrame, press Down → **Move**, and put it first.
- **Turn on into FreeFrame:** Settings → General → (Smart Features or Start Screen Options) → **Autorun Last App** → On.
  Leave FreeFrame open when you turn the TV off and it comes back to it.
- **Back to Samsung's screen any time:** press **Back 5 times** on FreeFrame's home. Samsung's own home screen
  (and its settings, Ambient/Art etc.) is untouched; uninstalling FreeFrame removes it completely.

## Updating later

One command does everything — settings, photos, build, sign, install:

```powershell
py scripts\push.py 192.168.68.107
```

After the first run it remembers the address, so later it's just `py scripts\push.py`. Use this whenever you add or
remove photos, change `config.properties`, or get a new FreeFrame version. It always signs with the same `FreeFrame`
profile, which the TV requires for updates.

Add `--skip-photos` to leave the picture frame alone, or `--no-install` to build without sending it.

## If something goes wrong

| What you see | Fix |
|---|---|
| `Couldn't reach the TV on port 26101` | Developer mode on, Host PC IP = laptop's IPv4, TV restarted. Turn Device Manager's switch **off** while `install_tv.py` runs (only one tool can talk to the TV at a time). Wait a minute after the TV restarts. |
| `Signing didn't work` | In Certificate Manager the profile must be named exactly `FreeFrame` and be active. |
| `signed with another certificate` | Remove FreeFrame on the TV (Apps → Settings → FreeFrame → Delete) and install again. |
| `download failed[116]` | The TV is out of storage: Settings → Support → Device Care → Manage Storage, delete unused apps, restart. |
| Installed, but no weather or picks | The TV needs internet; for picks, check `tmdb_key` in `config.properties` and rebuild (step 8). |

To remove FreeFrame: `py scripts\install_tv.py 192.168.1.50 --uninstall`, or delete it from the TV's Apps settings.
