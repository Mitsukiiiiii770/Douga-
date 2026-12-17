"""組み込み先のアプリ（Douga）に配る物を作る。

    uv run python scripts/release.py

release/ に、Pythonごと詰めたZIPと、最新版の案内 latest.json ができる。
この2つをGitHubのReleaseに載せると、Dougaの更新の確認で見つかるようになる。
ffmpegやgifskiは入れない（Dougaが持っているものを使う。gifskiはAGPL-3.0なので配らない）。
"""

import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from importlib.metadata import PackageNotFoundError, distribution
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.version import PROTOCOL, VERSION  # noqa: E402

PLATFORM = "win32-x64"
# 動かすのに要らない標準ライブラリ
UNUSED = {"test", "idlelib", "tkinter", "turtledemo", "ensurepip", "lib2to3", "pydoc_data",
          "site-packages", "__pycache__", "_tkinter.pyd", "tcl86t.dll", "tk86t.dll"}


def main() -> int:
    target = ROOT / "release"
    notes = read_notes((ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), VERSION)
    if not (ROOT / "frontend" / "node_modules").is_dir():
        run("npm", "ci", "--no-audit", "--no-fund")
    run("npm", "run", "build")
    shutil.rmtree(target, ignore_errors=True)
    target.mkdir()
    with tempfile.TemporaryDirectory() as temp:
        bundle = Path(temp) / "bundle"
        assemble(bundle)
        check_starts(bundle)
        package = target / f"gifmaker-{VERSION}-{PLATFORM}.zip"
        pack(bundle, package)
    latest = {
        "app": "gifmaker", "version": VERSION, "protocol": PROTOCOL, "platform": PLATFORM,
        "file": package.name, "size": package.stat().st_size,
        "sha256": hashlib.sha256(package.read_bytes()).hexdigest(), "notes": notes,
    }
    (target / "latest.json").write_text(
        json.dumps(latest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"できました: {package}（{latest['size'] / 1_000_000:.1f}MB）")
    return 0


def read_notes(changelog: str, version: str) -> list[str]:
    found = re.search(rf"^## {re.escape(version)}\b[^\n]*\n(.*?)(?=^## |\Z)", changelog, re.M | re.S)
    notes = re.findall(r"^- (.+)", found[1], re.M) if found else []
    if not notes:
        raise SystemExit(f"CHANGELOG.md に {version} の変更点がありません。書いてから、もう一度実行してください。")
    return notes


def assemble(bundle: Path) -> None:
    """展開するだけで動くフォルダを作る。"""
    base = Path(sys.base_prefix)
    python = bundle / "python"
    python.mkdir(parents=True)
    for pattern in ("python.exe", "python3*.dll", "vcruntime*.dll", "LICENSE.txt"):
        for path in base.glob(pattern):
            shutil.copy2(path, python)
    skip = lambda _, names: [name for name in names if name in UNUSED]  # noqa: E731
    shutil.copytree(base / "Lib", python / "Lib", ignore=skip)
    shutil.copytree(base / "DLLs", python / "DLLs", ignore=skip)
    # このファイルがあると、PCに入っている別のPythonの設定や部品を一切見なくなる
    dll = f"python{sys.version_info.major}{sys.version_info.minor}"
    (python / f"{dll}._pth").write_text("Lib\nDLLs\n../packages\n../app\n", encoding="ascii")

    copy_packages(bundle / "packages")

    ignore = shutil.ignore_patterns("__pycache__", "setup", "launch.py")
    shutil.copytree(ROOT / "backend", bundle / "app" / "backend", ignore=ignore)
    shutil.copytree(ROOT / "frontend" / "dist", bundle / "app" / "frontend" / "dist")
    (bundle / "gifmaker.json").write_text(json.dumps({
        "app": "gifmaker", "version": VERSION, "protocol": PROTOCOL, "platform": PLATFORM,
        # 起動のしかたは配布物の側が決める。中の作りを変えても、組み込み先は直さなくてよい
        "entry": {"file": "python/python.exe", "args": ["-X", "utf8", "-m", "backend.embed"]},
    }, indent=2) + "\n", encoding="ascii")


def copy_packages(target: Path) -> None:
    """テストに使っている部品から、動かすのに要る物だけを写す（配る物とテストした物を一致させる）。"""
    uv = shutil.which("uv")
    if not uv:
        raise SystemExit("uvが見つかりません。「uv run python scripts/release.py」で実行してください。")
    listed = subprocess.run(
        [uv, "export", "--frozen", "--no-dev", "--no-hashes", "--no-header", "--no-annotate", "--quiet"],
        cwd=ROOT, check=True, capture_output=True, encoding="utf-8",
    ).stdout
    for name in re.findall(r"^([\w.-]+)==", listed, re.M):
        try:
            files = distribution(name).files or []
        except PackageNotFoundError:  # Windowsでは使わない部品
            continue
        for file in files:
            if ".." not in file.parts and "__pycache__" not in file.parts:
                (target / file).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(file.locate(), target / file)


def check_starts(bundle: Path) -> None:
    """詰めた物だけで本当に動くかを、配る前に確かめる。"""
    entry = json.loads((bundle / "gifmaker.json").read_text(encoding="ascii"))["entry"]
    done = subprocess.run(
        [bundle / entry["file"], *entry["args"], "--output-dir", bundle.parent / "out"],
        cwd=bundle, input=b"", capture_output=True, timeout=60,
    )
    first = done.stdout.splitlines()[:1]
    if done.returncode != 0 or not first or json.loads(first[0]).get("version") != VERSION:
        raise SystemExit(f"できた配布物が起動しません。\n{done.stderr.decode('utf-8', 'replace')}")
    for cache in list(bundle.rglob("__pycache__")):
        shutil.rmtree(cache)


def pack(bundle: Path, package: Path) -> None:
    with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in sorted(bundle.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(bundle).as_posix())


def run(name: str, *args: str) -> None:
    subprocess.run([shutil.which(name) or name, *args], cwd=ROOT / "frontend", check=True)


if __name__ == "__main__":
    sys.exit(main())
