r"""Fill FreeFrame's picture frame (app/art/) with paintings and your own photos. Needs only Python.

    py scripts\get_art.py                                   # 15 paintings: scenic views, nature and portraits
    py scripts\get_art.py --artist "Claude Monet" --count 12
    py scripts\get_art.py --artist "Vincent van Gogh" --count 6
    py scripts\get_art.py --sync                            # import everything in the photos\ folder
    py scripts\get_art.py --add C:\Users\me\Pictures\beach.jpg C:\Users\me\Pictures\kids.png
    py scripts\get_art.py --url https://example.org/painting.jpg --title "Mona Lisa" --artist "Leonardo da Vinci"
    py scripts\get_art.py --list
    py scripts\get_art.py --remove monet-water-lilies.jpg
    py scripts\get_art.py --clear

Paintings come from the Art Institute of Chicago's open-access collection (api.artic.edu). Only works the museum
marks as public domain are taken (it releases those images under CC0). Each run adds to what is already there.
Then build and install again (scripts\windows_build.py, scripts\install_tv.py): the pictures travel inside the app.
"""
import argparse
import json
import re
import shutil
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'app' / 'art'
PHOTOS = ROOT / 'photos'
MANIFEST = ART / 'art.json'
CATALOG = ART / 'catalog.js'
API = 'https://api.artic.edu/api/v1'
HEADERS = {'User-Agent': 'FreeFrame/1.2 (personal TV picture frame)', 'AIC-User-Agent': 'FreeFrame (personal TV picture frame)'}
IMAGE_TYPES = {'.jpg', '.jpeg', '.png', '.webp'}
BIG = 6 * 1024 * 1024
# The default collection: (artist, how many, what to look for). Scenic views and nature first, then portraits.
MIX = [
    ('Claude Monet', 3, 'landscape'), ('Albert Bierstadt', 1, 'landscape'), ('George Inness', 1, 'landscape'),
    ('Winslow Homer', 1, 'sea'), ('Camille Pissarro', 1, 'landscape'), ('Paul Cezanne', 1, 'landscape'),
    ('Alfred Sisley', 1, 'landscape'), ('Vincent van Gogh', 1, 'landscape'),
    ('Pierre-Auguste Renoir', 2, 'portrait'), ('Mary Cassatt', 1, 'portrait'), ('John Singer Sargent', 1, 'portrait'),
    ('Berthe Morisot', 1, 'portrait'),
]


def fold(text):
    """Lowercase without accents, so "Cezanne" finds "Cézanne"."""
    return ''.join(c for c in unicodedata.normalize('NFD', str(text).lower()) if not unicodedata.combining(c))


