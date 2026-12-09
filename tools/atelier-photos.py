#!/usr/bin/env python3
"""Intègre les photos déposées dans ~/Documents/bmgraphic :
  photos-atelier/       -> public/img/atelier/      (galerie « Nos réalisations » de l'accueil)
  couvertures-tiktok/   -> public/img/tiktok/<id>.webp  (1.jpg = 1re vidéo de la liste, 2.jpg = 2e…)
Les photos sont réduites, converties en WebP et débarrassées de leurs métadonnées (position GPS…).
Usage : python3 tools/atelier-photos.py
"""
import os, re, sys, glob
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.expanduser('~/Documents/bmgraphic')
EXT = ('.jpg', '.jpeg', '.png', '.webp')

def convert(src, dst, max_side):
    im = ImageOps.exif_transpose(Image.open(src)).convert('RGB')
    im.thumbnail((max_side, max_side))
    im.save(dst, 'WEBP', quality=82, method=6)  # aucune métadonnée copiée

def slug(name):
    s = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')
    return s or 'photo'

out = os.path.join(ROOT, 'public', 'img', 'atelier')
os.makedirs(out, exist_ok=True)
files = sorted(f for f in glob.glob(os.path.join(SRC, 'photos-atelier', '*')) if f.lower().endswith(EXT))
for old in glob.glob(os.path.join(out, '*.webp')):
    os.remove(old)
for n, f in enumerate(files, 1):
    convert(f, os.path.join(out, '%02d-%s.webp' % (n, slug(os.path.splitext(os.path.basename(f))[0]))), 1000)
print(len(files), 'photo(s) de galerie intégrée(s)')

sys.path.insert(0, ROOT)
ids = re.findall(r'/video/(\d{15,25})', open(os.path.join(ROOT, 'src', 'config.js')).read())
env = os.environ.get('TIKTOK_VIDEOS')
if env:
    ids = re.findall(r'/video/(\d{15,25})', env)
tdir = os.path.join(ROOT, 'public', 'img', 'tiktok')
os.makedirs(tdir, exist_ok=True)
done = 0
for f in glob.glob(os.path.join(SRC, 'couvertures-tiktok', '*')):
    m = re.match(r'(\d+)', os.path.basename(f))
    if m and f.lower().endswith(EXT) and 1 <= int(m.group(1)) <= len(ids):
        convert(f, os.path.join(tdir, ids[int(m.group(1)) - 1] + '.webp'), 720)
        done += 1
print(done, 'couverture(s) TikTok intégrée(s)')
