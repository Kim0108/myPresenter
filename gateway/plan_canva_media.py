"""Turn one verified page of Canva or Google Slides into a media attachment, independently of the deck library."""
import asyncio
import base64
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

from aiohttp import web
from plan_assets import MIB, checked_name, matches_file

INVALID = "Check the link again. The saved page is unavailable."
EXPORT = "Cannot verify this animation. Choose Poster or attach an MP4."
LONGEST = 600000
# A video or sound of Google Slides that plays from its own file, and a round of its animated pictures.
MEDIA_NAME = re.compile(r"[0-9]{1,3}-[0-9]{1,3}\.(?:mp4|mkv|mka)|loop-[0-9]{1,3}-[0-9]{1,3}\.mov")
ENV = {k: os.environ[k] for k in ("PATH", "LD_LIBRARY_PATH", "LANG") if k in os.environ}


def demuxer(path):
    return "matroska" if path.suffix in (".mkv", ".mka") else "mov"


def probe(path, kind="video"):
    response = subprocess.run(["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", demuxer(path),
        "-show_entries", "format=duration:stream=codec_type", "-of", "json", str(path)],
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        env=ENV, timeout=12, check=True)
    meta = json.loads(response.stdout)
    kinds = {s["codec_type"] for s in meta["streams"]}
    ms = round(float(meta["format"]["duration"]) * 1000)
    if kind not in kinds or not 0 < ms <= LONGEST:
        raise ValueError(EXPORT)
    return ms, "audio" in kinds


def manifest(stream):
    header = stream.readline(MIB)
    if not header.endswith(b"\n"):
        raise ValueError(INVALID)
    source = json.loads(header)
    pages = []
    offset = stream.tell()
    for index, (label, size, thumb, mov) in enumerate(source["slides"], 1):
        page = int(label.split(".")[0])
        if page == len(pages) + 1:
            pages.append([])
        if page != len(pages) or not 1 <= page <= 150 or len(pages[-1]) > 100:
            raise ValueError(INVALID)
        if not (0 < size <= 32 * MIB and 0 < thumb <= 2 * MIB and 0 <= mov <= 1536 * MIB):
            raise ValueError(INVALID)
        pages[-1].append((index, offset, size, thumb, mov))
        offset += size + thumb + mov
    media = []
    for one in source.get("media", []):
        steps = one["slides"]
        place = one["place"]
        if not (MEDIA_NAME.fullmatch(one["file"]) and 0 < one["bytes"] <= 2048 * MIB and steps
                and all(type(n) is int and 1 <= n <= len(source["slides"]) for n in steps)
                and (place is None or len(place) == 4 and all(-8000 < float(n) < 8000 for n in place))):
            raise ValueError(INVALID)
        media.append(Media(one["file"], offset, one["bytes"], place, min(int(one["volume"]), 100),
                           bool(one["looping"]), min(steps), max(steps)))
        offset += one["bytes"]
    if not pages or offset != os.fstat(stream.fileno()).st_size:
        raise ValueError(INVALID)
    return source, pages, media


@dataclass(frozen=True)
class Media:
    file: str
    offset: int
    bytes: int
    # Left, top, width and height on a slide of 1920 by 1080. A sound has none.
    place: list | None
    volume: int
    looping: bool
    # The first and last step of the deck that show it, from 1.
    first: int
    last: int


def of_page(media, parts):
    """The videos and sounds that begin on this page. One that plays on from an earlier page belongs there."""
    return [m for m in media if parts[0][0] <= m.first <= parts[-1][0]]


@dataclass(frozen=True)
class Step:
    path: Path
    millis: int
    sound: bool

    @property
    def motion(self):
        return 0 if self.path.suffix == ".jpg" else self.millis


@dataclass(frozen=True, eq=False)
class Layer:
    path: Path
    millis: int
    sound: bool
    place: list | None
    volume: int
    looping: bool
    # Steps of the page, from 0.
    first: int
    last: int


def layer(path, media, parts):
    millis, sound = probe(path, "video" if media.place else "audio")
    return Layer(path, millis, sound, media.place, media.volume, media.looping,
                 media.first - parts[0][0], min(media.last, parts[-1][0]) - parts[0][0])


def timeline(steps, layers):
    """A step that shows a video lasts until the video ends. As at the booth, it begins after the motion of its step."""
    lengths = [s.millis for s in steps]
    starts = {}
    for one in sorted(layers, key=lambda item: item.last):
        begin = starts[one] = sum(lengths[:one.first]) + steps[one.first].motion
        lengths[one.last] += max(0, begin + one.millis - sum(lengths[:one.last + 1]))
    if sum(lengths) > LONGEST:
        raise ValueError(EXPORT)
    return lengths, starts


