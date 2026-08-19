"""生成 NSIS 安装器品牌图：header.bmp(150x57) / sidebar.bmp(164x314)。
用法: python scripts/gen-installer-bmp.py
输出: src-tauri/icons/installer/*.bmp (24位 RGB BMP)
"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICON = os.path.join(ROOT, "src-tauri", "icons", "icon.png")
OUT = os.path.join(ROOT, "src-tauri", "icons", "installer")
os.makedirs(OUT, exist_ok=True)

CREAM = (250, 250, 249)   # #fafaf9 与 logo 底色一致
DARK = (61, 53, 46)       # #3d352e 竹简深棕

FONT_CANDIDATES = [
    "C:/Windows/Fonts/msyh.ttc",   # 微软雅黑
    "C:/Windows/Fonts/msyh.ttf",
    "C:/Windows/Fonts/simhei.ttf", # 黑体兜底
]


def load_font(size):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    raise RuntimeError("未找到可用中文字体")


def load_logo():
    return Image.open(ICON).convert("RGBA")


def paste_centered(bg, logo, w, h, cx, cy):
    l = logo.resize((w, h), Image.LANCZOS)
    bg.paste(l, (int(cx - w / 2), int(cy - h / 2)), l)


def make_header():
    img = Image.new("RGB", (150, 57), CREAM)
    logo = load_logo()
    # logo 44px，置于右侧（NSIS 头部图默认显示在右侧）
    paste_centered(img, logo, 44, 44, 150 - 8 - 22, 57 / 2)
    return img


def make_sidebar():
    img = Image.new("RGB", (164, 314), CREAM)
    logo = load_logo()
    # logo 104px 居中偏上
    paste_centered(img, logo, 104, 104, 164 / 2, 104 / 2 + 34)
    # 「简牍」标题
    draw = ImageDraw.Draw(img)
    font = load_font(28)
    text = "简牍"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    draw.text(((164 - tw) / 2 - bbox[0], 34 + 104 + 24), text, font=font, fill=DARK)
    return img


make_header().save(os.path.join(OUT, "header.bmp"))
make_sidebar().save(os.path.join(OUT, "sidebar.bmp"))
print("生成完成:", os.listdir(OUT))
