"""Speech-to-text bench (27 Nov): 20 phrases x 5 macOS `say` voices x clean / quiet headset / people talking
nearby, each sent to an OpenAI-compatible transcription server with three request settings. Needs macOS
(`say`), ffmpeg and numpy. Usage: python3 server/eval/stt-bench.py <out_dir> [base_url, default local whisper.cpp]"""
import io, json, os, re, subprocess, sys, wave, urllib.request, uuid, time
import numpy as np

OUT = sys.argv[1]
URL = (sys.argv[2] if len(sys.argv) > 2 else 'http://127.0.0.1:8795/v1') + '/audio/transcriptions'
os.makedirs(OUT, exist_ok=True)
SR = 16000

PHRASES = [
    "A 30 second rest timer",
    "A shopping list for eggs, oat milk and bread",
    "Count my push ups",
    "Tell Anna I'm running ten minutes late",
    "Remind me to take the pasta off in twelve minutes",
    "A timer for boiling eggs, seven minutes",
    "A to do list for today",
    "Track how many glasses of water I drink",
    "Flip a coin",
    "A packing list for the gym: towel, shoes and a water bottle",
    "Help me pick what to cook tonight",
    "A five minute plank countdown",
    "Send my mum a message saying I'm on the train",
    "Keep score for a table tennis game",
    "Oat milk",
    "Bananas",
    "Chicken breast",
    "Toothpaste",
    "Yes",
    "Five minutes",
]
VOICES = ["Samantha", "Daniel", "Milena", "Rishi", "Karen"]
CONFIGS = {
    "now": {},
    "en": {"language": "en"},
    "en+prompt": {"language": "en", "prompt": "A small app for my glasses: a timer, a list, a counter, a reminder or a message."},
}
NUM = {"zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8",
       "nine": "9", "ten": "10", "eleven": "11", "twelve": "12", "thirty": "30", "fifteen": "15", "twenty": "20"}


def norm(s):
    s = s.lower().replace("-", " ").replace("to-do", "to do").replace("todo", "to do")
    s = re.sub(r"[^\w\s']", " ", s)
    s = s.replace("i'm", "i am").replace("'", "")
    w = [NUM.get(t, t) for t in s.split()]
    return w


def wer(ref, hyp):
    r, h = norm(ref), norm(hyp)
    d = np.zeros((len(r) + 1, len(h) + 1), dtype=int)
    d[:, 0] = range(len(r) + 1)
    d[0, :] = range(len(h) + 1)
    for i in range(1, len(r) + 1):
        for j in range(1, len(h) + 1):
            d[i, j] = min(d[i - 1, j] + 1, d[i, j - 1] + 1, d[i - 1, j - 1] + (r[i - 1] != h[j - 1]))
    return d[len(r), len(h)] / max(1, len(r))


def synth(text, voice):
    key = re.sub(r"\W+", "_", f"{voice}_{text}")[:80]
    raw = os.path.join(OUT, key + ".raw")
    if not os.path.exists(raw):
        aiff = raw[:-4] + ".aiff"
        subprocess.run(["say", "-v", voice, "-o", aiff, text], check=True)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", aiff, "-ar", str(SR), "-ac", "1", "-f", "s16le", raw], check=True)
        os.remove(aiff)
    return np.fromfile(raw, dtype="<i2").astype(float)


def lowpass(x, hz):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X[f > hz] = 0
    return np.fft.irfft(X, len(x))


def at_rms(x, target):
    r = np.sqrt((x ** 2).mean()) or 1
    return x * (target / r)


rng = np.random.default_rng(7)
BABBLE_SRC = None


def babble(n):
    global BABBLE_SRC
    if BABBLE_SRC is None:
        parts = [synth("The weather today is fine and the train is on time, we will meet at the station after lunch", v) for v in ("Fred", "Moira", "Tessa")]
        m = max(len(p) for p in parts)
        BABBLE_SRC = sum(np.pad(p, (0, m - len(p))) for p in parts)
    reps = int(np.ceil(n / len(BABBLE_SRC))) + 1
    b = np.tile(BABBLE_SRC, reps)
    s = rng.integers(0, len(BABBLE_SRC))
    return b[s:s + n]


