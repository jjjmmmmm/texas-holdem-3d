# -*- coding: utf-8 -*-
"""build_index.py —— 把 Blender 导出的 GLB 与分模块的源码打包成单文件 index.html

用法：python build_index.py
输入：assets/*.glb、src/index.template.html、src/style.css、src/js/*.js
输出：index.html（GLB 以 Base64 内嵌，CSS / JS 全部内联，双击即可运行）

index.html 已随交付物提供，不需要重新构建；只有在修改了资产或源码之后才需要运行本脚本。
"""
import base64
import json
import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parent
ASSET_DIR = HERE / "assets"
SRC = HERE / "src"
JS_DIR = SRC / "js"
OUT = HERE / "index.html"

ASSETS = ["tavern", "chip_25", "chip_100", "chip_500", "chip_1000",
          "chipstack_5", "chipstack_10", "chipstack_25", "chipstack_50",
          "button_dealer", "button_sb", "button_bb", "card_back"]


def load_glb_b64():
    """读取白名单内的 GLB 并转成 Base64。"""
    data = {}
    total = 0
    for name in ASSETS:
        filename = "tavern_rebuilt.glb" if name == "tavern" else name + ".glb"
        path = (ASSET_DIR / filename).resolve()
        if path.parent != ASSET_DIR.resolve():
            raise RuntimeError("资产路径越界: %s" % path)
        raw = path.read_bytes()
        if raw[:4] != b"glTF":
            raise RuntimeError("不是 GLB 文件: %s" % path)
        total += len(raw)
        data[name] = base64.b64encode(raw).decode("ascii")
    return data, total


def load_js():
    """按文件名顺序拼接纯逻辑与渲染模块（它们都挂在全局命名空间 PK 上）。"""
    files = sorted(JS_DIR.glob("[0-9][0-9]_*.js"))
    if not files:
        raise RuntimeError("src/js 下没有找到源码")
    parts = []
    for f in files:
        code = f.read_text(encoding="utf-8")
        if re.search(r"^\s*(import|export)\s", code, re.M):
            raise RuntimeError("%s 含有 import/export，单文件内联模块里不能使用" % f.name)
        parts.append("// ---- %s (%d 行) ----\n%s" % (f.name, code.count("\n") + 1, code.rstrip()))
    return "\n\n".join(parts) + "\n", [f.name for f in files]


def main():
    data, raw_total = load_glb_b64()
    audio = {}
    for key, filename in (("night", "tavern-night-piano.ogg"), ("forecast", "tavern-local-forecast.ogg")):
        raw = (ASSET_DIR / filename).read_bytes()
        if raw[:4] != b"OggS":
            raise RuntimeError("音乐格式错误: " + filename)
        audio[key] = base64.b64encode(raw).decode("ascii")
    js, js_files = load_js()
    css = (SRC / "style.css").read_text(encoding="utf-8")
    template = (SRC / "index.template.html").read_text(encoding="utf-8")
    for marker in ("/*@@CSS@@*/", "/*@@GLB_DATA@@*/", "/*@@AUDIO_DATA@@*/", "/*@@JS@@*/"):
        if marker not in template:
            raise RuntimeError("模板缺少占位符 %s" % marker)
    # Base64 只含 A-Z a-z 0-9 + / =，放进 JSON 字符串里不需要转义
    glb_json = json.dumps(data, ensure_ascii=True, separators=(",", ":"))
    html = (template.replace("/*@@CSS@@*/", css)
            .replace("/*@@GLB_DATA@@*/", glb_json)
            .replace("/*@@AUDIO_DATA@@*/", json.dumps(audio, separators=(",", ":")))
            .replace("/*@@JS@@*/", js))
    if "@@" in html:
        raise RuntimeError("仍有未替换的占位符")
    OUT.write_text(html, encoding="utf-8", newline="\n")
    print("已生成 %s" % OUT)
    print("  GLB: %d 个, 原始 %.1f KB -> Base64 %.1f KB" % (len(data), raw_total / 1024, len(glb_json) / 1024))
    print("  JS 模块: %s" % ", ".join(js_files))
    print("  index.html 总大小: %.1f KB" % (OUT.stat().st_size / 1024))


if __name__ == "__main__":
    main()
