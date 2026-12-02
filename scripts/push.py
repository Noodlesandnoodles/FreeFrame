r"""Push FreeFrame to the TV: photos in, package built and signed, installed. One command.

    py scripts\push.py 192.168.68.107      # first time: give the TV's address
    py scripts\push.py                     # after that: it remembers

What it does, in order:
  1. reads config.properties into app/fmtv/config.js   (scripts/configure.py)
  2. mirrors the photos\ folder into the picture frame (scripts/get_art.py --sync)
  3. builds and signs dist/FreeFrame.wgt               (scripts/windows_build.py)
  4. installs it on the TV and opens it                (scripts/install_tv.py)

Use it whenever you add or remove photos, change config.properties, or get a new FreeFrame version.
Options: --profile NAME (certificate profile, default FreeFrame), --skip-photos, --no-install (build only).
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REMEMBER = ROOT / '.local' / 'push.json'


def remembered():
    try:
        return json.loads(REMEMBER.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}


def remember(ip, profile):
    REMEMBER.parent.mkdir(parents=True, exist_ok=True)
    REMEMBER.write_text(json.dumps({'ip': ip, 'profile': profile}, indent=2), encoding='utf-8')


def step(number, total, title, args):
    print('\n[%d/%d] %s' % (number, total, title))
    done = subprocess.run([sys.executable, str(ROOT / 'scripts' / args[0])] + args[1:], cwd=str(ROOT))
    if done.returncode != 0:
        sys.exit('\nStopped at step %d (%s). Fix the problem above, then run this again.' % (number, title))


def main(argv):
    saved = remembered()
    profile, skip_photos, install = saved.get('profile') or 'FreeFrame', False, True
    ip, rest = None, []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == '--profile' and i + 1 < len(argv):
            profile, i = argv[i + 1], i + 1
        elif a == '--skip-photos':
            skip_photos = True
        elif a == '--no-install':
            install = False
        elif a.startswith('-'):
            rest.append(a)
        else:
            ip = a
        i += 1
    if rest:
        sys.exit('Unknown option: %s. See the top of this file for what it accepts.' % ' '.join(rest))

    ip = ip or saved.get('ip')
    if install and not ip:
        sys.exit("Give the TV's address the first time, for example:\n    py scripts\\push.py 192.168.68.107\n"
                 "It's on the TV under Settings > General (or Connection) > Network > Network Status.")

    total = 4 - (1 if skip_photos else 0) - (0 if install else 1)
    n = 1
    step(n, total, 'Reading your settings', ['configure.py'])
    n += 1
    if not skip_photos:
        step(n, total, 'Checking the photos folder', ['get_art.py', '--sync'])
        n += 1
    step(n, total, 'Building and signing', ['windows_build.py', '--sign', profile])
    n += 1
    if install:
        print('\nIf this next step cannot reach the TV: switch MyTV OFF in Tizen Device Manager '
              '(only one program can use the TV at a time) and make sure the TV is awake.')
        step(n, total, 'Installing on the TV', ['install_tv.py', ip])
        remember(ip, profile)
        print('\nDone. FreeFrame is on the TV. Press the Picture frame button to see your photos.')
    else:
        print('\nBuilt dist/FreeFrame.wgt. Not installed (--no-install).')


if __name__ == '__main__':
    main(sys.argv[1:])
