r"""Build FreeFrame on Windows (works on macOS/Linux too): dist/FreeFrame.wgt, the app package the TV installs.

    py scripts\\windows_build.py                    # unsigned package (to check it builds)
    py scripts\\windows_build.py --sign FreeFrame   # signed with the Samsung certificate profile named FreeFrame

CleanFrame's own scripts/package.py signs through a Unix terminal (pty), which Windows doesn't have. This does the
same in plain Python, then signs with Samsung's `tizen package` the way Free My TV's tizen/build.py does.
Needs only Python 3.10+ and, for --sign, Tizen Studio with a Samsung certificate profile (see docs/WINDOWS.md).
"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import configure  # noqa: E402
from font_assets import write_widget_archive  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
WGT = DIST / 'FreeFrame.wgt'
# FreeFrame's own identity, so it installs beside Samsung's apps (and beside CleanFrame) without clashing.
IDENTITY = {'package_id': 'FreeFrm001', 'app_id': 'FreeFrm001.FreeFrame'}


def tizen_cli():
    """Samsung's `tizen` command from Tizen Studio, or None."""
    name = 'tizen.bat' if os.name == 'nt' else 'tizen'
    home = Path.home()
    for base in (os.environ.get('TIZEN_STUDIO', ''), home / 'tizen-studio', 'C:\\tizen-studio', home / 'tizen-sdk'):
        if base:
            path = Path(base) / 'tools' / 'ide' / 'bin' / name
            if path.exists():
                return str(path)
    return shutil.which(name)


def sign(profile):
    cli = tizen_cli()
    if not cli:
        sys.exit('Signing needs Tizen Studio. Install it (docs/WINDOWS.md), or set TIZEN_STUDIO to its folder.')
    out = tempfile.mkdtemp()
    try:
        run = subprocess.run([cli, 'package', '-t', 'wgt', '-s', profile, '-o', out, '--', str(WGT)],
                             capture_output=True, text=True, shell=False)
        made = [n for n in os.listdir(out) if n.endswith('.wgt')]
        if run.returncode != 0 or not made:
            # Only the last lines: `tizen package` doesn't print passwords, but keep the output short anyway.
            tail = '\n'.join((run.stdout + run.stderr).strip().splitlines()[-8:])
            sys.exit('Signing didn\'t work. Check the profile name in Tizen Studio\'s Certificate Manager.\n' + tail)
        shutil.move(os.path.join(out, made[0]), WGT)
    finally:
        shutil.rmtree(out, ignore_errors=True)
    with zipfile.ZipFile(WGT) as z:
        if not {'author-signature.xml', 'signature1.xml'}.issubset(z.namelist()):
            sys.exit('The package came back without its signatures.')


# Placed right after tizen:application: the widget schema rejects tizen:background-category elsewhere.
APPLICATION = '  <tizen:application id="FreeFrm001.FreeFrame" package="FreeFrm001" required_version="5.0"/>\n'
BACKGROUND = ('  <tizen:background-category value="media"/>\n'
              '  <tizen:background-category value="background-network"/>\n')

HOME_BUTTON = '''  <tizen:app-control>
    <tizen:src name="index.html" reload="disable"/>
    <tizen:operation name="http://tizen.org/appcontrol/operation/default"/>
  </tizen:app-control>
'''


def home_button():
    text = (ROOT / 'app' / 'fmtv' / 'config.js').read_text(encoding='utf-8')
    return '"homeButton": true' in text


def add_home_button():
    """What Free My TV's tizen/build.py adds for samsung_home_button: an app control that doesn't reload the page, and
    background support, so FreeFrame can come back to the front. A 2023 TV on Tizen 9 took this upstream."""
    profile, off = '  <tizen:profile name="tv-samsung"/>\n', 'background-support="disable"'
    with zipfile.ZipFile(WGT) as z:
        items = [(i, z.read(i.filename)) for i in z.infolist()]
    out = WGT.with_suffix('.tmp')
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for item, data in items:
            if item.filename == 'config.xml':
                text = data.decode('utf-8')
                if text.count(profile) != 1 or text.count(off) != 1 or text.count(APPLICATION) != 1:
                    sys.exit('app/config.xml changed: home_button no longer finds where its lines go.')
                # The TV's own address, where it answers whether an app is in front.
                # The TV answers on two ports: 8001 for the REST API, 8000 for the DIAL (cast) server. Widget access
                # matches on the port, so both are named as well as the bare host, whose default port is 80.
                access = ('  <access origin="http://127.0.0.1" subdomains="false"/>\n'
                          '  <access origin="http://127.0.0.1:8001" subdomains="false"/>\n'
                          '  <access origin="http://127.0.0.1:8000" subdomains="false"/>\n')
                text = text.replace(profile, HOME_BUTTON + access + profile)
                # background-support alone does not keep a web app running: since Tizen 2.4 a backgrounded app is
                # suspended anyway unless it also declares a background category, which is what a TV observed
                # reporting "TV froze it 33s" was missing. The element follows tizen:application, as the schema wants.
                # Only categories the system declares are accepted, so an install refused here means this TV declares
                # neither and the watch cannot keep running on it.
                text = text.replace(APPLICATION, APPLICATION + BACKGROUND)
                data = text.replace(off, 'background-support="enable"').encode('utf-8')
            z.writestr(item, data)
    out.replace(WGT)


def main(args):
    configure.main([a for a in args if a == '--generic'])
    DIST.mkdir(exist_ok=True)
    if WGT.exists():
        WGT.unlink()
    write_widget_archive(WGT, include_private=False, identity=IDENTITY)
    if home_button():
        add_home_button()
        print('With home_button: FreeFrame keeps running behind the apps it opens (Settings tab > Home button).')
    if '--sign' in args:
        i = args.index('--sign')
        if i + 1 >= len(args):
            sys.exit('Give the certificate profile name: --sign FreeFrame')
        sign(args[i + 1])
        print('Built and signed: dist\\FreeFrame.wgt. Next: py scripts\\install_tv.py <TV IP address>')
    else:
        print('Built dist\\FreeFrame.wgt (not signed: the TV only installs signed apps; add --sign <profile>).')


if __name__ == '__main__':
    main(sys.argv[1:])
