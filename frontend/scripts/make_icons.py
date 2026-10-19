"""Pembuat ikon PWA satu-kali (stdlib saja): python frontend/scripts/make_icons.py
Menggambar petir ungu dari favicon.svg (disederhanakan) di atas latar tema gelap, ke public/icon-*.png."""
import struct, zlib, pathlib

BG = (0x13, 0x17, 0x22)
FG = (0x86, 0x3B, 0xFF)
# Kontur luar favicon.svg (kotak 48x46), disederhanakan menjadi poligon.
BOLT = [(25.9, 44.9), (23.9, 44.2), (23.9, 33.9), (21.7, 31.7), (10.3, 31.7), (9.4, 29.9), (16.8, 19.4),
        (15.0, 15.8), (1.2, 15.8), (0.3, 14.0), (10.0, 0.5), (38.9, 0.0), (39.8, 1.8), (32.3, 12.3),
        (34.1, 15.8), (45.5, 15.8), (46.4, 17.7)]

def inside(x, y, poly):
    c = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]; xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c

def render(size, frac):
    scale = size * frac / 48.0
    ox = (size - 48 * scale) / 2
    oy = (size - 46 * scale) / 2
    poly = [(ox + x * scale, oy + y * scale) for x, y in BOLT]
    ss = 3
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            n = sum(inside(px + (a + .5) / ss, py + (b + .5) / ss, poly) for a in range(ss) for b in range(ss))
            t = n / (ss * ss)
            row += bytes(round(BG[k] + (FG[k] - BG[k]) * t) for k in range(3)) + b'\xff'
        rows.append(bytes(row))
    return b''.join(rows)

def png(size, frac, path):
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    raw = render(size, frac)
    data = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
    path.write_bytes(data)

out = pathlib.Path(__file__).resolve().parent.parent / 'public'
png(192, 0.72, out / 'icon-192.png')
png(512, 0.72, out / 'icon-512.png')
png(512, 0.5, out / 'icon-maskable-512.png')   # isi di zona aman 80%
png(180, 0.72, out / 'apple-touch-icon.png')
