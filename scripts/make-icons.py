#!/usr/bin/env python3
"""Write plain PNG icons (green square with a white "H") using only the stdlib."""
import os, struct, zlib

OUT = os.path.join(os.path.dirname(__file__), "..", "common", "icons")
BG, FG = (46, 125, 50, 255), (255, 255, 255, 255)

def pixel(x, y, n):
    # "H": two vertical bars and one cross bar, inside a margin of n/5.
    m, bar = n // 5, max(1, n // 8)
    inside = m <= x < n - m and m <= y < n - m
    left, right = m <= x < m + bar, n - m - bar <= x < n - m
    cross = abs(y - n // 2) < max(1, bar // 2 + (bar % 2)) and m <= x < n - m
    return FG if inside and (left or right or cross) else BG

def png(n):
    raw = b"".join(b"\x00" + b"".join(bytes(pixel(x, y, n)) for x in range(n)) for y in range(n))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", n, n, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")

os.makedirs(OUT, exist_ok=True)
for n in (16, 32, 48, 128):
    with open(os.path.join(OUT, f"icon-{n}.png"), "wb") as f:
        f.write(png(n))
    print(f"icon-{n}.png")