def load():
    try:
        items = json.loads(MANIFEST.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return []
    return [i for i in items if isinstance(i, dict) and (ART / str(i.get('file', ''))).is_file()]


def save(items):
    ART.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(items, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    entries = [{'src': 'art/' + i['file'], 'title': i.get('title', ''), 'artist': i.get('artist', ''),
                'year': i.get('year', ''), 'kind': 'photo' if i.get('photo') or i.get('source') == 'your own file' else 'painting'}
               for i in items]
    CATALOG.write_text('/* FreeFrame picture frame: the pictures it shows. scripts/get_art.py rewrites this file.\n'
                       '   Empty: the frame shows the bundled wallpapers. */\n'
                       'window.FREEFRAME_ART = %s;\n' % json.dumps(entries, indent=2, ensure_ascii=False), encoding='utf-8')


def slug(text, fallback='picture'):
    s = re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')[:60].strip('-')
    return s or fallback


def free_name(stem, suffix, items):
    taken = {i['file'] for i in items}
    name, n = stem + suffix, 2
    while name in taken or (ART / name).exists():
        name, n = '%s-%d%s' % (stem, n, suffix), n + 1
    return name


def fetch(url, timeout=40):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=timeout) as r:
        return r.read(), r.headers.get('Content-Type', '')


def is_image(data):
    return data[:3] == b'\xff\xd8\xff' or data[:8] == b'\x89PNG\r\n\x1a\n' or (data[:4] == b'RIFF' and data[8:12] == b'WEBP')


def from_museum(artist, count, items, api, subject='', wide_only=False):
    """Public-domain paintings by `artist`, landscape ones first (they fill a TV better). Returns how many it added.
    wide_only leaves out tall pictures, which lose too much when cut to a TV's shape."""
    fields = 'id,title,artist_title,date_display,image_id,artwork_type_title,is_public_domain,thumbnail'
    query = urllib.parse.urlencode({'q': (artist + ' ' + subject).strip(), 'query[term][is_public_domain]': 'true', 'fields': fields, 'limit': 100})
    try:
        body = json.loads(fetch('%s/artworks/search?%s' % (api, query))[0].decode('utf-8'))
    except (OSError, ValueError) as e:
        if wide_only:
            print('  (couldn\'t search for %s: %s)' % (artist, e))
            return 0
        sys.exit('Couldn\'t reach the museum (%s). Check your internet connection and try again.' % e)
    iiif = (body.get('config') or {}).get('iiif_url') or 'https://www.artic.edu/iiif/2'
    have = {i.get('source_id') for i in items}
    wanted = fold(artist.split()[-1])
    found = []
    for a in body.get('data') or []:
        if not a.get('is_public_domain') or not a.get('image_id') or ('aic:%s' % a.get('id')) in have:
            continue
        if wanted not in fold(a.get('artist_title') or '') or a.get('artwork_type_title') != 'Painting':
            continue
        t = a.get('thumbnail') or {}
        w, h = t.get('width') or 0, t.get('height') or 1
        shape = 0 if w >= h else 1 if h <= 1.3 * w else 2
        if wide_only and shape == 2:
            continue
        found.append((shape, len(found), a))
    found.sort(key=lambda x: x[:2])
    if not found and wide_only:
        return 0
    if not found:
        sys.exit('The museum has no public-domain paintings listed for "%s". Check the spelling (for example "Claude Monet"), '
                 'or add a picture yourself with --url or --add. It holds no paintings by Leonardo da Vinci.' % artist)
    added = 0
    for _, _, a in found:
        if added >= count:
            break
        data = None
        for width in (3000, 1686, 843):   # largest first; 843 is the size the museum always serves
            try:
                got = fetch('%s/%s/full/%d,/0/default.jpg' % (iiif, a['image_id'], width))[0]
            except OSError:
                continue
            if is_image(got):
                data = got
                break
        if not data:
            print('  skipped (no image): ' + str(a.get('title')))
            continue
        name = free_name(slug('%s-%s' % (artist.split()[-1], a.get('title') or 'painting')), '.jpg', items)
        ART.mkdir(parents=True, exist_ok=True)
        (ART / name).write_bytes(data)
        items.append({'file': name, 'title': a.get('title') or '', 'artist': a.get('artist_title') or artist,
                      'year': a.get('date_display') or '', 'source': 'Art Institute of Chicago (public domain, CC0)',
                      'source_id': 'aic:%s' % a.get('id')})
        added += 1
        print('  + %s (%s)' % (a.get('title'), a.get('date_display') or 'n.d.'))
    if wide_only:
        return added
    print('Added %d painting%s by %s.' % (added, '' if added == 1 else 's', artist))
    if added < count:
        print('(The museum had only %d more that fit.)' % added)
    return added


def from_mix(total, items, api):
    """The default collection: scenic views, nature and portraits by well-known painters, all public domain."""
    got = 0
    for artist, count, subject in MIX:
        if got >= total:
            break
        got += from_museum(artist, min(count, total - got), items, api, subject, wide_only=True)
    for artist in ('Claude Monet', 'Pierre-Auguste Renoir', 'Camille Pissarro'):   # top up if some painters had nothing
        if got < total:
            got += from_museum(artist, total - got, items, api, '', wide_only=True)
    if not got:
        sys.exit('Nothing could be downloaded. Check your internet connection and try again.')
    print('Added %d paintings.' % got)


def sync_photos(items):
    """Mirror the photos folder: copy in anything new, drop photos whose file is gone. Paintings are untouched."""
    PHOTOS.mkdir(exist_ok=True)
    on_disk, heic = {}, []
    for p in sorted(PHOTOS.rglob('*')):
        if not p.is_file() or p.name == '.gitkeep' or p.name.lower() == 'readme.md':
            continue
        if p.suffix.lower() in ('.heic', '.heif'):
            heic.append(p.name)
        elif p.suffix.lower() in IMAGE_TYPES:
            on_disk[str(p.relative_to(PHOTOS)).replace('\\', '/')] = p

    mine = {i.get('photo'): i for i in items if i.get('photo')}
    added = removed = 0
    for key in sorted(set(mine) - set(on_disk)):
        (ART / mine[key]['file']).unlink(missing_ok=True)
        items.remove(mine[key])
        print('  - %s (no longer in photos\\)' % key)
        removed += 1
    for key in sorted(set(on_disk) - set(mine)):
        src = on_disk[key]
        name = free_name(slug(src.stem, 'photo'), src.suffix.lower(), items)
        ART.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, ART / name)
        items.append({'file': name, 'title': '', 'artist': '', 'year': '', 'source': 'your own photo', 'photo': key})
        big = '  (large: %.0f MB, slow to load on the TV)' % (src.stat().st_size / 1048576) if src.stat().st_size > BIG else ''
        print('  + %s%s' % (key, big))
        added += 1

    if heic:
        print('')
        print('  %d iPhone .heic photo%s skipped -- the TV cannot read that format:' % (len(heic), '' if len(heic) == 1 else 's'))
        for n in heic[:8]:
            print('    ' + n)
        if len(heic) > 8:
            print('    ... and %d more' % (len(heic) - 8))
        print('  Convert them to JPEG (open in the Photos app, Save as), or set the iPhone to')
        print('  Settings > Camera > Formats > Most Compatible so new photos are JPEG.')
    if not added and not removed:
        print('  Nothing new. %d photo%s already in the frame.' % (len(mine), '' if len(mine) == 1 else 's'))
    else:
        print('Photos: %d added, %d removed.' % (added, removed))
    return added + removed