def degrade(x, kind):
    pad = np.zeros(int(0.8 * SR))
    x = np.concatenate([pad, x, pad])
    if kind == "clean":
        y = at_rms(x, 1500)
    elif kind == "quiet_narrow":  # a Bluetooth headset mic, spoken softly
        y = at_rms(lowpass(x, 3600), 350) + rng.normal(0, 25, len(x))
    elif kind == "babble":  # people talking nearby, 8 dB below the voice
        v = at_rms(x, 1500)
        b = babble(len(x))
        b = b * (np.sqrt((v ** 2).mean()) / np.sqrt((b ** 2).mean())) * 10 ** (-8 / 20)
        y = v + b
    elif kind == "silence":
        y = rng.normal(0, 20, len(x))
    elif kind == "babble_only":
        y = at_rms(babble(len(x)), 300)
    return np.clip(y, -32768, 32767).astype("<i2")


def wav_bytes(pcm):
    buf = io.BytesIO()
    w = wave.open(buf, "wb")
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes()); w.close()
    return buf.getvalue()


def transcribe(pcm, fields):
    b = uuid.uuid4().hex
    body = b""
    for k, v in {**fields, "response_format": "json"}.items():
        body += f"--{b}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode()
    body += f"--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"s.wav\"\r\nContent-Type: audio/wav\r\n\r\n".encode() + wav_bytes(pcm) + f"\r\n--{b}--\r\n".encode()
    req = urllib.request.Request(URL, data=body, headers={"Content-Type": f"multipart/form-data; boundary={b}"})
    t = time.time()
    j = json.load(urllib.request.urlopen(req, timeout=60))
    return j.get("text", "").strip(), time.time() - t


def clean(text):  # same as server cleanTranscript
    s = re.sub(r"\[[^\]]*\]|\([^)]*\)|\*[^*]*\*", " ", text)
    s = re.sub(r"\s+", " ", s).strip()
    return s if re.search(r"\w", s) else ""


rows = []
for kind in ("silence", "babble_only"):
    pcm = degrade(np.zeros(SR * 2), kind)
    for c, f in CONFIGS.items():
        t, _ = transcribe(pcm, f)
        rows.append({"phrase": "", "voice": "-", "kind": kind, "config": c, "text": t, "clean": clean(t), "wer": 0.0 if not clean(t) else 1.0})
        print(kind, c, repr(t), flush=True)

for kind in ("clean", "quiet_narrow", "babble"):
    for voice in VOICES:
        for p in PHRASES:
            pcm = degrade(synth(p, voice), kind)
            for c, f in CONFIGS.items():
                t, secs = transcribe(pcm, f)
                e = wer(p, clean(t))
                rows.append({"phrase": p, "voice": voice, "kind": kind, "config": c, "text": t, "clean": clean(t), "wer": e, "secs": secs})
                if e > 0:
                    print(f"{kind:12} {voice:8} {c:9} {e:.2f} {p!r} -> {t!r}", flush=True)
    json.dump(rows, open(os.path.join(OUT, "rows.json"), "w"), indent=1)

json.dump(rows, open(os.path.join(OUT, "rows.json"), "w"), indent=1)
print("\nSUMMARY (mean WER, exact-phrase rate)")
for kind in ("clean", "quiet_narrow", "babble"):
    for c in CONFIGS:
        rs = [r for r in rows if r["kind"] == kind and r["config"] == c]
        line = f"{kind:12} {c:9} WER {np.mean([r['wer'] for r in rs]):.3f} exact {np.mean([r['wer'] == 0 for r in rs]):.2f}"
        per = " ".join(f"{v}:{np.mean([r['wer'] for r in rs if r['voice'] == v]):.2f}" for v in VOICES)
        print(line, "|", per)
