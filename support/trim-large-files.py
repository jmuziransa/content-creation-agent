#!/usr/bin/env python3
"""trim-large-files.py — keep the support branch pushable.

Vendored repos ship heavy media/font/binary assets (demo videos, audio
libraries, .ttc font collections, native builds, model dumps). GitHub rejects
files >100 MB and pushes over 2 GB; a 3+ GB tree also makes the branch
unusable. This script deletes files above per-category thresholds and records
EVERY deletion in support/LARGE-FILES.md with the upstream path so anything
can be re-fetched. Re-run after every update — update-support.sh calls it
automatically. Sections accumulate per run (dated), so the exclusion
history is preserved across updates.

Usage: python3 trim-large-files.py [target-dir]
"""
import os, sys, collections, datetime

TARGET = sys.argv[1] if len(sys.argv) > 1 else "/home/z/my-project/support-worktree/support"
REPORT = os.path.join(TARGET, "LARGE-FILES.md")

# category → (extensions, threshold MB)
RULES = [
    ("video/audio media", {".mp4", ".mp3", ".wav", ".webm", ".mkv", ".avi", ".mov", ".m4s"}, 2),
    ("archives",          {".zip", ".tgz", ".tar", ".gz"},                                     2),
    ("font collections",  {".woff", ".woff2", ".otf", ".ttf", ".ttc"},                          2),
    ("native binaries",   {".bin", ".onnx", ".pt", ".pth", ".ckpt", ".exe", ".dll", ".so",
                           ".dylib", ".node", ".wasm", ".phar"},                                2),
    ("large images",      {".png", ".jpg", ".jpeg", ".gif", ".psd"},                            4),
    ("data dumps",        {".json"},                                                           10),
    ("large documents",  {".pdf"},                                                             8),
]

def main():
    removed = []
    for root, dirs, files in os.walk(TARGET):
        dirs[:] = [d for d in dirs if d not in (".git", "node_modules")]
        for f in files:
            p = os.path.join(root, f)
            ext = os.path.splitext(f)[1].lower()
            for cat, exts, mb in RULES:
                if ext in exts:
                    try:
                        size = os.path.getsize(p)
                    except OSError:
                        break
                    if size > mb * 1024 * 1024:
                        rel = os.path.relpath(p, TARGET)
                        repo = rel.split(os.sep)[0]
                        removed.append((size, rel, repo, cat, mb))
                        os.remove(p)
                    break  # a file matches one category at most

    total = sum(r[0] for r in removed)
    # append a dated section per run; earlier sections stay in the report so
    # the full exclusion history is preserved across updates
    needs_header = not os.path.exists(REPORT)
    with open(REPORT, "a") as out:
        if needs_header:
            out.write("# Files excluded from the support branch (GitHub limits)\n\n")
            out.write("GitHub rejects files over 100 MB and pushes over 2 GB, so\n")
            out.write("upstream files listed below are removed from the vendored trees.\n")
            out.write("Every file is recoverable from its upstream repo (see\n")
            out.write("`manifest.json` for the exact commit) — or re-run\n")
            out.write("`update-support.sh`, which re-applies these rules.\n\n")
            out.write("Deletion rules: media/archives/fonts/binaries >2 MB · images >4 MB ·\n")
            out.write("JSON data dumps >10 MB · PDFs >8 MB. Source code, docs and small\n")
            out.write("assets are always kept. Sections accumulate per run.\n")
        today = datetime.date.today().isoformat()
        out.write(f"\n## Excluded on {today} — {len(removed)} files, {total/1e6:.0f} MB\n")
        if not removed:
            out.write("Nothing exceeded the thresholds this run.\n")
        by_repo = collections.defaultdict(list)
        for size, rel, repo, cat, mb in removed:
            by_repo[repo].append((size, rel))
        for repo in sorted(by_repo):
            out.write(f"\n### {repo} — {len(by_repo[repo])} files, "
                      f"{sum(s for s, _ in by_repo[repo])/1e6:.0f} MB\n\n")
            for size, rel in sorted(by_repo[repo], reverse=True):
                out.write(f"- `{rel}` ({size/1e6:.1f} MB)\n")
    print(f"removed {len(removed)} files, {total/1e6:.0f} MB → report: {REPORT}")
    print("remaining tree: ", end="")
    os.system(f"du -sh {TARGET}")

if __name__ == "__main__":
    main()
