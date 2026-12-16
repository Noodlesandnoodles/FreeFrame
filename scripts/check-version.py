"""The version is written in three places and they have to agree.

    py scripts/check-version.py

A 2.8 build shipped with the About row still reading 2.7, which made it impossible to tell from the TV which build was
installed - the one thing that mattered while diagnosing a fault over several rounds. package.json and config.xml carry
x.y.z; the app shows x.y.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    pkg = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    cfg = re.search(r'<widget[^>]*version="([0-9.]+)"', (ROOT / 'app/config.xml').read_text(encoding='utf-8'))
    app = re.search(r"var VERSION = '([0-9.]+)'", (ROOT / 'app/picks.js').read_text(encoding='utf-8'))
    if not cfg or not app:
        sys.exit('could not find the version in app/config.xml or app/picks.js')
    cfg, app = cfg.group(1), app.group(1)

    wrong = []
    if cfg != pkg:
        wrong.append('app/config.xml says %s, package.json says %s' % (cfg, pkg))
    if not pkg.startswith(app + '.'):
        wrong.append('app/picks.js shows %s, which is not the start of %s' % (app, pkg))
    if wrong:
        sys.exit('Versions disagree:\n- ' + '\n- '.join(wrong))
    print('Version %s, and the About row shows %s.' % (pkg, app))


if __name__ == '__main__':
    main()
