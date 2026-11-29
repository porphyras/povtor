# Склейка демо-ролика из записей e2e/demo.mjs: титры, подписи к шагам, телефон и компьютер.
# Запуск: python3 e2e/demo-build.py [выходной файл]. Нужны rsvg-convert и ffmpeg с libx264.
import json, subprocess, sys
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
D = ROOT / 'e2e' / 'out' / 'demo'
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else D / 'demo.mp4'
W, H, FPS = 1280, 720, 30
BG, ACC, FONT = '#12171d', '#2e6bd8', 'Helvetica Neue, Arial, sans-serif'
marks = json.loads((D / 'marks.json').read_text())
t = lambda seg, label: next(m['t'] for m in marks[seg] if m['label'] == label)
END = {seg: marks[seg][-1]['t'] for seg in marks}
LOGO = (ROOT / 'public' / 'favicon.svg').read_text().replace('<svg ', '<svg x="{x}" y="{y}" width="{s}" height="{s}" ', 1)


def png(name, svg, w=W, h=H):
    src = D / f'{name}.svg'
    src.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}">{svg}</svg>', encoding='utf-8')
    subprocess.run(['rsvg-convert', str(src), '-o', str(D / f'{name}.png')], check=True)
    return D / f'{name}.png'


def text(x, y, s, size, color='#ffffff', weight=400, anchor='start'):
    return f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="{size}" font-weight="{weight}" fill="{color}" text-anchor="{anchor}">{escape(s)}</text>'


def card(name, lines):
    body = f'<rect width="{W}" height="{H}" fill="{BG}"/>' + ''.join(lines)
    return png(name, body)


STRIP = 80  # полоса подписей под записью экрана компьютера


def strip(name, s):
    # подпись по центру полосы под записью: ничего в приложении не закрывает
    return png(name, text(W // 2, 50, s, 28, '#e8edf2', anchor='middle'), W, STRIP)


def side(name, title, sub):
    # текст слева от экрана телефона
    lines = [text(80, 300, title, 48, weight=700)]
    for i, s in enumerate(sub):
        lines.append(text(80, 360 + i * 44, s, 30, '#c9d2dc'))
    return png(name, ''.join(lines), 760, H)


def enc(args, out):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *args, '-r', str(FPS), '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-an', str(out)], check=True)
    return out


parts = []

# 1. титр
title = card('title', [
    LOGO.format(x=W // 2 - 48, y=150, s=96),
    text(W // 2, 330, 'Повтор', 72, weight=700, anchor='middle'),
    text(W // 2, 390, 'Считает повторения по камере и подсказывает по технике', 32, '#dfe5ec', anchor='middle'),
    text(W // 2, 436, 'Работает в браузере на телефоне и компьютере. Видео не уходит с устройства', 26, '#9aa6b4', anchor='middle'),
    text(W // 2, 640, 'В демо вместо камеры — стоковые ролики Mixkit. Приложение то же, что на сайте porphyras.github.io/povtor', 20, '#7d8a99', anchor='middle'),
])
parts.append(enc(['-loop', '1', '-t', '5', '-i', str(title)], D / 'p1.mp4'))

# 2. телефон: экран по центру справа, подписи слева
ph = 'phone'
caps = [
    (side('ph1', 'На телефоне', ['Главный экран: 10 упражнений', 'по группам — ноги, руки, пресс']), 0, t(ph, 'приседания')),
    (side('ph2', 'Приседания', ['Скелет и счёт в реальном времени.', 'В кадре двое — считается один человек']), t(ph, 'приседания'), t(ph, 'итог')),
    (side('ph3', 'Итог подхода', ['Сколько повторений и сколько', 'из них без ошибок техники']), t(ph, 'итог'), END[ph] + 1),
]
inputs = ['-i', str(D / 'raw-phone.webm')] + sum([['-i', str(c[0])] for c in caps], [])
f = f'color=c={BG}:s={W}x{H}:r={FPS}:d={END[ph]:.2f}[bg];[0:v]scale=-2:{H},fps={FPS}[v];[bg][v]overlay=x=820:y=0:shortest=1[a0];'
for i, (_, a, b) in enumerate(caps):
    f += f"[a{i}][{i + 1}:v]overlay=0:0:enable='between(t,{a:.2f},{b:.2f})'[a{i + 1}];"
parts.append(enc([*inputs, '-filter_complex', f.rstrip(';').rsplit('[', 1)[0] + '[out]', '-map', '[out]', '-t', f'{END[ph]:.2f}'], D / 'p2.mp4'))

# 3. компьютер: запись чуть уменьшена, подписи — в полосе под ней
dk = 'desktop'
steps = [
    ('На компьютере: видео слева, счёт и подсказки справа', 'главная', 'встань боком'),
    ('Стоит не тем боком — приложение просит повернуться', 'встань боком', 'отжимания'),
    ('Отжимания: скелет и счёт в реальном времени', 'отжимания', 'итог отжиманий'),
    ('Итог подхода', 'итог отжиманий', 'подсказки'),
    ('Подсказка по технике: «Ниже» — опускаться глубже', 'подсказки', 'итог с подсказками'),
    ('Итог: сколько повторений без ошибок и какие были подсказки', 'итог с подсказками', 'планка'),
    ('Планка: таймер идёт, только пока человек в позе', 'планка', 'итог планки'),
    ('Итог планки: время в позе и без ошибок', 'итог планки', 'история'),
    ('История: график за неделю, все подходы, выгрузка в CSV', 'история', 'конец'),
]
# подпись подготовки планки начинается сразу после итога с подсказками + пауза
pill_files = [strip(f'dk{i}', s) for i, (s, _, _) in enumerate(steps)]
inputs = ['-i', str(D / 'raw-desktop.webm')] + sum([['-i', str(p)] for p in pill_files], [])
sh = H - STRIP
sw = round(W * sh / H / 2) * 2
f = f'[0:v]fps={FPS},scale={sw}:{sh},pad={W}:{H}:{(W - sw) // 2}:0:color={BG}[a0];'
for i, (_, a, b) in enumerate(steps):
    ta, tb = t(dk, a), t(dk, b)
    if a == 'планка':
        ta = t(dk, 'итог с подсказками') + 3.6
    if b == 'планка':
        tb = t(dk, 'итог с подсказками') + 3.6
    f += f"[a{i}][{i + 1}:v]overlay=0:{sh}:enable='between(t,{ta:.2f},{tb:.2f})'[a{i + 1}];"
f = f.rstrip(';')
last = f.rsplit('[', 1)[1].rstrip(']')
parts.append(enc([*inputs, '-filter_complex', f, '-map', f'[{last}]', '-t', f'{END[dk]:.2f}'], D / 'p3.mp4'))

# 4. финальный титр
end = card('end', [
    LOGO.format(x=W // 2 - 40, y=200, s=80),
    text(W // 2, 360, 'porphyras.github.io/povtor', 48, weight=700, anchor='middle'),
    text(W // 2, 416, 'Открывается в браузере, установка не нужна', 28, '#c9d2dc', anchor='middle'),
    text(W // 2, 560, 'Колосов Егор, Смагулов Руслан', 26, '#9aa6b4', anchor='middle'),
    text(W // 2, 600, 'Проектная деятельность, 2026', 22, '#7d8a99', anchor='middle'),
])
parts.append(enc(['-loop', '1', '-t', '4', '-i', str(end)], D / 'p4.mp4'))

lst = D / 'parts.txt'
lst.write_text(''.join(f"file '{p}'\n" for p in parts))
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', str(lst), '-c', 'copy', '-movflags', '+faststart', str(OUT)], check=True)
print('готово:', OUT)
