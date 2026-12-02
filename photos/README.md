# Drop your photos here

Put family photos, holiday pictures, anything you want on the TV's picture frame into this folder.
Subfolders are fine. Then, from the project root:

    py scripts\push.py

That picks up what's here, rebuilds FreeFrame and installs it on the TV. Takes about a minute.

**What works:** `.jpg`, `.jpeg`, `.png`, `.webp`

**iPhone photos (.heic) do not work** — the TV can't read that format. Two ways round it:

- Stop the iPhone making them: **Settings -> Camera -> Formats -> Most Compatible**. New photos become JPEG.
- Convert the ones you already have: open them in the Windows Photos app and **Save as** JPEG, or
  email/AirDrop them to yourself, which usually converts them on the way.

**Good pictures for a TV frame:** landscape (wider than tall) at about 1920x1080 or larger. Portrait photos
work, but get cropped to the frame's landscape window, from nearer the top so faces stay in view.
Very large files (over about 6 MB) load slowly on the TV; the script warns you about those.

**Removing a photo:** delete it from this folder and run `py scripts\push.py` again. It disappears from the TV.
Paintings downloaded with `get_art.py` are left alone -- this folder only controls your own photos.