def from_files(paths, items):
    for raw in paths:
        p = Path(raw).expanduser()
        if not p.is_file() or p.suffix.lower() not in IMAGE_TYPES:
            print('  skipped (not a .jpg, .png or .webp file; export iPhone HEIC photos as JPEG first): %s' % raw)
            continue
        name = free_name(slug(p.stem, 'photo'), p.suffix.lower(), items)
        ART.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(p, ART / name)
        items.append({'file': name, 'title': '', 'artist': '', 'year': '', 'source': 'your own file'})
        note = '  (large: %.0f MB; a copy about 3840 pixels wide loads faster on the TV)' % (p.stat().st_size / 1048576) if p.stat().st_size > BIG else ''
        print('  + %s%s' % (p.name, note))


def from_url(url, title, artist, year, items):
    if not re.match(r'^https?://', url):
        sys.exit('--url needs a web address starting with http:// or https://')
    try:
        data, kind = fetch(url)
    except OSError as e:
        sys.exit('Couldn\'t download that picture (%s).' % e)
    if not is_image(data):
        sys.exit('That address didn\'t return a JPEG, PNG or WebP picture (it returned %s). Use the address of the image file itself.' % (kind or 'something else'))
    suffix = '.png' if data[:4] == b'\x89PNG' else '.webp' if data[:4] == b'RIFF' else '.jpg'
    name = free_name(slug(title or Path(urllib.parse.urlparse(url).path).stem), suffix, items)
    ART.mkdir(parents=True, exist_ok=True)
    (ART / name).write_bytes(data)
    items.append({'file': name, 'title': title, 'artist': artist, 'year': year, 'source': url})
    print('  + %s' % (title or name))
    print('Only add pictures you have the right to use (your own, or public-domain works).')


def main():
    ap = argparse.ArgumentParser(description='Fill FreeFrame\'s picture frame with paintings and your own photos.')
    ap.add_argument('--artist', default='')
    ap.add_argument('--count', type=int, default=0)
    ap.add_argument('--sync', action='store_true', help='import everything in the photos\\ folder')
    ap.add_argument('--add', nargs='+', metavar='FILE', help='your own photos')
    ap.add_argument('--url', help='a picture on the web (the image file\'s own address)')
    ap.add_argument('--title', default='')
    ap.add_argument('--year', default='')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--remove', nargs='+', metavar='NAME')
    ap.add_argument('--clear', action='store_true')
    ap.add_argument('--api', default=API, help=argparse.SUPPRESS)
    args = ap.parse_args()
    items = load()

    if args.list:
        for i in items:
            what = '  ·  '.join(x for x in (i.get('title'), i.get('artist'), i.get('year')) if x)
            print('%-44s %s' % (i['file'], what or ('your photo: ' + i['photo'] if i.get('photo') else 'your photo')))
        print('%d picture%s. With none, the frame shows the bundled wallpapers.' % (len(items), '' if len(items) == 1 else 's'))
        return
    if args.clear:
        for i in items:
            (ART / i['file']).unlink(missing_ok=True)
        save([])
        print('Removed %d pictures. The frame shows the bundled wallpapers again.' % len(items))
        return
    if args.remove:
        gone = [i for i in items if i['file'] in args.remove]
        for i in gone:
            (ART / i['file']).unlink(missing_ok=True)
        items = [i for i in items if i not in gone]
        print('Removed %d.' % len(gone))
    elif args.add:
        from_files(args.add, items)
    elif args.sync:
        print('Checking the photos\\ folder ...')
        sync_photos(items)
    elif args.url:
        from_url(args.url, args.title, args.artist, args.year, items)
    else:
        count = args.count or (12 if args.artist else 15)
        if not 1 <= count <= 40:
            sys.exit('--count must be between 1 and 40.')
        if args.artist:
            print('Looking for public-domain paintings by %s ...' % args.artist)
            from_museum(args.artist, count, items, args.api.rstrip('/'))
        else:
            print('Looking for public-domain scenic views, nature and portraits ...')
            from_mix(count, items, args.api.rstrip('/'))
    save(items)
    size = sum((ART / i['file']).stat().st_size for i in items) / 1048576
    print('The frame now has %d picture%s (%.1f MB). Build and install again to put them on the TV.' % (len(items), '' if len(items) == 1 else 's', size))


if __name__ == '__main__':
    main()