def unpack(stream, offset, size, target):
    stream.seek(offset)
    with target.open("xb") as out:
        while size:
            chunk = stream.read(min(size, MIB))
            if not chunk:
                raise ValueError(INVALID)
            out.write(chunk)
            size -= len(chunk)
    return target


def preview(job, ident, name):
    result = []
    with (job / "ready").open("rb") as stream:
        source, pages, media = manifest(stream)
        remaining = 2500 * 1024
        for number, parts in enumerate(pages, 1):
            _, offset, size, thumb, _ = parts[-1]
            stream.seek(offset + size)
            image = stream.read(thumb) if thumb <= min(remaining, 96 * 1024) else b""
            remaining -= len(image)
            info = {"thumbnail": base64.b64encode(image).decode(), "motion": False, "audio": False, "millis": 0}
            own = of_page(media, parts)
            if number not in source.get("review", []) and (own or any(p[-1] for p in parts)):
                try:
                    details = [Step(clip, *probe(clip)) if mov else Step(job / f"{index:03}.jpg", 1000, False)
                               for index, _, _, _, mov in parts for clip in [job / f"{index:03}.mov"]]
                    layers = [layer(job / "media" / m.file, m, parts) for m in own]
                    info.update(motion=True, audio=any(d.sound for d in details + layers),
                                millis=sum(timeline(details, layers)[0]))
                except (OSError, ValueError, KeyError, subprocess.SubprocessError):
                    pass  # A still is safe even when motion cannot be confirmed.
            result.append(info)
    return {"id": ident, "name": name, "pages": result}


def compose(steps, layers, output, rate="25", width=None, limit=None):
    """The command that makes one video of a page. Clips keep their order, a video plays at its own place."""
    lengths, starts = timeline(steps, layers)
    total = sum(lengths)
    audio = any(s.sound for s in steps + layers)
    command = ["ffmpeg", "-nostdin", "-loglevel", "error", "-filter_complex_threads", "2"]
    filters, streams = [], []
    # Every picture has the size of the result before a video is placed, so nothing is scaled twice.
    wide = width or 1920
    size = f"scale={wide}:{round(wide * 9 / 16 / 2) * 2}:flags=bicubic," if layers else f"scale={width}:-2," if width else ""
    unit = wide / 1920
    for i, (step, millis) in enumerate(zip(steps, lengths)):
        seconds = millis / 1000
        command += ["-threads", "1", "-protocol_whitelist", "file"]
        command += ["-f", "mov" if step.motion else "image2", "-i", str(step.path)]
        hold = ""
        if not step.motion:
            # Decoded once. The same picture then lasts as long as the step.
            hold = f",loop=-1:1:0,setpts=N/{rate}/TB,trim=duration={seconds}"
        elif millis > step.millis:
            # The last picture stays while a video plays on.
            hold = f",tpad=stop_mode=clone:stop_duration={(millis - step.millis) / 1000}"
        filters.append(f"[{i}:v]setpts=PTS-STARTPTS,{size}format=yuv420p,setsar=1{hold}[v{i}]")
        streams.append(f"[v{i}]")
        if audio:
            start = f"[{i}:a]aresample=48000,apad" if step.sound else "anullsrc=r=48000:cl=stereo"
            filters.append(f"{start},atrim=duration={seconds},asetpts=PTS-STARTPTS[a{i}]")
            streams.append(f"[a{i}]")
    filters.append("".join(streams) + f"concat=n={len(steps)}:v=1:a={int(audio)}[scene]" + ("[sound]" if audio else ""))
    scene, sounds = "[scene]", ["[sound]"]
    for i, one in enumerate(layers, len(steps)):
        begin, end = starts[one] / 1000, sum(lengths[:one.last + 1]) / 1000
        command += ["-threads", "2", "-protocol_whitelist", "file", *(["-stream_loop", "-1"] if one.looping else []),
                    "-f", demuxer(one.path), "-i", str(one.path)]
        if one.place:
            x, y, w, h = (round(float(n) * unit) for n in one.place)
            filters.append(f"[{i}:v]scale={max(2, w)}:{max(2, h)}:force_original_aspect_ratio=decrease,setsar=1,"
                           f"trim=duration={end - begin},setpts=PTS-STARTPTS+{begin}/TB[m{i}]")
            filters.append(f"{scene}[m{i}]overlay=x={x}+({w}-w)/2:y={y}+({h}-h)/2:eof_action=repeat:"
                           f"enable='between(t,{begin},{end})'[s{i}]")
            scene = f"[s{i}]"
        if one.sound:
            filters.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo,volume={one.volume / 100},"
                           f"atrim=duration={end - begin},asetpts=PTS-STARTPTS,adelay={round(begin * 1000)}:all=1[n{i}]")
            sounds.append(f"[n{i}]")
    if len(sounds) > 1:
        filters.append("".join(sounds) + f"amix=inputs={len(sounds)}:duration=first:normalize=0,alimiter=limit=0.97:level=0[mix]")
    command += ["-filter_complex", ";".join(filters), "-map", scene]
    if audio:
        command += ["-map", "[mix]" if len(sounds) > 1 else "[sound]", "-c:a", "aac", "-b:a", "192k"]
    if limit:
        command += ["-t", str(limit)]
    command += ["-c:v", "libx264", "-preset", "veryfast", *([] if width else ["-crf", "18"]), "-threads", "3",
                "-fps_mode", "vfr", "-movflags", "+faststart", "-f", "mp4", str(output)]
    return command, total, audio


