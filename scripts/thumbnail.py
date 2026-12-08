#!/usr/bin/env python3
"""moviepy thumbnail composer for the Content Creation Agent.

Usage: thumbnail.py <video> <out.jpg> --title "Title text" [--badge SHORT] [--accent #ccff00]

Builds a click-oriented thumbnail: best frame (scanned by motion), darkened
gradient, bold title text wrapped to 3 lines, format badge. Pure moviepy +
Pillow — no cloud calls.
"""
import argparse, sys

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("out")
    ap.add_argument("--title", default="")
    ap.add_argument("--badge", default="")
    ap.add_argument("--accent", default="#ccff00")
    ap.add_argument("--at", type=float, default=None)
    a = ap.parse_args()

    from moviepy import VideoFileClip
    from PIL import Image, ImageDraw, ImageFont, ImageEnhance, ImageFilter
    import numpy as np

    clip = VideoFileClip(a.video)
    W, H = clip.size
    # pick the frame with the most motion (fallback: 1.2s or midpoint)
    if a.at is None:
        best_t, best_score = 1.2, -1.0
        for t in [i * clip.duration / 12 for i in range(1, 12)]:
            if t >= clip.duration: break
            frame = clip.get_frame(t)
            gray = np.dot(frame[::4, ::4], [0.299, 0.587, 0.114])
            score = float(np.abs(np.diff(gray, axis=0)).mean() + np.abs(np.diff(gray, axis=1)).mean())
            if score > best_score: best_score, best_t = score, t
    else:
        best_t = min(a.at, clip.duration - 0.1)
    frame = clip.get_frame(best_t)
    clip.close()

    img = Image.fromarray(frame).convert("RGB")
    if img.width < 640:
        img = img.resize((640, int(640 * img.height / img.width)))

    # cinematic: darken + slight contrast so text pops
    img = ImageEnhance.Brightness(img).enhance(0.72)
    img = ImageEnhance.Contrast(img).enhance(1.12)
    draw = ImageDraw.Draw(img)
    # bottom gradient band for the title
    band_h = int(img.height * 0.42)
    for y in range(band_h):
        alpha = int(150 * (y / band_h) ** 1.5)
        draw.line([(0, img.height - band_h + y), (img.width, img.height - band_h + y)], fill=(0, 0, 0, alpha))
    img = img.convert("RGB")

    # title text — bold, wrapped, word-colored accent on the last word
    title = (a.title or "").strip()
    if title:
        font_size = max(28, int(img.width / 12))
        try:
            font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", font_size)
        except Exception:
            font = ImageFont.load_default()
        words = title.split()
        lines, cur = [], ""
        for w in words:
            trial = (cur + " " + w).strip()
            if draw.textlength(trial, font=font) <= img.width * 0.9:
                cur = trial
            else:
                lines.append(cur); cur = w
        if cur: lines.append(cur)
        lines = lines[:3]
        accent = tuple(int(a.accent[i:i+2], 16) for i in (1, 3, 5))
        y = img.height - band_h - int(img.height * 0.10)
        for line in lines:
            lw = draw.textlength(line, font=font)
            x = (img.width - lw) / 2
            # shadow + outline for readability
            draw.text((x + 3, y + 3), line, font=font, fill=(0, 0, 0))
            draw.text((x - 2, y - 2), line, font=font, fill=(0, 0, 0))
            draw.text((x, y), line, font=font, fill=(255, 255, 255))
            y += int(font_size * 1.18)

    # badge chip (SHORT / hook)
    if a.badge:
        try:
            bfont = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", int(img.width / 24))
        except Exception:
            bfont = ImageFont.load_default()
        text = a.badge.upper()
        tw, th = draw.textbbox((0, 0), text, font=bfont)[2:]
        pad = int(img.width * 0.02)
        x0, y0 = int(img.width * 0.04), int(img.width * 0.04)
        box = (x0, y0, x0 + tw + pad * 2, y0 + th + pad)
        draw.rounded_rectangle(box, radius=int(img.width * 0.015), fill=accent)
        draw.text((x0 + pad, y0 + pad * 0.6), text, font=bfont, fill=(17, 14, 8))

    img.save(a.out, quality=90)
    print(f"thumbnail → {a.out}")

if __name__ == "__main__":
    sys.exit(main())
