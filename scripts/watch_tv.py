r"""Watch which apps the TV is actually running, once a second, while you use the remote.

    py scripts\watch_tv.py 192.168.68.107
    py scripts\watch_tv.py 192.168.68.107 --raw     # print what the TV says, to fix the parsing

It answers the one question the app itself cannot: does FreeFrame keep running behind an app it opens, or does the TV
stop it? If the TV stops it, no version of the Home-button feature can work, because nothing is left running to notice
that the other app has gone, and the fix has to be the native Home assignment instead.

Press Ctrl+C to stop. It only reads; it installs and changes nothing.

What to do while it runs:
  1. Start it, and wait for the first line.
  2. On the TV, open FreeFrame, then open YouTube from its dock.
  3. Watch a few seconds, then back out of YouTube.
  4. Stop it with Ctrl+C and send the whole output.
"""
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import install_tv   # noqa: E402  (the SDB client lives there)

SELF = 'FreeFrm001'
# Samsung's own launcher, so "Smart Hub is in front" shows up as well.
HUB = 'csfs'


RAW_COMMANDS = [
    '0 vd_applist',
    'app_launcher -S',
    'app_launcher -l',
    'ps -ef',
]


def raw(tv):
    """Prints what the TV actually says, so the parser is written from its output rather than guessed at."""
    for command in RAW_COMMANDS:
        print('\n===== %s =====' % command)
        try:
            text = tv.shell(command, seconds=8)
        except OSError as err:
            print('(failed: %s)' % err)
            continue
        lines = [ln for ln in text.splitlines() if ln.strip()]
        for ln in lines[:40]:
            print(ln[:160])
        if len(lines) > 40:
            print('... %d more lines' % (len(lines) - 40))


def apps(tv):
    """Every running app the TV lists, as {name}. Tizen's own tool where it answers, the process list otherwise."""
    text = tv.shell('0 vd_applist', seconds=6)
    found = set(re.findall(r'([A-Za-z0-9_.\-]+\.[A-Za-z0-9_\-]+)', text))
    if found:
        return found, 'vd_applist'
    # Some firmware has no vd_applist: the process list still shows each app's web runtime.
    text = tv.shell('ps -ef 2>/dev/null || ps', seconds=6)
    return set(re.findall(r'([A-Za-z0-9_]{6,12}\.[A-Za-z0-9_\-]+)', text)), 'ps'


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('-')]
    if not args:
        sys.exit(__doc__)
    ip = args[0]
    try:
        tv = install_tv.Sdb(ip)
    except OSError as err:
        sys.exit('Could not reach the TV on port %d (%s).\nOn the TV: Apps, 1 2 3 4 5, Developer mode on with Host PC '
                 'IP %s, then restart it.' % (install_tv.PORT, err, install_tv.this_computer(ip)))
    print('Connected: %s' % tv.banner)
    if '--raw' in sys.argv:
        raw(tv)
        return
    print('Open FreeFrame, then YouTube from its dock, then back out. Ctrl+C when done.\n')
    print('%-9s %-10s %-9s %s' % ('time', 'FreeFrame', 'SmartHub', 'other apps running'))
    last, how = None, 'nothing read yet'
    try:
        while True:
            try:
                running, how = apps(tv)
            except OSError as err:
                print('lost the TV: %s' % err)
                break
            mine = any(SELF in a for a in running)
            hub = any(HUB in a for a in running)
            others = sorted(a for a in running if SELF not in a and HUB not in a)
            line = '%-9s %-10s %-9s %s' % (time.strftime('%H:%M:%S'), 'running' if mine else 'STOPPED',
                                           'running' if hub else '-', ', '.join(others[:4]) or '-')
            if line[9:] != (last or '')[9:]:   # only when something changed, so the trace stays readable
                print(line)
                last = line
            time.sleep(1)
    except KeyboardInterrupt:
        print('\nStopped. Read by: %s' % how)
        print('If FreeFrame shows STOPPED while YouTube is running, the TV stops it in the background and the '
              'Home-button watch cannot work on this TV.')


if __name__ == '__main__':
    main()