def frame_rate(source):
    rate = source.get("frame_rate") or "30"
    return rate if re.fullmatch(r"[0-9]{2}(?:\.[0-9]{1,3})?", rate) else "30"


def encode(steps, output, layers=(), rate="25"):
    """Preserve clip order and pad only silent sections of a page that has audio."""
    command, total, audio = compose(steps, list(layers), output, rate)
    subprocess.run(command, env=ENV, timeout=145 + total / 1000, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL, check=True)
    duration, sound = probe(output)
    if sound != audio or abs(duration - total) > 250:
        raise ValueError(EXPORT)


@dataclass(frozen=True)
class Selection:
    path: Path
    page: int
    name: str
    ext: str
    checksum: str

    def origin(self, stage):
        # Only the paired booth sees the public source, never the file list or a log.
        with self.path.open('rb') as stream:
            source, _, _ = manifest(stream)
        version = source.get('version')
        if not version:
            return ''
        return json.dumps({'url': source['url'], 'version': version, 'page': self.page,
                           'video': self.ext == '.mp4', 'audio': self.ext == '.mp4' and probe(stage)[1]},
                          separators=(',', ':'))

    def write(self, stage, maximum):
        with self.path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != self.checksum:
                raise ValueError(INVALID)
            stream.seek(0)
            source, pages, media = manifest(stream)
            parts = pages[self.page - 1]
            own = of_page(media, parts)
            if self.ext == ".jpg":
                _, offset, size, _, _ = parts[-1]
                stream.seek(offset)
                with stage.open("xb") as out:
                    out.write(stream.read(size))
            else:
                if not (own or any(p[-1] for p in parts)) or self.page in source.get("review", []):
                    raise ValueError(EXPORT)
                with tempfile.TemporaryDirectory(dir=stage.parent) as work:
                    steps = []
                    for index, offset, size, thumb, mov in parts:
                        target = unpack(stream, offset + (size + thumb if mov else 0), mov or size,
                                        Path(work) / (str(index) + (".mov" if mov else ".jpg")))
                        steps.append(Step(target, *(probe(target) if mov else (1000, False))))
                    layers = [layer(unpack(stream, m.offset, m.bytes, Path(work) / m.file), m, parts) for m in own]
                    encode(steps, stage, layers, frame_rate(source))
        size = stage.stat().st_size
        if size > maximum:
            raise web.HTTPUnprocessableEntity(text="This page is too large for a card. Use a shorter video.")
        with stage.open("rb") as out:
            if not matches_file(out.read(16), self.ext):
                raise ValueError(INVALID)
            out.seek(0)
            return size, hashlib.file_digest(out, "sha256").hexdigest()

    async def download(self, stage, maximum):
        try:
            return await asyncio.to_thread(self.write, stage, maximum)
        except (IndexError, KeyError, TypeError, ValueError, OSError, subprocess.SubprocessError) as err:
            raise web.HTTPUnprocessableEntity(text=EXPORT if self.ext == ".mp4" else INVALID) from err


def select(packages, booth, body):
    ident, page, video = body.get("package"), body.get("page"), body.get("video")
    if (not isinstance(ident, str) or not re.fullmatch("canva-p[a-f0-9]{32}", ident) or
            type(page) is not int or not 1 <= page <= 150 or type(video) is not bool):
        raise web.HTTPBadRequest(text=INVALID)
    row = packages.db.execute("SELECT * FROM plan_canva WHERE booth=? AND id=?", (booth, ident)).fetchone()
    if not row:
        raise web.HTTPNotFound(text=INVALID)
    title = re.sub(r'[/\\:*?<>|"\x00-\x1f]', "-", row["name"]).strip().encode()[:150].decode(errors="ignore")
    name, ext = checked_name(f"{title or 'Slides'} · {page}" + (".mp4" if video else ".jpg"))
    return Selection(packages.root / ident, page, name, ext, row["digest"])
