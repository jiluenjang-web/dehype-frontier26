"""Render a captioned walkthrough from the built reviewer's verified outputs."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

DATA = json.load(sys.stdin)
OUTPUT = Path(sys.argv[1]).resolve()
SIZE = (1600, 900)
BG, PAPER, INK = "#122920", "#f6f3e9", "#173228"
GREEN, MINT, MUTED = "#287653", "#b4ecca", "#51695e"


def font(size, bold=False):
    return ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", size, index=1 if bold else 0)


def wrap(draw, text, width, face):
    lines = [""]
    for word in text.split():
        candidate = f"{lines[-1]} {word}".strip()
        if lines[-1] and draw.textlength(candidate, font=face) > width:
            lines.append(word)
        else:
            lines[-1] = candidate
    return "\n".join(lines)


SCENES = [
    ("What does the offer actually say?", "Coupon eligibility wording", [
        ("OFFER TEXT", DATA["claim"]),
        ("SOURCE", "Bundled synthetic example. Open the reviewer and select Coupon eligibility wording."),
    ], "A coupon can look simple until you read the fine print. In Dehype two point oh, choose the coupon eligibility sample to see how the OpenBuild comparison works."),
    ("Run the local check", "Local rules", [
        ("LOCAL VERDICT", DATA["local"]),
        ("NEXT ACTION", "The offer is detected. Its eligibility needs more evidence."),
    ], "First, run the check using local rules. Dehype detects the coupon, but reports insufficient evidence for this phrasing."),
    ("Compare against the AI example", "Example AI response · simulated, offline", [
        ("LOCAL  /  EXAMPLE-ASSISTED", f'{DATA["local"]}  /  {DATA["example"]}'),
        *zip(DATA["terms"][::2], DATA["terms"][1::2]),
    ], "Now enable the simulated AI response. Dehype checks each proposed quote against the source. The example identifies the Brass finish, an eighty dollar order minimum, and first-time customers."),
    ("Download the evidence", "Download report (.txt)", [
        ("SAVED FILE", DATA["filename"]),
        ("IN THE REPORT", "Analysis method, both verdicts, quoted evidence, and what to check next."),
        ("TRY IT YOURSELF", "The interactive reviewer works without an extension or API key."),
    ], "Finally, download the plain-text report. It includes both verdicts, the quoted conditions, and next steps. You can try the same walkthrough without an API key."),
]


def frame(path, i, title, mode, rows, caption):
    image = Image.new("RGB", SIZE, BG)
    draw = ImageDraw.Draw(image)
    draw.text((78, 60), "Dehype2.0", font=font(39, True), fill=PAPER)
    draw.text((1520, 68), "AI OPENBUILD", font=font(25, True), fill=MINT, anchor="ra")
    draw.text((78, 132), title, font=font(64, True), fill=PAPER)
    draw.rounded_rectangle((78, 238, 1522, 724), radius=27, fill=PAPER)
    draw.rounded_rectangle((113, 267, 1487, 323), radius=12, fill="#e0ede2")
    draw.text((136, 281), mode, font=font(26, True), fill=GREEN)
    y = 346
    for label, value in rows:
        draw.text((136, y), label.upper(), font=font(19, True), fill=GREEN)
        face = font(32, "VERDICT" in label or "ASSISTED" in label)
        body = wrap(draw, value, 1285, face)
        draw.multiline_text((136, y + 27), body, font=face, fill=INK, spacing=7)
        y += 80 + 39 * body.count("\n")
    assert y <= 750
    draw.multiline_text((79, 758), wrap(draw, caption, 1390, font(26)), font=font(26), fill=PAPER, spacing=8)
    for j in range(len(SCENES)):
        x = 79 + j * 37
        draw.rounded_rectangle((x, 864, x + 27, 870), radius=3, fill=MINT if j == i else MUTED)
    image.save(path)


def run(*args):
    subprocess.run(args, check=True)


with tempfile.TemporaryDirectory() as directory:
    work = Path(directory)
    segments = []
    for i, (title, mode, rows, speech) in enumerate(SCENES):
        still, voice, clip = (work / f"{i}.{suffix}" for suffix in ("png", "aiff", "mp4"))
        frame(still, i, title, mode, rows, speech)
        run("say", "-v", "Samantha", "-r", "157", "-o", str(voice), speech)
        run("ffmpeg", "-v", "error", "-loop", "1", "-framerate", "24", "-i", str(still), "-i", str(voice),
            "-af", "adelay=300,apad=pad_dur=0.6", "-c:v", "libx264", "-preset", "fast", "-crf", "19",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "48000", "-shortest", str(clip))
        segments.append(f"file '{clip.name}'")
    listing = work / "clips.txt"
    listing.write_text("\n".join(segments) + "\n")
    run("ffmpeg", "-v", "error", "-n", "-f", "concat", "-safe", "1", "-i", str(listing),
        "-c", "copy", "-movflags", "+faststart", str(OUTPUT))
