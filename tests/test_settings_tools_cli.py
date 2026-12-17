import math
import sys

import pytest

from backend import cli
from backend.core import tools
from backend.core.errors import InvalidInputError, ToolFailedError, ToolNotFoundError
from backend.core.models import ConvertSettings


@pytest.mark.parametrize("change", [
    {"start": -1}, {"end": 0}, {"end": 61}, {"end": math.nan}, {"width": 0}, {"width": 5000},
    {"fps": 0}, {"fps": 51}, {"loop": -1}, {"engine": "other"}, {"quality": 0},
])
def test_invalid_settings(change):
    with pytest.raises(InvalidInputError):
        ConvertSettings(**{"start": 0, "end": 5, **change})


def test_tools_folder_comes_first(tmp_path, monkeypatch):
    monkeypatch.setattr(tools, "TOOLS_DIR", tmp_path)
    monkeypatch.setattr(tools.os, "name", "nt")
    local = tmp_path / "ffmpeg.exe"
    local.touch()
    assert tools.find_tool("ffmpeg") == local


def test_missing_tools_are_explained(tmp_path, monkeypatch):
    monkeypatch.setattr(tools, "TOOLS_DIR", tmp_path)
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.setattr(tools, "_current_path", lambda: str(tmp_path))
    with pytest.raises(ToolNotFoundError, match="gifski が見つかりません"):
        tools.find_tool("gifski")
    assert set(tools.missing_tools()) == {"ffmpeg", "ffprobe", "gifski", "yt-dlp"}


def test_tool_failure_has_detail():
    with pytest.raises(ToolFailedError, match="no-such-file"):
        tools.run_tool("ffmpeg", ["-i", "no-such-file.mp4"])


def test_cli(clip, tmp_path, capsys):
    out = tmp_path / "out.gif"
    args = [str(clip), "--end", "0.5", "--width", "64", "-o", str(out)]
    assert cli.main(args) == 0
    assert out.stat().st_size > 0
    assert "保存しました" in capsys.readouterr().out
    assert cli.main([str(tmp_path / "none.mp4"), "--end", "1", "-o", str(out)]) == 1
    assert "見つかりません" in capsys.readouterr().err


def test_check_tools(tmp_path, monkeypatch):
    found = {tool.name: tool for tool in tools.check_tools()}
    assert set(found) == {"ffmpeg", "ffprobe", "gifski", "yt-dlp"}
    assert all(tool.version[0].isdigit() and tool.problem is None for tool in found.values())

    # 壊れた実行ファイルは「ある」だけでは使えると言わない
    (tmp_path / "gifski.exe").write_text("broken")
    monkeypatch.setattr(tools, "TOOLS_DIR", tmp_path)
    broken = {tool.name: tool for tool in tools.check_tools()}["gifski"]
    assert "起動できません" in broken.problem and not broken.required


def test_full_disk_is_explained():
    script = "import sys; print('av_write: No space left on device'); sys.exit(1)"
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(tools, "find_tool", lambda name: sys.executable)
        with pytest.raises(ToolFailedError, match="空き容量が足りません"):
            tools.run_tool("ffmpeg", ["-c", script])
