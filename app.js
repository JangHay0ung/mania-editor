(function () {
"use strict";

// ───── core/osu-format ─────
function xToLane(x, keyCount) {
    const lane = Math.floor(x * keyCount / 512);
    return Math.min(Math.max(lane, 0), keyCount - 1);
}
function laneToX(lane, keyCount) {
    return Math.floor((lane * 512 + 256) / keyCount);
}
function getKeyCount(map) {
    return Math.round(Number(map.difficulty.CircleSize ?? 4));
}
const KV_SECTIONS = [
    "General",
    "Editor",
    "Metadata",
    "Difficulty"
];
function parseKV(line, target) {
    const idx = line.indexOf(":");
    if (idx < 0) return;
    target[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
}
function parseTimingPoint(line) {
    const p = line.split(",");
    if (p.length < 2) return null;
    const uninherited = p[6] === undefined ? true : p[6].trim() === "1";
    return {
        time: Number(p[0]),
        beatLength: Number(p[1]),
        meter: p[2] !== undefined ? Number(p[2]) : 4,
        sampleSet: p[3] !== undefined ? Number(p[3]) : 0,
        sampleIndex: p[4] !== undefined ? Number(p[4]) : 0,
        volume: p[5] !== undefined ? Number(p[5]) : 100,
        uninherited,
        effects: p[7] !== undefined ? Number(p[7]) : 0
    };
}
function parseHitObject(line, keyCount) {
    const p = line.split(",");
    if (p.length < 5) return null;
    const x = Number(p[0]);
    const time = Number(p[2]);
    const type = Number(p[3]);
    const hitSound = Number(p[4]);
    const lane = xToLane(x, keyCount);
    const isHold = (type & 128) !== 0;
    if (isHold) {
        const rest = (p[5] ?? "").split(":");
        const endTime = Number(rest[0]);
        const hitSample = rest.slice(1).join(":");
        return {
            time,
            lane,
            endTime,
            hitSound,
            hitSample
        };
    }
    return {
        time,
        lane,
        hitSound,
        hitSample: p[5] ?? "0:0:0:0:"
    };
}
function parseOsu(text) {
    const map = {
        formatVersion: 14,
        general: {},
        editor: {},
        metadata: {},
        difficulty: {},
        events: [],
        timingPoints: [],
        colours: [],
        notes: []
    };
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
    let section = "";
    const hitObjectLines = [];
    for (const raw of lines){
        const line = raw.trim();
        if (line === "") continue;
        const ver = line.match(/^osu file format v(\d+)/);
        if (ver) {
            map.formatVersion = Number(ver[1]);
            continue;
        }
        if (line.startsWith("//")) continue;
        const sec = line.match(/^\[(.+)\]$/);
        if (sec) {
            section = sec[1];
            continue;
        }
        switch(section){
            case "General":
                parseKV(line, map.general);
                break;
            case "Editor":
                parseKV(line, map.editor);
                break;
            case "Metadata":
                parseKV(line, map.metadata);
                break;
            case "Difficulty":
                parseKV(line, map.difficulty);
                break;
            case "Events":
                map.events.push(line);
                break;
            case "TimingPoints":
                {
                    const tp = parseTimingPoint(line);
                    if (tp) map.timingPoints.push(tp);
                    break;
                }
            case "Colours":
                map.colours.push(line);
                break;
            case "HitObjects":
                hitObjectLines.push(line);
                break;
        }
    }
    const keyCount = getKeyCount(map);
    for (const l of hitObjectLines){
        const note = parseHitObject(l, keyCount);
        if (note) map.notes.push(note);
    }
    map.notes.sort((a, b)=>a.time - b.time || a.lane - b.lane);
    return map;
}
function serializeKV(kv, sep) {
    return Object.entries(kv).map(([k, v])=>`${k}${sep}${v}`);
}
function serializeTimingPoint(tp) {
    return [
        tp.time,
        tp.beatLength,
        tp.meter,
        tp.sampleSet,
        tp.sampleIndex,
        tp.volume,
        tp.uninherited ? 1 : 0,
        tp.effects
    ].join(",");
}
function serializeNote(n, keyCount) {
    const x = laneToX(n.lane, keyCount);
    if (n.endTime !== undefined) {
        return `${x},192,${n.time},128,${n.hitSound},${n.endTime}:${n.hitSample}`;
    }
    return `${x},192,${n.time},1,${n.hitSound},${n.hitSample}`;
}
function serializeOsu(map) {
    const keyCount = getKeyCount(map);
    const out = [];
    out.push(`osu file format v${map.formatVersion}`, "");
    const general = {
        ...map.general,
        Mode: "3"
    };
    out.push("[General]", ...serializeKV(general, ": "), "");
    out.push("[Editor]", ...serializeKV(map.editor, ": "), "");
    out.push("[Metadata]", ...serializeKV(map.metadata, ":"), "");
    out.push("[Difficulty]", ...serializeKV(map.difficulty, ":"), "");
    out.push("[Events]", ...map.events, "");
    out.push("[TimingPoints]", ...map.timingPoints.map(serializeTimingPoint), "");
    if (map.colours.length > 0) out.push("[Colours]", ...map.colours, "");
    const notes = [
        ...map.notes
    ].sort((a, b)=>a.time - b.time || a.lane - b.lane);
    out.push("[HitObjects]", ...notes.map((n)=>serializeNote(n, keyCount)), "");
    return out.join("\n");
}
function createEmptyMap(opt) {
    const keyCount = opt.keyCount ?? 7;
    return {
        formatVersion: 14,
        general: {
            AudioFilename: opt.audioFilename,
            AudioLeadIn: "0",
            PreviewTime: "-1",
            Countdown: "0",
            SampleSet: "Soft",
            StackLeniency: "0.7",
            Mode: "3",
            LetterboxInBreaks: "0",
            SpecialStyle: "0",
            WidescreenStoryboard: "0"
        },
        editor: {
            DistanceSpacing: "1",
            BeatDivisor: "4",
            GridSize: "4",
            TimelineZoom: "1"
        },
        metadata: {
            Title: opt.title,
            TitleUnicode: opt.title,
            Artist: opt.artist,
            ArtistUnicode: opt.artist,
            Creator: opt.creator,
            Version: opt.version,
            Source: "",
            Tags: "",
            BeatmapID: "0",
            BeatmapSetID: "-1"
        },
        difficulty: {
            HPDrainRate: "8",
            CircleSize: String(keyCount),
            OverallDifficulty: "8",
            ApproachRate: "5",
            SliderMultiplier: "1.4",
            SliderTickRate: "1"
        },
        events: [
            "//Background and Video events",
            "//Break Periods"
        ],
        timingPoints: [
            {
                time: opt.offset,
                beatLength: 60000 / opt.bpm,
                meter: 4,
                sampleSet: 2,
                sampleIndex: 0,
                volume: 100,
                uninherited: true,
                effects: 0
            }
        ],
        colours: [],
        notes: []
    };
}


// ───── timing ─────
const makeRed = (time, bpm, meter = 4)=>({
        time,
        beatLength: 60000 / bpm,
        meter,
        sampleSet: 2,
        sampleIndex: 0,
        volume: 100,
        uninherited: true,
        effects: 0
    });
const makeGreen = (time, sv, src)=>({
        time,
        beatLength: -100 / sv,
        meter: src?.meter ?? 4,
        sampleSet: src?.sampleSet ?? 2,
        sampleIndex: src?.sampleIndex ?? 0,
        volume: src?.volume ?? 100,
        uninherited: false,
        effects: 0
    });
const bpmOf = (tp)=>60000 / tp.beatLength;
const svOf = (tp)=>-100 / tp.beatLength;
function segIndex(reds, t) {
    let idx = 0;
    for(let i = 0; i < reds.length; i++){
        if (reds[i].time <= t) idx = i;
        else break;
    }
    return idx;
}
function tickAt(reds, t, div) {
    return reds.length ? reds[segIndex(reds, t)].beatLength / div : 500 / div;
}
function snapTime(reds, t, div) {
    if (!reds.length) return Math.round(t);
    const i = segIndex(reds, t);
    const r = reds[i];
    const tick = r.beatLength / div;
    let res = r.time + Math.round((t - r.time) / tick) * tick;
    const next = reds[i + 1];
    if (next && res > next.time) res = next.time;
    return Math.round(res);
}
function snapDownTime(reds, t, div) {
    if (!reds.length) return Math.floor(t);
    const i = segIndex(reds, t);
    const r = reds[i];
    const tick = r.beatLength / div;
    return Math.round(r.time + Math.floor((t - r.time) / tick + 1e-9) * tick);
}
function stepTime(reds, cur, dir, div) {
    if (!reds.length) return cur;
    const i = segIndex(reds, cur + dir * 1e-6);
    const r = reds[i];
    const tick = r.beatLength / div;
    const k = (cur - r.time) / tick;
    // snapDownTime() stores grid positions as integer milliseconds. When the
    // true grid time is fractional, that rounding can leave k just below an
    // integer. The old 1e-6 beat tolerance then selected the *same* grid line
    // again, shortening (or collapsing) long notes at certain snap positions.
    const nearest = Math.round(k);
    const onGrid = Math.abs(cur - (r.time + nearest * tick)) <= 0.75;
    const target = dir > 0
        ? (onGrid ? nearest + 1 : Math.floor(k) + 1)
        : (onGrid ? nearest - 1 : Math.ceil(k) - 1);
    let t = r.time + target * tick;
    const next = reds[i + 1];
    if (dir > 0 && next && t > next.time - 1e-6) t = next.time;
    return t;
}


// ───── editor ─────
const swap = (c)=>({
        add: c.remove,
        remove: c.add,
        addT: c.removeT,
        removeT: c.addT
    });
const hits = (m, n)=>m.lane === n.lane && m.time <= (n.endTime ?? n.time) && (m.endTime ?? m.time) >= n.time;
class Editor {
    notes = [];
    timing = [];
    version = 0;
    undoStack = [];
    redoStack = [];
    redCache = null;
    get reds() {
        return this.redCache ??= this.timing.filter((t)=>t.uninherited);
    }
    load(notes, timing) {
        this.notes.splice(0, this.notes.length, ...notes);
        this.timing.splice(0, this.timing.length, ...timing);
        this.sortAll();
        this.undoStack = [];
        this.redoStack = [];
        this.version++;
    }
    overlaps(lane, start, end) {
        return this.notes.some((n)=>hits(n, {
                lane,
                time: start,
                endTime: end
            }));
    }
    noteAt(lane, t, tol, headMs = 0) {
        return this.notes.find((n)=>n.lane === lane && t >= n.time - tol && t <= (n.endTime ?? n.time + headMs) + tol);
    }
    replace(old, neu) {
        if (!old.length && !neu.length) return false;
        const oldSet = new Set(old);
        const others = this.notes.filter((n)=>!oldSet.has(n));
        const placed = [];
        for (const n of neu){
            if (others.some((m)=>hits(m, n)) || placed.some((m)=>hits(m, n))) return false;
            placed.push(n);
        }
        this.commit({
            add: neu,
            remove: old,
            addT: [],
            removeT: []
        });
        return true;
    }
    add(note) {
        return this.replace([], [
            note
        ]);
    }
    remove(note) {
        this.replace([
            note
        ], []);
    }
    setTimingPoint(tp) {
        const old = this.timing.filter((t)=>t.time === tp.time && t.uninherited === tp.uninherited);
        this.commit({
            add: [],
            remove: [],
            addT: [
                tp
            ],
            removeT: old
        });
    }
    replaceTiming(old, neu) {
        this.commit({
            add: [],
            remove: [],
            addT: [
                neu
            ],
            removeT: [
                old
            ]
        });
    }
    removeTiming(tp) {
        if (tp.uninherited && this.reds.length <= 1) return false;
        this.commit({
            add: [],
            remove: [],
            addT: [],
            removeT: [
                tp
            ]
        });
        return true;
    }
    undo() {
        const c = this.undoStack.pop();
        if (!c) return;
        this.apply(swap(c));
        this.redoStack.push(c);
    }
    redo() {
        const c = this.redoStack.pop();
        if (!c) return;
        this.apply(c);
        this.undoStack.push(c);
    }
    commit(c) {
        this.apply(c);
        this.undoStack.push(c);
        this.redoStack = [];
    }
    apply(c) {
        for (const r of c.remove){
            const i = this.notes.indexOf(r);
            if (i >= 0) this.notes.splice(i, 1);
        }
        for (const r of c.removeT){
            const i = this.timing.indexOf(r);
            if (i >= 0) this.timing.splice(i, 1);
        }
        this.notes.push(...c.add);
        this.timing.push(...c.addT);
        this.sortAll();
        this.version++;
    }
    sortAll() {
        this.notes.sort((a, b)=>a.time - b.time || a.lane - b.lane);
        this.timing.sort((a, b)=>a.time - b.time || Number(b.uninherited) - Number(a.uninherited));
        this.redCache = null;
    }
}


// ───── snap ─────
function planSnap(all, targets, snap, nextTick) {
    const moved = new Map();
    for (const n of all){
        if (!targets.has(n)) continue;
        const time = snap(n.time);
        let endTime = n.endTime === undefined ? undefined : snap(n.endTime);
        if (endTime !== undefined && endTime <= time) endTime = Math.round(nextTick(time));
        if (time < 0 || time === n.time && endTime === n.endTime) continue;
        moved.set(n, {
            ...n,
            time,
            endTime
        });
    }
    const cur = (n)=>moved.get(n) ?? n;
    const byLane = new Map();
    for (const n of all){
        const list = byLane.get(n.lane);
        if (list) list.push(n);
        else byLane.set(n.lane, [
            n
        ]);
    }
    let reverted = 0;
    for (const list of byLane.values()){
        for(;;){
            const sorted = [
                ...list
            ].sort((a, b)=>cur(a).time - cur(b).time);
            let fixed = false;
            for(let i = 1; i < sorted.length; i++){
                const a = sorted[i - 1], b = sorted[i];
                const ca = cur(a), cb = cur(b);
                if ((ca.endTime ?? ca.time) < cb.time) continue;
                const victim = moved.has(b) ? b : moved.has(a) ? a : null;
                if (!victim) continue;
                moved.delete(victim);
                reverted++;
                fixed = true;
                break;
            }
            if (!fixed) break;
        }
    }
    return {
        moved,
        reverted
    };
}


// ───── osz ─────
const CRC_TABLE = (()=>{
    const t = new Uint32Array(256);
    for(let n = 0; n < 256; n++){
        let c = n;
        for(let k = 0; k < 8; k++)c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();
function crc32(data) {
    let c = 0xffffffff;
    for(let i = 0; i < data.length; i++)c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ c >>> 8;
    return (c ^ 0xffffffff) >>> 0;
}
function makeZip(entries) {
    const enc = new TextEncoder();
    const now = new Date();
    const dosTime = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
    const dosDate = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const e of entries){
        const name = enc.encode(e.name);
        const crc = crc32(e.data);
        const size = e.data.length;
        const lh = new DataView(new ArrayBuffer(30));
        lh.setUint32(0, 0x04034b50, true);
        lh.setUint16(4, 20, true);
        lh.setUint16(6, 0x0800, true);
        lh.setUint16(8, 0, true);
        lh.setUint16(10, dosTime, true);
        lh.setUint16(12, dosDate, true);
        lh.setUint32(14, crc, true);
        lh.setUint32(18, size, true);
        lh.setUint32(22, size, true);
        lh.setUint16(26, name.length, true);
        lh.setUint16(28, 0, true);
        parts.push(new Uint8Array(lh.buffer), name, e.data);
        const ch = new DataView(new ArrayBuffer(46));
        ch.setUint32(0, 0x02014b50, true);
        ch.setUint16(4, 20, true);
        ch.setUint16(6, 20, true);
        ch.setUint16(8, 0x0800, true);
        ch.setUint16(10, 0, true);
        ch.setUint16(12, dosTime, true);
        ch.setUint16(14, dosDate, true);
        ch.setUint32(16, crc, true);
        ch.setUint32(20, size, true);
        ch.setUint32(24, size, true);
        ch.setUint16(28, name.length, true);
        ch.setUint32(42, offset, true);
        central.push(new Uint8Array(ch.buffer), name);
        offset += 30 + name.length + size;
    }
    const cdSize = central.reduce((s, c)=>s + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    return new Blob([
        ...parts,
        ...central,
        new Uint8Array(end.buffer)
    ], {
        type: "application/octet-stream"
    });
}


// ───── hitsound-data ─────
const HITSOUND_B64 = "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";


// ───── hitsound ─────

const HITSOUND_FILENAME = "normal-hitnormal.ogg";
function hitSoundBytes() {
    const bin = atob(HITSOUND_B64);
    const u = new Uint8Array(bin.length);
    for(let i = 0; i < bin.length; i++)u[i] = bin.charCodeAt(i);
    return u;
}
class HitSound {
    ctx;
    buffer = null;
    gain;
    active = new Set();
    constructor(ctx){
        this.ctx = ctx;
        this.gain = ctx.createGain();
        this.gain.gain.value = 0.7;
        this.gain.connect(ctx.destination);
    }
    async init() {
        try {
            this.buffer = await this.ctx.decodeAudioData(hitSoundBytes().buffer.slice(0));
        } catch  {
            this.buffer = null;
        }
    }
    set volume(v) {
        this.gain.gain.value = Math.min(1, Math.max(0, v));
    }
    playAt(when, count = 1) {
        if (!this.buffer) return;
        const n = Math.min(8, Math.max(1, count));
        for(let k = 0; k < n; k++){
            const src = this.ctx.createBufferSource();
            src.buffer = this.buffer;
            src.connect(this.gain);
            src.start(Math.max(when, this.ctx.currentTime));
            this.active.add(src);
            src.onended = ()=>this.active.delete(src);
        }
    }
    playNow() {
        void this.ctx.resume();
        this.playAt(0);
    }
    stopAll() {
        for (const s of this.active){
            s.onended = null;
            try {
                s.stop();
            } catch  {}
        }
        this.active.clear();
    }
}


// ───── audio ─────
// 음악과 히트사운드를 하나의 AudioContext 시계에서 재생한다.
// HTMLAudioElement의 미디어 시계와 AudioContext 시계를 변환하며 생기던 누적 오차를 제거한다.
class AudioEngine {
    static PEAK_MS = 5;
    ctx = new AudioContext();
    music = (()=>{
        const g = this.ctx.createGain();
        g.connect(this.ctx.destination);
        return g;
    })();
    source = null;
    buffer = null;
    peaks = new Float32Array(0);
    rate = 1;
    playing = false;
    starting = false;
    playToken = 0;
    fileBytes = null;
    fileName = "";
    epoch = 0;
    startCtx = 0;
    startPos = 0;
    constructor() {}
    async load(file) {
        await this.loadBytes(await file.arrayBuffer(), file.name);
    }
    async loadBytes(bytes, name) {
        this.pause();
        this.fileBytes = new Uint8Array(bytes.slice(0));
        this.fileName = name;
        this.buffer = await this.ctx.decodeAudioData(bytes.slice(0));
        this.startPos = 0;
        this.computePeaks();
    }
    computePeaks() {
        const b = this.buffer;
        const per = Math.max(1, Math.floor(b.sampleRate * AudioEngine.PEAK_MS / 1000));
        const n = Math.ceil(b.length / per);
        const peaks = new Float32Array(n);
        for(let ch = 0; ch < b.numberOfChannels; ch++){
            const d = b.getChannelData(ch);
            for(let i = 0; i < n; i++){
                let m = 0;
                const end = Math.min(b.length, (i + 1) * per);
                for(let j = i * per; j < end; j++){
                    const v = Math.abs(d[j]);
                    if (v > m) m = v;
                }
                if (m > peaks[i]) peaks[i] = m;
            }
        }
        this.peaks = peaks;
    }
    get durationMs() {
        return (this.buffer?.duration ?? 0) * 1000;
    }
    get timeMs() {
        if (!this.playing) return this.startPos * 1000;
        return Math.min(this.buffer.duration, this.startPos + Math.max(0, this.ctx.currentTime - this.startCtx) * this.rate) * 1000;
    }
    get posMs() {
        return this.timeMs;
    }
    ctxTimeFor(ms) {
        // 음악의 시작 위치/시각/재생속도를 그대로 역산하므로 히트사운드도 동일한 오디오 시계에 놓인다.
        return this.startCtx + (ms / 1000 - this.startPos) / this.rate;
    }
    async play() {
        if (!this.buffer || this.playing || this.starting) return;
        const token = ++this.playToken;
        this.starting = true;
        try {
            await this.ctx.resume();
            if (token !== this.playToken) return;
            const pos = Math.min(Math.max(0, this.startPos), this.buffer.duration);
            if (pos >= this.buffer.duration) this.startPos = 0;
            const startAt = this.ctx.currentTime + 0.025;
            const src = this.ctx.createBufferSource();
            src.buffer = this.buffer;
            src.playbackRate.setValueAtTime(this.rate, startAt);
            src.connect(this.music);
            this.source = src;
            this.startPos = pos >= this.buffer.duration ? 0 : pos;
            this.startCtx = startAt;
            src.onended = ()=>{
                if (this.source !== src) return;
                this.source = null;
                this.playing = false;
                this.starting = false;
                this.startPos = 0;
                this.epoch++;
            };
            src.start(startAt, this.startPos);
            this.playing = true;
            this.epoch++;
        } catch (err) {
            if (token === this.playToken) this.playing = false;
            console.error('Audio playback failed:', err);
        } finally {
            if (token === this.playToken) this.starting = false;
        }
    }
    pause() {
        if (!this.playing && !this.starting) return;
        ++this.playToken;
        if (this.playing) this.startPos = Math.min(this.buffer?.duration ?? 0, this.startPos + Math.max(0, this.ctx.currentTime - this.startCtx) * this.rate);
        const src = this.source;
        this.source = null;
        if (src) {
            src.onended = null;
            try { src.stop(); } catch {}
            try { src.disconnect(); } catch {}
        }
        this.playing = false;
        this.starting = false;
    }
    toggle() {
        this.playing ? this.pause() : this.play();
    }
    seek(ms) {
        const was = this.playing || this.starting;
        if (was) this.pause();
        this.startPos = Math.min(Math.max(ms / 1000, 0), this.buffer?.duration ?? 0);
        if (was) this.play();
        this.epoch++;
    }
    setRate(r) {
        const was = this.playing || this.starting;
        if (was) this.pause();
        this.rate = Math.max(0.05, Number(r) || 1);
        if (was) this.play();
    }
}

// ───── timeline ─────

const LANE_W = 56;
const LN_BODY = "#6b6b73";
const NOTE_H = 24;
const SNAP_COLORS = {
    2: "#FF0000",
    3: "#D41279",
    4: "#0000FF",
    6: "#D41279",
    8: "#FFFF00",
    12: "#FF3399",
    16: "#C0C0C0"
};
const gcdInt = (a, b)=>b ? gcdInt(b, a % b) : a;
const SNAP_ALPHA = 0.3;
function snapColor(p, div) {
    const c = SNAP_COLORS[div / gcdInt(p, div)] ?? "#C0C0C0";
    const n = parseInt(c.slice(1), 16);
    const r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const a = SNAP_ALPHA + 0.35 * (1 - lum);
    return `rgba(${r},${g},${b},${a.toFixed(2)})`;
}
const WAVE_W = 120;
const MARK_W = 82;
const WHITE = "#f4f4f4";
const BLUE = "#3fe0ee";
const YELLOW = "#ffe81a";
const mod = (a, n)=>(a % n + n) % n;
const TOP_H = 0;
const OV_W = 80;
const OV_PAD_Y = 12;
const DENSITY_FULL = 12;
const DENSITY_BIN = 3;
const mmss = (ms)=>`${Math.floor(ms / 60000)}:${String(Math.floor(ms % 60000 / 1000)).padStart(2, "0")}`;
class Timeline {
    canvas;
    editor;
    s;
    g;
    w = 0;
    h = 0;
    durationMs = 0;
    ovDur = 0;
    ovCache = null;
    denCache = null;
    referenceMap = null;
    constructor(canvas, editor, s){
        this.canvas = canvas;
        this.editor = editor;
        this.s = s;
        this.g = canvas.getContext("2d");
        this.resize();
        addEventListener("resize", ()=>this.resize());
    }
    snap(t) {
        return snapTime(this.editor.reds, t, this.s.divisor);
    }
    snapDown(t) {
        return snapDownTime(this.editor.reds, t, this.s.divisor);
    }
    step(cur, dir) {
        return stepTime(this.editor.reds, cur, dir, this.s.divisor);
    }
    tickAt(t) {
        return tickAt(this.editor.reds, t, this.s.divisor);
    }
    layout() {
        const lanesW = this.s.keyCount * LANE_W;
        return {
            lanesW,
            lx: OV_W + 30,
            judgeY: this.h - 140
        };
    }
    pick(x, y, cur) {
        const { lx, judgeY } = this.layout();
        const lane = Math.floor((x - lx) / LANE_W);
        return {
            lane,
            time: cur + (judgeY - y) / this.s.pxPerMs,
            inLanes: lane >= 0 && lane < this.s.keyCount && y >= TOP_H
        };
    }
    ovRect() {
        const { lx } = this.layout();
        const x1 = lx - 14;
        return {
            x0: x1 - OV_W,
            x1,
            y0: OV_PAD_Y,
            y1: this.h - OV_PAD_Y
        };
    }
    inOverview(x, y) {
        const r = this.ovRect();
        return x >= r.x0 - 4 && x <= r.x1 + 4 && y >= r.y0 - 4 && y <= r.y1 + 4;
    }
    overviewTime(y) {
        const r = this.ovRect();
        const f = Math.min(1, Math.max(0, (r.y1 - y) / Math.max(1, r.y1 - r.y0)));
        return f * this.ovDur;
    }
    timingAt(x, y, cur) {
        const { lx, lanesW, judgeY } = this.layout();
        const gx = lx + lanesW + 14;
        return this.editor.timing.find((tp)=>{
            if (Math.abs(judgeY - (tp.time - cur) * this.s.pxPerMs - y) > 9) return false;
            const x0 = gx;
            return x >= x0 && x < x0 + MARK_W;
        });
    }
    drawOverview(cur, peaks, peakMs, tBot, tTop) {
        const { g } = this;
        const { x0, x1, y0, y1 } = this.ovRect();
        const bw = x1 - x0, bh = y1 - y0;
        g.fillStyle = "#181824";
        g.fillRect(x0, y0, bw, bh);
        const lastNote = this.editor.notes.reduce((m, n)=>Math.max(m, n.endTime ?? n.time), 0);
        const dur = Math.max(this.durationMs, lastNote + 2000);
        this.ovDur = dur;
        if (dur <= 0 || bh < 10) return;
        const yOf = (t)=>y1 - Math.min(Math.max(t, 0), dur) / dur * bh;
        const H = Math.floor(bh);
        const key = `${peaks.length}:${H}:${Math.round(dur)}`;
        if (!this.ovCache || this.ovCache.key !== key) {
            const rows = new Float32Array(H);
            for(let r = 0; r < H; r++){
                const tHi = (1 - r / H) * dur;
                const tLo = (1 - (r + 1) / H) * dur;
                const i0 = Math.floor(tLo / peakMs);
                const i1 = Math.floor(tHi / peakMs);
                let m = 0;
                for(let i = i0; i <= i1 && i < peaks.length; i++)if (peaks[i] > m) m = peaks[i];
                rows[r] = m;
            }
            this.ovCache = {
                key,
                cols: rows
            };
        }
        const mid = x0 + bw / 2;
        g.fillStyle = "rgba(106,167,255,0.7)";
        for(let r = 0; r < H; r++){
            const hw = this.ovCache.cols[r] * (bw / 2 - 2);
            if (hw > 0) g.fillRect(mid - hw, y0 + r, hw * 2, 1);
        }
        g.fillStyle = "rgba(217,67,95,0.85)";
        for (const r of this.editor.reds)g.fillRect(x0, Math.floor(yOf(r.time)), bw, 1);
        const nb = Math.max(1, Math.floor(bh / DENSITY_BIN));
        const dkey = `${this.editor.version}:${nb}:${Math.round(dur)}`;
        if (!this.denCache || this.denCache.key !== dkey) {
            const cnt = new Float32Array(nb);
            for (const n of this.editor.notes){
                const bi = Math.min(nb - 1, Math.max(0, Math.floor(n.time / dur * nb)));
                cnt[bi]++;
            }
            const binMs = dur / nb;
            const win = Math.max(1, Math.round(1000 / binMs));
            const pre = new Float32Array(nb + 1);
            for(let i = 0; i < nb; i++)pre[i + 1] = pre[i] + cnt[i];
            const nps = new Float32Array(nb);
            for(let i = 0; i < nb; i++){
                const a = Math.max(0, i - Math.floor(win / 2));
                const b = Math.min(nb, a + win);
                nps[i] = (pre[b] - pre[a]) / (win * binMs / 1000);
            }
            this.denCache = {
                key: dkey,
                nps
            };
        }
        const binH = bh / nb;
        for(let i = 0; i < this.denCache.nps.length; i++){
            const f = this.denCache.nps[i] / DENSITY_FULL;
            if (f <= 0) continue;
            const wpx = Math.min(bw, Math.max(2, f * bw));
            g.fillStyle = f >= 1 ? "#ff3fd0" : "#ffd24a";
            g.fillRect(x1 - wpx, y1 - (i + 1) * binH, wpx, Math.max(1, binH - 1));
        }
        g.fillStyle = "#fff";
        for (const n of this.s.selected)g.fillRect(x0, Math.floor(yOf(n.time)), 8, 2);
        const vy0 = yOf(tTop), vy1 = yOf(tBot);
        g.fillStyle = "rgba(255,255,255,0.13)";
        g.fillRect(x0, vy0, bw, Math.max(2, vy1 - vy0));
        g.fillStyle = "#fff";
        g.fillRect(x0 - 3, Math.round(yOf(cur)) - 1, bw + 6, 2);
    }
    resize() {
        const dpr = devicePixelRatio || 1;
        const hostW = this.canvas.parentElement.clientWidth;
        const refW = this.referenceMap ? getKeyCount(this.referenceMap) * LANE_W + 186 : 0;
        const baseW = OV_W + 30 + this.s.keyCount * LANE_W + 220;
        this.w = Math.max(hostW, baseW + refW);
        this.h = this.canvas.parentElement.clientHeight;
        this.canvas.style.width = `${this.w}px`;
        this.canvas.width = this.w * dpr;
        this.canvas.height = this.h * dpr;
        this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    laneColor(lane) {
        const k = this.s.keyCount;
        if (k === 7) return lane === 3 ? YELLOW : lane === 1 || lane === 5 ? BLUE : WHITE;
        if (k % 2 === 1 && lane === (k - 1) / 2) return YELLOW;
        return Math.min(lane, k - 1 - lane) % 2 === 0 ? WHITE : BLUE;
    }
    draw(cur, peaks, peakMs, ghosts = [], box) {
        const { g, w, h, s } = this;
        const ppm = s.pxPerMs;
        const { lx, lanesW, judgeY } = this.layout();
        const tTop = cur + judgeY / ppm;
        const tBot = cur - (h - judgeY) / ppm;
        const yOf = (t)=>judgeY - (t - cur) * ppm;
        g.fillStyle = "#14141c";
        g.fillRect(0, 0, w, h);
        for(let i = 0; i < s.keyCount; i++){
            g.fillStyle = i % 2 ? "#1a1a26" : "#1f1f2d";
            g.fillRect(lx + i * LANE_W, 0, LANE_W, h);
        }
        const reds = this.editor.reds;
        const div = s.divisor;
        for(let i = 0; i < reds.length; i++){
            const r = reds[i];
            const next = reds[i + 1];
            const from = Math.max(tBot, i === 0 ? -Infinity : r.time);
            const to = Math.min(tTop, next ? next.time : Infinity);
            const tick = r.beatLength / div;
            if (from > to || tick * ppm < 3) continue;
            const k0 = Math.ceil((from - r.time) / tick - 1e-9);
            let k1 = Math.floor((to - r.time) / tick + 1e-9);
            if (next && to === next.time) k1 = Math.ceil((next.time - r.time) / tick - 1e-9) - 1;
            for(let k = k0; k <= k1; k++){
                const y = Math.round(yOf(r.time + k * tick)) + 0.5;
                const onBeat = mod(k, div) === 0;
                const bar = onBeat && mod(k / div, r.meter) === 0;
                g.strokeStyle = bar ? "rgba(255,255,255,0.7)" : onBeat ? "rgba(255,255,255,0.4)" : snapColor(mod(k, div), div);
                g.beginPath();
                g.moveTo(lx - 10, y);
                g.lineTo(lx + lanesW + 10, y);
                g.stroke();
            }
        }
        g.font = "11px system-ui, sans-serif";
        g.textBaseline = "middle";
        const gx = lx + lanesW + 14;
        for (const tp of this.editor.timing){
            if (tp.time < tBot - 20 || tp.time > tTop + 20) continue;
            const y = yOf(tp.time);
            const x0 = gx;
            g.fillStyle = tp.uninherited ? "#d9435f" : "#3fae5a";
            g.fillRect(x0, y - 8, MARK_W, 16);
            g.fillStyle = "#fff";
            g.fillText(tp.uninherited ? `${bpmOf(tp).toFixed(2)} BPM` : `SV ×${svOf(tp).toFixed(2)}`, x0 + 5, y);
            if (tp.uninherited) {
                g.strokeStyle = "rgba(217,67,95,0.6)";
                g.beginPath();
                g.moveTo(lx, y);
                g.lineTo(x0, y);
                g.stroke();
            }
        }
        const nh = NOTE_H;
        const drawNote = (note, alpha, selected = false)=>{
            const x = lx + note.lane * LANE_W;
            const nw = LANE_W;
            const yHead = yOf(note.time);
            const yTop = note.endTime !== undefined ? yOf(note.endTime) : yHead - nh;
            const yBot = yHead;
            if (note.endTime !== undefined) {
                g.globalAlpha = alpha;
                g.fillStyle = LN_BODY;
                g.fillRect(x, yTop, nw, yHead - yTop);
                // 꼬리 끝의 조절 영역: 몸통보다 살짝 어둡게 표시하고
                // 짧은 그립선을 넣어 드래그 가능한 부분을 구분합니다.
                const handleH = Math.min(20, Math.max(8, yHead - yTop));
                const hoveringTail = mouse && mouse.x >= x && mouse.x <= x + nw &&
                    Math.abs(mouse.y - (yTop + handleH / 2)) <= 14;
                if (selected || hoveringTail) {
                    g.fillStyle = "rgba(0,0,0,0.22)";
                    g.fillRect(x, yTop, nw, handleH);
                    g.strokeStyle = "rgba(255,255,255,0.58)";
                    g.lineWidth = 1;
                    const cx = x + nw / 2;
                    for (let k = 0; k < 2; k++) {
                        const gy = yTop + handleH / 2 - 2 + k * 4;
                        g.beginPath();
                        g.moveTo(cx - 5, gy);
                        g.lineTo(cx + 5, gy);
                        g.stroke();
                    }
                }
            }
            g.globalAlpha = alpha;
            g.fillStyle = this.laneColor(note.lane);
            g.fillRect(x, yHead - nh, nw, nh);
            g.globalAlpha = 1;
            if (selected) {
                g.strokeStyle = "#ff7ad9";
                g.lineWidth = 2;
                g.strokeRect(x - 1, yTop - 1, nw + 2, yBot - yTop + 2);
                g.lineWidth = 1;
            }
        };
        // During tail resizing, hide the original note and draw its live preview
        // instead. Otherwise a shortened preview is painted over the old, longer
        // body, making the tail appear not to shrink until mouseup.
        const replacedDuringPreview = new Set(
            ghosts.map(gh => gh && gh._replaceNote).filter(Boolean)
        );
        for (const note of this.editor.notes){
            if (replacedDuringPreview.has(note)) continue;
            if ((note.endTime ?? note.time) < tBot - 50 || note.time > tTop + 50) continue;
            drawNote(note, 1, s.selected.has(note));
        }
        for (const gh of ghosts) drawNote(gh, gh && gh._replaceNote ? 0.88 : 0.5);
        // 참조 맵은 작업 레인의 오른쪽에 표시하며 편집 입력에는 관여하지 않아요.
        if (this.referenceMap) {
            const rm = this.referenceMap;
            const rk = getKeyCount(rm);
            const refX = gx + MARK_W * 2 - 40;
            const refW = rk * LANE_W;
            g.save();
            // 작업 레인과 동일한 배경색 및 열 구분선을 사용해요.
            g.fillStyle = "#14141c";
            g.fillRect(refX - 8, 0, refW + 16, h);
            for (let i = 0; i < rk; i++) {
                g.fillStyle = i % 2 ? "#1a1a26" : "#1f1f2d";
                g.fillRect(refX + i * LANE_W, 0, LANE_W, h);
                g.strokeStyle = "rgba(255,255,255,0.10)";
                g.beginPath();
                g.moveTo(refX + i * LANE_W + 0.5, 0);
                g.lineTo(refX + i * LANE_W + 0.5, h);
                g.stroke();
            }
            // 참조 레인에도 작업 레인과 같은 스냅 구분선을 그려요.
            for (let i = 0; i < reds.length; i++) {
                const r = reds[i];
                const next = reds[i + 1];
                const from = Math.max(tBot, i === 0 ? -Infinity : r.time);
                const to = Math.min(tTop, next ? next.time : Infinity);
                const tick = r.beatLength / div;
                if (from > to || tick * ppm < 3) continue;
                const k0 = Math.ceil((from - r.time) / tick - 1e-9);
                let k1 = Math.floor((to - r.time) / tick + 1e-9);
                if (next && to === next.time) k1 = Math.ceil((next.time - r.time) / tick - 1e-9) - 1;
                for (let k = k0; k <= k1; k++) {
                    const y = Math.round(yOf(r.time + k * tick)) + 0.5;
                    const onBeat = mod(k, div) === 0;
                    const bar = onBeat && mod(k / div, r.meter) === 0;
                    g.strokeStyle = bar ? "rgba(255,255,255,0.7)" : onBeat ? "rgba(255,255,255,0.4)" : snapColor(mod(k, div), div);
                    g.beginPath();
                    g.moveTo(refX, y);
                    g.lineTo(refX + refW, y);
                    g.stroke();
                }
            }
            g.font = "12px system-ui, sans-serif";
            g.textBaseline = "top";
            g.fillStyle = "#8edbd6";
            g.fillText(`참조: ${rm.metadata?.Version || "외부 난이도"}`, refX, 8);
            // 노트 색상은 작업 레인과 같고, 불투명도만 70%로 낮춰요.
            const refNote = (n) => {
                if ((n.endTime ?? n.time) < tBot - 50 || n.time > tTop + 50) return;
                const x = refX + n.lane * LANE_W;
                const y = yOf(n.time);
                const yTop = n.endTime !== undefined ? yOf(n.endTime) : y - nh;
                g.globalAlpha = 0.7;
                if (n.endTime !== undefined) {
                    g.fillStyle = LN_BODY;
                    g.fillRect(x, yTop, LANE_W, y - yTop);
                }
                g.fillStyle = this.laneColor(n.lane);
                g.fillRect(x, y - nh, LANE_W, nh);
                g.globalAlpha = 1;
            };
            for (const n of rm.notes) refNote(n);
            g.strokeStyle = "#ff4f6d";
            g.lineWidth = 2;
            g.beginPath();
            g.moveTo(refX - 8, judgeY);
            g.lineTo(refX + refW + 8, judgeY);
            g.stroke();
            g.restore();
        }
        g.strokeStyle = "#ff4f6d";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(lx - 10, judgeY);
        g.lineTo(lx + lanesW + 10, judgeY);
        g.stroke();
        g.lineWidth = 1;
        this.drawOverview(cur, peaks, peakMs, tBot, tTop);
        if (box) {
            g.fillStyle = "rgba(255,122,217,0.15)";
            g.strokeStyle = "#ff7ad9";
            g.fillRect(Math.min(box.x0, box.x1), Math.min(box.y0, box.y1), Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0));
            g.strokeRect(Math.min(box.x0, box.x1), Math.min(box.y0, box.y1), Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0));
        }
    }
}


// ───── main ─────








const $ = (id)=>document.getElementById(id);
const cv = $("cv");
const bpmEl = $("bpm");
const offEl = $("offset");
const engine = new AudioEngine();
const editor = new Editor();
const tl = new Timeline(cv, editor, {
    divisor: 4,
    pxPerMs: 0.35,
    keyCount: 7,
    selected: new Set()
});
const hit = new HitSound(engine.ctx);
void hit.init();
const hitVolEl = $("hitVol");
try {
    const v = localStorage.getItem("osu-mania-editor-hitvol");
    if (v !== null) hitVolEl.value = v;
} catch  {}
hit.volume = Number(hitVolEl.value) / 100;
hitVolEl.oninput = ()=>{
    hit.volume = Number(hitVolEl.value) / 100;
    try {
        localStorage.setItem("osu-mania-editor-hitvol", hitVolEl.value);
    } catch  {}
};
const musVolEl = $("musVol");
try {
    const v = localStorage.getItem("osu-mania-editor-musvol");
    if (v !== null) musVolEl.value = v;
} catch  {}
engine.music.gain.value = Number(musVolEl.value) / 100;
musVolEl.oninput = ()=>{
    engine.music.gain.value = Number(musVolEl.value) / 100;
    try {
        localStorage.setItem("osu-mania-editor-musvol", musVolEl.value);
    } catch  {}
};
const sel = tl.s.selected;
const selList = ()=>[
        ...sel
    ];
const setSel = (ns)=>{
    sel.clear();
    ns.forEach((n)=>sel.add(n));
};
const pruneSel = ()=>{
    const live = new Set(editor.notes);
    for (const n of selList())if (!live.has(n)) sel.delete(n);
};
let mode = "note";
function setMode(m) {
    mode = m;
    $("modeNote").classList.toggle("on", m === "note");
    $("modeSel").classList.toggle("on", m === "select");
}
$("modeNote").onclick = ()=>setMode("note");
$("modeSel").onclick = ()=>setMode("select");
let toastTimer;
function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(()=>t.classList.remove("show"), 2600);
}
const DIVS = [
    1,
    2,
    3,
    4,
    6,
    8,
    12,
    16
];
let audioName = "";
let meta = {
    title: "",
    artist: "",
    creator: "",
    version: "",
    hp: 8,
    od: 8,
    includeHit: true
};
const normMeta = (m)=>{
    const n = (v, d)=>typeof v === "number" && Number.isFinite(v) ? Math.min(10, Math.max(0, v)) : d;
    const s = (v)=>typeof v === "string" ? v : "";
    return {
        title: s(m?.title),
        artist: s(m?.artist),
        creator: s(m?.creator),
        version: s(m?.version),
        hp: n(m?.hp, 8),
        od: n(m?.od, 8),
        includeHit: m?.includeHit !== false
    };
};
let fileVer = -1;
let session = null;
let pendingSess = null;
let bgImage = null;
let bgDirty = false;
const OSZ_TYPES = [
    {
        description: "osu! 비트맵 (.osz)",
        accept: {
            "application/zip": [
                ".osz"
            ]
        }
    }
];
const hasUnsaved = ()=>bgDirty || editor.version !== fileVer && editor.notes.length > 0;
function metaFromMap(map) {
    const num = (v, d)=>{
        const x = Number(v);
        return Number.isFinite(x) ? Math.min(10, Math.max(0, x)) : d;
    };
    return {
        title: map.metadata.Title ?? "",
        artist: map.metadata.Artist ?? "",
        creator: map.metadata.Creator ?? "",
        version: map.metadata.Version ?? "",
        hp: num(map.difficulty.HPDrainRate, 8),
        od: num(map.difficulty.OverallDifficulty, 8),
        includeHit: false
    };
}
async function readOsz(buf) {
    const z = parseZip(buf);
    const files = [];
    for (const [key, e] of z.entries){
        if (e.name.endsWith("/")) continue;
        const data = await zipRead(z, key);
        if (!data) throw new Error(`지원하지 않는 압축 방식이에요: ${e.name}`);
        files.push({
            name: e.name,
            data
        });
    }
    const dec = new TextDecoder();
    const diffs = [];
    for (const f of files){
        if (!/\.osu$/i.test(f.name)) continue;
        try {
            const map = parseOsu(dec.decode(f.data));
            if (map.general.Mode === "3") diffs.push({
                name: f.name,
                map
            });
        } catch  {}
    }
    return {
        files,
        diffs
    };
}
function pickDiff(diffs) {
    return new Promise((res)=>{
        const box = $("pickList");
        box.textContent = "";
        const close = (v)=>{
            $("pick").hidden = true;
            res(v);
        };
        for (const d of diffs){
            const b = document.createElement("button");
            b.className = "diff";
            b.textContent = `${d.map.metadata.Version || d.name}  ·  ${getKeyCount(d.map)}K  ·  노트 ${d.map.notes.length}`;
            b.onclick = ()=>close(d);
            box.appendChild(b);
        }
        $("pickCancel").onclick = ()=>close(null);
        $("pick").hidden = false;
    });
}
async function loadSessionAudio() {
    const name = session.baseMap.general.AudioFilename ?? "";
    const low = name.toLowerCase();
    const f = session.files.find((x)=>x.name.toLowerCase() === low) ?? session.files.find((x)=>x.name.split("/").pop().toLowerCase() === low);
    if (!f) {
        toast(`음원 '${name}'을(를) .osz 안에서 찾지 못했어요.`);
        return false;
    }
    try {
        await engine.loadBytes(f.data.slice().buffer, f.name);
        audioName = f.name;
        return true;
    } catch  {
        toast("음원을 읽지 못했어요.");
        return false;
    }
}
async function openOsz(file, handle) {
    toast("여는 중…");
    let buf, parsed;
    try {
        buf = await file.arrayBuffer();
        parsed = await readOsz(buf);
    } catch (err) {
        toast(`.osz를 읽지 못했어요: ${err.message}`);
        return;
    }
    if (!parsed.diffs.length) {
        toast("이 파일에는 osu!mania(.osu) 난이도가 없어요.");
        return;
    }
    let diff = parsed.diffs[0];
    if (parsed.diffs.length > 1) {
        diff = await pickDiff(parsed.diffs);
        if (!diff) return;
    }
    if (hasUnsaved() && !confirm("저장하지 않은 현재 작업이 있어요. 열면 덮어써집니다. 계속할까요?")) return;
    engine.pause();
    const map = diff.map;
    session = {
        files: parsed.files,
        osuName: diff.name,
        baseMap: map,
        handle,
        fileName: file.name
    };
    tl.s.keyCount = getKeyCount(map);
    const bd = Number(map.editor.BeatDivisor);
    tl.s.divisor = DIVS.includes(bd) ? bd : 4;
    editor.load(map.notes.map((n)=>({
            lane: n.lane,
            time: n.time,
            endTime: n.endTime,
            hitSound: n.hitSound ?? 0,
            hitSample: n.hitSample ?? "0:0:0:0:"
        })), withRed(map.timingPoints));
    meta = metaFromMap(map);
    sel.clear();
    fileVer = editor.version;
    bgImage = bgFromSession();
    bgDirty = false;
    updateBgThumb();
    const ok = await loadSessionAudio();
    try {
        await dbOp("readwrite", (os)=>{
            os.put({
                buf,
                name: file.name
            }, "osz");
            os.delete("audio");
            os.delete("bg");
        });
    } catch  {}
    if (ok) toast(`열었어요: ${meta.version || diff.name} (노트 ${editor.notes.length}개)`);
}
async function pickOszFile() {
    if (window.showOpenFilePicker) {
        try {
            const [h] = await window.showOpenFilePicker({
                types: OSZ_TYPES
            });
            return {
                file: await h.getFile(),
                handle: h
            };
        } catch (err) {
            if (err?.name === "AbortError") return null;
        }
    }
    return new Promise((res)=>{
        const inp = $("oszFile");
        inp.onchange = ()=>{
            const f = inp.files?.[0];
            inp.value = "";
            res(f ? {
                file: f,
                handle: null
            } : null);
        };
        inp.click();
    });
}
$("open").onclick = async ()=>{
    const r = await pickOszFile();
    if (r) await openOsz(r.file, r.handle);
};

// ───── 참조 레인 ─────
let referenceMap = null;
$("refOpen").onclick = ()=>$("refFile").click();
$("refVisible").onchange = ()=>{ tl.referenceMap = $("refVisible").checked ? referenceMap : null; tl.resize(); };
$("refFile").onchange = async (e)=>{
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    try {
        let map = null;
        if (/\.osu$/i.test(f.name)) {
            map = parseOsu(new TextDecoder().decode(await f.arrayBuffer()));
            if (map.general.Mode !== "3") throw new Error("osu!mania(.osu) 파일이 아니에요.");
        } else {
            const parsed = await readOsz(await f.arrayBuffer());
            if (!parsed.diffs.length) throw new Error("osu!mania 난이도를 찾지 못했어요.");
            let d = parsed.diffs[0];
            if (parsed.diffs.length > 1) d = await pickDiff(parsed.diffs);
            if (!d) return;
            map = d.map;
        }
        referenceMap = map;
        tl.referenceMap = $("refVisible").checked ? map : null;
        tl.resize();
        toast(`참조 맵을 불러왔어요: ${map.metadata.Version || f.name}`);
    } catch (err) { toast(`참조 파일 오류: ${err.message}`); }
};

// ───── 추가 난이도 ─────
$("addDiff").onclick = ()=>{
    if (!session && !engine.fileBytes) { toast("먼저 .osz를 열거나 새 음원을 선택해주세요."); return; }
    $("diffKeyCount").value = String(tl.s.keyCount);
    $("diffVersion").value = `${tl.s.keyCount}K New`;
    $("diffDlg").hidden = false;
    $("diffVersion").focus();
};
$("diffKeyCount").onchange = ()=>{
    const k = Number($("diffKeyCount").value);
    if (/^\\dK New$/.test($("diffVersion").value.trim()) || !$("diffVersion").value.trim()) {
        $("diffVersion").value = `${k}K New`;
    }
};
$("diffCancel").onclick = ()=>$("diffDlg").hidden = true;
$("diffCreate").onclick = ()=>{
    const version = oneLine($("diffVersion").value);
    if (!version) { toast("새 난이도 이름을 입력해주세요."); return; }
    if (!metaReady()) { toast("먼저 맵 정보를 입력해주세요."); $("diffDlg").hidden = true; openMeta(()=>{ $("diffVersion").value = version; $("diffDlg").hidden = false; }); return; }
    try {
        // 현재 편집 내용을 먼저 세션 파일에 반영해 원본 난이도가 보존되도록 해요.
        const built = buildOsz();
        const base = structuredClone(built.map);
        const mode = $("diffMode").value;
        const oldKeyCount = getKeyCount(base);
        const newKeyCount = Math.max(4, Math.min(9, Number($("diffKeyCount").value) || oldKeyCount));
        base.metadata.Version = version;
        // 키 수가 달라지면 기존 노트의 레인 중심을 기준으로 새 레인에 비례 매핑해요.
        if (mode === "empty") {
            base.notes = [];
        } else if (oldKeyCount !== newKeyCount) {
            base.notes = base.notes.map(note => ({
                ...note,
                lane: Math.max(0, Math.min(newKeyCount - 1,
                    Math.round(((Number(note.lane) + 0.5) * newKeyCount / oldKeyCount) - 0.5)
                ))
            }));
        }
        base.difficulty.CircleSize = String(newKeyCount);
        const stem = `${safeName(meta.artist)} - ${safeName(meta.title)} (${safeName(meta.creator)}) [${safeName(version)}].osu`;
        let osuName = stem, n = 2;
        const names = new Set(built.files.map(x=>x.name.toLowerCase()));
        while (names.has(osuName.toLowerCase())) osuName = stem.replace(/\.osu$/i, ` (${n++}).osu`);
        session = {
            files: built.files,
            osuName,
            baseMap: base,
            handle: session?.handle ?? null,
            fileName: session?.fileName ?? `${safeName(meta.artist)} - ${safeName(meta.title)}.osz`
        };
        meta = { ...meta, version };
        tl.s.keyCount = newKeyCount;
        const bd = Number(base.editor.BeatDivisor);
        tl.s.divisor = DIVS.includes(bd) ? bd : 4;
        editor.load(base.notes.map(n=>({ lane:n.lane, time:n.time, endTime:n.endTime, hitSound:n.hitSound ?? 0, hitSample:n.hitSample ?? "0:0:0:0:" })), withRed(base.timingPoints));
        sel.clear(); fileVer = editor.version; bgImage = bgFromSession(); bgDirty = false; updateBgThumb();
        $("diffDlg").hidden = true;
        toast(`새 난이도 '${version}' 생성 완료 (${mode === "copy" ? "복사" : "빈 난이도"}) · 저장하면 .osz에 추가돼요.`);
    } catch (err) { toast(`난이도 생성 실패: ${err.message}`); }
};
addEventListener("beforeunload", (e)=>{
    if (hasUnsaved()) {
        e.preventDefault();
        e.returnValue = "";
    }
});
let hitCursor = 0;
let hitEpoch = -1;
function scheduleHits() {
    if (!engine.playing) {
        if (hitEpoch !== -1) {
            hit.stopAll();
            hitEpoch = -1;
        }
        return;
    }
    const pos = engine.posMs;
    if (hitEpoch !== engine.epoch) {
        hit.stopAll();
        hitEpoch = engine.epoch;
        hitCursor = pos;
    }
    const until = pos + 120 * engine.rate;
    const notes = editor.notes;
    let lo = 0, hi = notes.length;
    while(lo < hi){
        const mid = lo + hi >> 1;
        if (notes[mid].time < hitCursor) lo = mid + 1;
        else hi = mid;
    }
    for(let i = lo; i < notes.length && notes[i].time < until;){
        const t = notes[i].time;
        let c = 1;
        while(i + c < notes.length && notes[i + c].time === t) c++;
        hit.playAt(engine.ctxTimeFor(t), c);
        i += c;
    }
    hitCursor = until;
}
const dlg = $("dlg");
const fld = (id)=>$(id);
const safeName = (s)=>s.replace(/[\\/:*?"<>|]/g, "").replace(/[\r\n]+/g, " ").trim();
const oneLine = (s)=>s.replace(/[\r\n]+/g, " ").trim();
let metaThen = null;
const metaReady = ()=>!!session || !!(meta.title && meta.artist && meta.creator && meta.version);
function openMeta(then) {
    engine.pause();
    metaThen = then ?? null;
    fld("mTitle").value = meta.title;
    fld("mArtist").value = meta.artist;
    fld("mCreator").value = meta.creator;
    fld("mVersion").value = meta.version || `${tl.s.keyCount}K`;
    fld("mKeyCount").value = String(tl.s.keyCount);
    fld("mKeyCountRow").style.display = then ? "flex" : "none";
    fld("metaDialogTitle").textContent = then ? "새 맵 정보 입력" : "맵 정보";
    fld("mHp").value = String(meta.hp);
    fld("mOd").value = String(meta.od);
    fld("mHit").checked = meta.includeHit;
    dlg.hidden = false;
    fld("mTitle").focus();
}
$("meta").onclick = ()=>openMeta(null);
$("mCancel").onclick = ()=>{
    dlg.hidden = true;
    metaThen = null;
};
dlg.addEventListener("keydown", (e)=>{
    if (e.key === "Escape") {
        dlg.hidden = true;
        metaThen = null;
    }
});
$("mOk").onclick = ()=>{
    const num = (id, d)=>{
        const v = Number(fld(id).value);
        return Number.isFinite(v) ? Math.min(10, Math.max(0, v)) : d;
    };
    const m = {
        title: oneLine(fld("mTitle").value),
        artist: oneLine(fld("mArtist").value),
        creator: oneLine(fld("mCreator").value),
        version: oneLine(fld("mVersion").value),
        hp: num("mHp", 8),
        od: num("mOd", 8),
        includeHit: fld("mHit").checked
    };
    if (!m.title || !m.artist || !m.creator || !m.version) {
        toast("제목, 아티스트, 맵퍼, 난이도 이름을 모두 입력해주세요.");
        return;
    }
    meta = m;
    if (metaThen) {
        tl.s.keyCount = Math.max(4, Math.min(9, Number(fld("mKeyCount").value) || 7));
        if (meta.version === "") meta.version = `${tl.s.keyCount}K`;
    }
    dlg.hidden = true;
    const t = metaThen;
    metaThen = null;
    if (t) t();
    else toast("맵 정보를 적용했어요. 저장하면 파일에 반영돼요.");
};
function buildOsz() {
    const enc = new TextEncoder();
    let map, files, osuName;
    if (session) {
        map = structuredClone(session.baseMap);
        files = session.files.slice();
        osuName = session.osuName;
    } else {
        map = createEmptyMap({
            title: meta.title,
            artist: meta.artist,
            creator: meta.creator,
            version: meta.version,
            audioFilename: engine.fileName,
            bpm: 120,
            offset: 0,
            keyCount: tl.s.keyCount
        });
        files = [
            {
                name: engine.fileName,
                data: engine.fileBytes
            }
        ];
        osuName = `${safeName(meta.artist)} - ${safeName(meta.title)} (${safeName(meta.creator)}) [${safeName(meta.version)}].osu`;
    }
    const md = map.metadata;
    if (!md.TitleUnicode || md.TitleUnicode === md.Title) md.TitleUnicode = meta.title;
    if (!md.ArtistUnicode || md.ArtistUnicode === md.Artist) md.ArtistUnicode = meta.artist;
    md.Title = meta.title;
    md.Artist = meta.artist;
    md.Creator = meta.creator;
    md.Version = meta.version;
    map.difficulty.HPDrainRate = String(meta.hp);
    map.difficulty.OverallDifficulty = String(meta.od);
    map.difficulty.CircleSize = String(tl.s.keyCount);
    map.editor.BeatDivisor = String(tl.s.divisor);
    map.timingPoints = editor.timing.map((t)=>({
            ...t,
            sampleSet: meta.includeHit ? 1 : t.sampleSet
        }));
    if (meta.includeHit) map.general.SampleSet = "Normal";
    map.notes = editor.notes.map((n)=>({
            ...n
        }));
    const put = (name, data)=>{
        const i = files.findIndex((f)=>f.name === name);
        if (i >= 0) files[i] = {
            name,
            data
        };
        else files.push({
            name,
            data
        });
    };
    map.events = map.events.filter((l)=>!/^\s*0\s*,\s*0\s*,\s*"/.test(l));
    if (bgImage) {
        const at = map.events.findIndex((l)=>l.startsWith("//Background"));
        map.events.splice(at + 1, 0, `0,0,"${bgImage.name}",0,0`);
        put(bgImage.name, bgImage.data);
    }
    put(osuName, enc.encode(serializeOsu(map)));
    if (meta.includeHit) put(HITSOUND_FILENAME, hitSoundBytes());
    return {
        files,
        osuName,
        map
    };
}
async function writeToHandle(h, blob) {
    if (h.queryPermission && await h.queryPermission({
        mode: "readwrite"
    }) !== "granted") {
        if (await h.requestPermission({
            mode: "readwrite"
        }) !== "granted") throw new Error("쓰기 권한이 없어요");
    }
    const w = await h.createWritable();
    await w.write(blob);
    await w.close();
}
function downloadBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
}
async function saveOsz(asNew = false) {
    if (!session && !engine.fileBytes) {
        toast("먼저 .osz를 열거나 '새로 만들기'로 음원을 선택해주세요.");
        return;
    }
    if (!metaReady()) {
        openMeta(()=>saveOsz(asNew));
        return;
    }
    engine.pause();
    let built;
    try {
        built = buildOsz();
    } catch (err) {
        toast(`저장 준비 중 오류: ${err.message}`);
        return;
    }
    const blob = makeZip(built.files);
    const base = !asNew && session?.fileName ? session.fileName : `${safeName(meta.artist)} - ${safeName(meta.title)}.osz`;
    let handle = asNew ? null : session?.handle ?? null;
    let name = base;
    try {
        if (handle) {
            await writeToHandle(handle, blob);
            name = handle.name;
        } else if (window.showSaveFilePicker) {
            handle = await window.showSaveFilePicker({
                suggestedName: base,
                types: OSZ_TYPES
            });
            await writeToHandle(handle, blob);
            name = handle.name;
        } else {
            downloadBlob(blob, base);
        }
    } catch (err) {
        if (err?.name === "AbortError") return;
        downloadBlob(blob, base);
        handle = null;
        name = base;
    }
    session = {
        files: built.files,
        osuName: built.osuName,
        baseMap: built.map,
        handle,
        fileName: name
    };
    fileVer = editor.version;
    bgDirty = false;
    toast(`저장했어요: ${name} (노트 ${editor.notes.length}개)`);
}
$("save").onclick = ()=>saveOsz();
const KEY = "osu-mania-editor-v1";
function withRed(t) {
    return t.some((x)=>x.uninherited) ? t : [
        makeRed(0, 120),
        ...t
    ];
}
try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (d) {
        tl.s.keyCount = d.keyCount ?? 7;
        tl.s.divisor = d.divisor ?? 4;
        if (d.meta) meta = normMeta(d.meta);
        pendingSess = d.sess ?? null;
        editor.load(d.notes ?? [], withRed(d.timing ?? []));
    } else editor.load([], [
        makeRed(0, 120)
    ]);
} catch  {
    editor.load([], [
        makeRed(0, 120)
    ]);
}
let savedVer = editor.version;
let lastSave = 0;
$("audio").onchange = async (e)=>{
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (hasUnsaved() && !confirm("저장하지 않은 현재 작업이 있어요. 새로 만들면 사라집니다. 계속할까요?")) return;
    try {
        await engine.loadBytes(await f.arrayBuffer(), f.name);
    } catch  {
        toast("음원을 읽지 못했어요.");
        return;
    }
    audioName = f.name;
    session = null;
    // 키 수 선택은 새 맵을 만들 때만 적용하며, 기존 맵 편집 중에는 변경하지 않아요.
    tl.s.keyCount = 7;
    editor.load([], [
        makeRed(0, 120)
    ]);
    meta = {
        title: f.name.replace(/\.[^.]+$/, ""),
        artist: "",
        creator: "",
        version: "",
        hp: 8,
        od: 8,
        includeHit: true
    };
    sel.clear();
    fileVer = editor.version;
    bgImage = null;
    bgDirty = false;
    updateBgThumb();
    try {
        await dbOp("readwrite", (os)=>{
            os.put({
                bytes: engine.fileBytes,
                name: f.name
            }, "audio");
            os.delete("osz");
            os.delete("bg");
        });
    } catch  {}
    openMeta(()=>toast(`새 ${tl.s.keyCount}K 맵을 시작했어요. 저장하면 .osz 파일이 만들어져요.`));
};
const bpmAt = (t)=>{
    let r = editor.reds[0];
    for (const x of editor.reds)if (x.time <= t) r = x;
    return r;
};
const svAt = (t)=>{
    let v = 1;
    for (const x of editor.timing)if (!x.uninherited && x.time <= t) v = svOf(x);
    return v;
};
const clampSv = (v)=>Math.min(10, Math.max(0.1, v));
const ask = (msg, def)=>{
    engine.pause();
    return prompt(msg, def);
};
bpmEl.onchange = ()=>{
    const v = Number(bpmEl.value), r0 = editor.reds[0];
    if (v > 0) editor.replaceTiming(r0, {
        ...r0,
        beatLength: 60000 / v
    });
};
offEl.onchange = ()=>{
    const r0 = editor.reds[0];
    editor.replaceTiming(r0, {
        ...r0,
        time: Number(offEl.value) || 0
    });
};
$("setOffset").onclick = ()=>{
    const r0 = editor.reds[0];
    editor.replaceTiming(r0, {
        ...r0,
        time: Math.round(engine.timeMs)
    });
};
$("addRed").onclick = ()=>{
    const t = tl.snap(engine.timeMs), cur = bpmAt(t);
    const s = ask("새 BPM", bpmOf(cur).toFixed(2));
    const v = Number(s);
    if (s !== null && v > 0) editor.setTimingPoint(makeRed(t, v, cur.meter));
};
function editTiming(tp) {
    const red = tp.uninherited;
    const s = ask(`${red ? "BPM" : "SV 배율"} (삭제하려면 d 입력)`, (red ? bpmOf(tp) : svOf(tp)).toFixed(2));
    if (s === null) return;
    if (s.trim().toLowerCase() === "d") {
        if (!editor.removeTiming(tp)) alert("마지막 BPM 선은 삭제할 수 없어요.");
        return;
    }
    const v = Number(s);
    if (v > 0) editor.replaceTiming(tp, {
        ...tp,
        beatLength: red ? 60000 / v : -100 / clampSv(v)
    });
}
document.querySelectorAll(".toolgroup").forEach(group => {
    group.addEventListener("toggle", () => {
        if (group.open) document.querySelectorAll(".toolgroup").forEach(other => { if (other !== group) other.open = false; });
    });
    // 메뉴 영역(상위 버튼 + 펼쳐진 세부 메뉴) 밖으로 포인터가 나가면 자동으로 닫아요.
    group.addEventListener("pointerleave", () => {
        if (group.open) group.open = false;
    });
});
const rateBtns = [...document.querySelectorAll("#rates button")];
for (const b of rateBtns)b.onclick = ()=>{
    engine.setRate(Number(b.dataset.rate));
    rateBtns.forEach((x)=>x.classList.toggle("on", x === b));
    b.blur();
};
$("play").onclick = ()=>engine.toggle();
let mouse = null;
let drag = null;
let box = null;
let moving = null;
let scrub = null;
let stretch = null;
const pos = (e)=>{
    const r = cv.getBoundingClientRect();
    return {
        x: e.clientX - r.left,
        y: e.clientY - r.top
    };
};
const newNote = (lane, time, endTime)=>({
        lane,
        time,
        endTime,
        hitSound: 0,
        hitSample: "0:0:0:0:"
    });
const isLN = (s, e)=>e - s >= tl.tickAt(s) / 2;
const dragRange = (a, b)=>{
    // Both endpoints are already snapped by the caller. Do not advance the
    // end by another grid step: that made a one-cell drag occupy two cells.
    return [
        Math.min(a, b),
        Math.max(a, b)
    ];
};
const ctrl = (e)=>e.ctrlKey || e.metaKey;
const shifted = (n, dl, dt)=>({
        ...n,
        lane: n.lane + dl,
        time: n.time + dt,
        endTime: n.endTime === undefined ? undefined : n.endTime + dt
    });
function moveDelta(cur) {
    if (!moving || !mouse || !moving.active) return {
        dl: 0,
        dt: 0
    };
    const p = tl.pick(mouse.x, mouse.y, cur);
    const base = moving.base;
    const minL = Math.min(...base.map((n)=>n.lane)), maxL = Math.max(...base.map((n)=>n.lane));
    const minT = Math.min(...base.map((n)=>n.time));
    return {
        dl: Math.min(tl.s.keyCount - 1 - maxL, Math.max(-minL, p.lane - moving.lane)),
        dt: Math.max(-minT, tl.snap(p.time - moving.grab) - moving.anchor.time)
    };
}
cv.addEventListener("mousedown", (e)=>{
    const m = pos(e);
    mouse = m;
    const cur = engine.timeMs;
    if (e.button === 0 && tl.inOverview(m.x, m.y)) {
        scrub = {
            was: engine.playing
        };
        engine.pause();
        engine.seek(tl.overviewTime(m.y));
        return;
    }
    const tp = tl.timingAt(m.x, m.y, cur);
    if (e.button === 0 && tp) {
        editTiming(tp);
        return;
    }
    const p = tl.pick(m.x, m.y, cur);
    const hit = p.inLanes ? editor.noteAt(p.lane, p.time, 4 / tl.s.pxPerMs, NOTE_H / tl.s.pxPerMs) : undefined;
    if (e.button === 2) {
        if (hit) {
            if (sel.has(hit)) removeSel();
            else {
                editor.remove(hit);
                pruneSel();
            }
        }
        return;
    }
    if (e.button !== 0) return;

    // Shift-drag a selected tap to turn it into a long note.
    // Dragging an existing LN tail resizes it (or turns it back into a tap).
    if (hit && e.shiftKey && hit.endTime === undefined) {
        if (!sel.has(hit)) setSel([hit]);
        stretch = {
            kind: "convert",
            note: hit,
            start: hit.time,
            end: hit.time,
            x0: m.x,
            y0: m.y
        };
        return;
    }
    if (hit && hit.endTime !== undefined) {
        const { judgeY } = tl.layout();
        const tailY = judgeY - (hit.endTime - cur) * tl.s.pxPerMs;
        if (Math.abs(m.y - tailY) <= 14 && Math.abs(p.lane - hit.lane) === 0) {
            if (!sel.has(hit)) setSel([hit]);
            stretch = {
                kind: "resize",
                note: hit,
                start: hit.time,
                end: hit.endTime,
                x0: m.x,
                y0: m.y
            };
            return;
        }
    }
    if (mode === "select" || e.shiftKey) {
        if (hit) {
            if (ctrl(e)) {
                sel.has(hit) ? sel.delete(hit) : sel.add(hit);
                return;
            }
            if (!sel.has(hit)) setSel([
                hit
            ]);
            moving = {
                lane: p.lane,
                anchor: hit,
                grab: p.time - hit.time,
                x0: m.x,
                y0: m.y,
                active: false,
                base: selList()
            };
        } else {
            box = {
                x0: m.x,
                t0: tl.pick(m.x, m.y, cur).time,
                x1: m.x,
                y1: m.y
            };
        }
        return;
    }
    if (!p.inLanes) return;
    if (hit) {
        if (ctrl(e)) sel.has(hit) ? sel.delete(hit) : sel.add(hit);
        else setSel([
            hit
        ]);
        return;
    }
    sel.clear();
    const t = tl.snapDown(p.time);
    drag = {
        lane: p.lane,
        start: t,
        end: t
    };
});
cv.addEventListener("contextmenu", (e)=>e.preventDefault());
addEventListener("mousemove", (e)=>{
    mouse = pos(e);
    if (moving && !moving.active && Math.hypot(mouse.x - moving.x0, mouse.y - moving.y0) > 3) moving.active = true;
    if (stretch) {
        // 단순 클릭은 길이를 바꾸지 않습니다. 실제 드래그가 시작된 뒤에만
        // 스냅 위치를 갱신해 기존 꼬리가 한 칸 움직이는 문제를 막습니다.
        if (Math.hypot(mouse.x - stretch.x0, mouse.y - stretch.y0) > 3) {
            stretch.moved = true;
            const p = tl.pick(mouse.x, mouse.y, engine.timeMs);
            stretch.end = tl.snap(p.time);
        }
    }
    if (scrub) engine.seek(tl.overviewTime(mouse.y));
    if (box) {
        box.x1 = mouse.x;
        box.y1 = mouse.y;
    }
});
cv.addEventListener("mouseleave", ()=>{
    if (!drag && !box && !moving && !scrub) mouse = null;
});
addEventListener("mouseup", (e)=>{
    if (e.button !== 0) return;
    const m = pos(e);
    mouse = m;
    const cur = engine.timeMs;
    if (scrub) {
        engine.seek(tl.overviewTime(m.y));
        if (scrub.was) engine.play();
        scrub = null;
        return;
    }
    if (stretch) {
        const action = stretch;
        stretch = null;
        // 누르기만 한 경우에는 원본 노트를 그대로 둡니다.
        if (!action.moved) return;
        const end = tl.snap(tl.pick(m.x, m.y, cur).time);
        const minEnd = action.start + tl.tickAt(action.start) / 2;
        const neu = {
            ...action.note,
            endTime: end >= minEnd ? end : undefined
        };
        if (neu.endTime === action.note.endTime) return;
        if (editor.replace([action.note], [neu])) setSel([neu]);
        return;
    }
    if (moving) {
        const { dl, dt } = moveDelta(cur);
        const base = moving.base;
        moving = null;
        if (dl || dt) {
            const neu = base.map((n)=>shifted(n, dl, dt));
            if (editor.replace(base, neu)) setSel(neu);
        }
        return;
    }
    if (box) {
        const xa = Math.min(box.x0, m.x), xb = Math.max(box.x0, m.x);
        const l0 = tl.pick(xa, 0, cur).lane, l1 = tl.pick(xb, 0, cur).lane;
        const tc = tl.pick(m.x, m.y, cur).time;
        const tMin = Math.min(box.t0, tc), tMax = Math.max(box.t0, tc);
        if (!ctrl(e)) sel.clear();
        for (const n of editor.notes){
            if (n.lane >= l0 && n.lane <= l1 && (n.endTime ?? n.time) >= tMin && n.time <= tMax) sel.add(n);
        }
        box = null;
        return;
    }
    if (drag) {
        drag.end = tl.snapDown(tl.pick(m.x, m.y, cur).time);
        const [s, en] = dragRange(drag.start, drag.end);
        if (s >= 0 && editor.add(newNote(drag.lane, s, isLN(s, en) ? en : undefined))) {}
        drag = null;
    }
});
function transformSel(f) {
    const old = selList();
    const neu = old.map(f);
    if (!old.length || neu.some((n)=>n === null)) return;
    if (editor.replace(old, neu)) setSel(neu);
}
const moveLane = (d)=>transformSel((n)=>{
        const lane = n.lane + d;
        return lane < 0 || lane >= tl.s.keyCount ? null : {
            ...n,
            lane
        };
    });
const moveTime = (dir)=>{
    const old = selList();
    if (!old.length) return;
    const dt = Math.round(tl.tickAt(Math.min(...old.map((n)=>n.time)))) * dir;
    transformSel((n)=>n.time + dt < 0 ? null : shifted(n, 0, dt));
};
const mirror = ()=>transformSel((n)=>({
            ...n,
            lane: tl.s.keyCount - 1 - n.lane
        }));
const removeSel = ()=>{
    if (editor.replace(selList(), [])) sel.clear();
};
let clip = [];
function paste() {
    if (!clip.length) return;
    const d = tl.snap(engine.timeMs) - Math.min(...clip.map((n)=>n.time));
    const neu = clip.map((n)=>shifted(n, 0, d));
    if (neu.some((n)=>n.time < 0)) return;
    if (editor.replace([], neu)) setSel(neu);
}
function makeStepper(th = 40) {
    let acc = 0;
    return (d)=>{
        if (Math.abs(d) >= th) {
            acc = 0;
            return Math.sign(d);
        }
        acc += d;
        if (Math.abs(acc) >= th) {
            const r = Math.sign(acc);
            acc = 0;
            return r;
        }
        return 0;
    };
}
const seekStep = makeStepper();
const divStep = makeStepper();
function changeDivisor(dir) {
    const i = Math.min(DIVS.length - 1, Math.max(0, DIVS.indexOf(tl.s.divisor) + dir));
    tl.s.divisor = DIVS[i];
    toast(`분할 1/${DIVS[i]}`);
}
cv.addEventListener("wheel", (e)=>{
    e.preventDefault();
    const d = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1);
    if (e.ctrlKey) {
        tl.s.pxPerMs = Math.min(2, Math.max(0.05, tl.s.pxPerMs * Math.exp(-d * 0.002)));
    } else if (e.altKey) {
        const dir = divStep(d);
        if (dir) changeDivisor(-dir);
    } else {
        const dir = seekStep(d);
        if (dir) engine.seek(tl.step(engine.timeMs, dir > 0 ? 1 : -1));
    }
}, {
    passive: false
});
addEventListener("keydown", (e)=>{
    const tag = e.target.tagName;
    if (tag === "INPUT" || tag === "SELECT") return;
    if (!dlg.hidden || !$("pat").hidden) return;
    const c = ctrl(e);
    if (c) {
        const k = e.code;
        if (k === "KeyZ") {
            e.preventDefault();
            e.shiftKey ? editor.redo() : editor.undo();
            pruneSel();
        } else if (k === "KeyY") {
            e.preventDefault();
            editor.redo();
            pruneSel();
        } else if (k === "KeyA") {
            e.preventDefault();
            setSel([
                ...editor.notes
            ]);
        } else if (k === "KeyC") {
            clip = selList().map((n)=>({
                    ...n
                }));
        } else if (k === "KeyX") {
            clip = selList().map((n)=>({
                    ...n
                }));
            removeSel();
        } else if (k === "KeyV") {
            e.preventDefault();
            paste();
        } else if (k === "KeyS") {
            e.preventDefault();
            saveOsz(e.shiftKey);
        }
        return;
    }
    switch(e.code){
        case "Space":
            e.preventDefault();
            engine.toggle();
            return;
        case "ArrowUp":
        case "ArrowDown":
            {
                e.preventDefault();
                const dir = e.code === "ArrowUp" ? 1 : -1;
                if (e.altKey) moveTime(dir);
                else engine.seek(tl.step(engine.timeMs, dir));
                return;
            }
        case "ArrowLeft":
            if (sel.size) {
                e.preventDefault();
                moveLane(-1);
            }
            return;
        case "ArrowRight":
            if (sel.size) {
                e.preventDefault();
                moveLane(1);
            }
            return;
        case "Delete":
        case "Backspace":
            removeSel();
            return;
        case "Escape":
            sel.clear();
            return;
        case "KeyH":
            mirror();
            return;
        case "KeyQ":
            setMode("note");
            return;
        case "KeyW":
            setMode("select");
            return;
    }
    const m = e.code.match(/^Digit([1-9])$/);
    if (m && !e.repeat) {
        const lane = Number(m[1]) - 1;
        const t = tl.snap(engine.timeMs);
        if (lane < tl.s.keyCount && t >= 0 && editor.add(newNote(lane, t))) {}
    }
});
// ===== 연타 패턴 생성기 =====
function makeRows(o) {
    const K = o.keys, all = [...Array(K).keys()], use = Array(K).fill(0);
    let a = o.seed;
    const rnd = ()=>{
        a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    const sets = [...Array((1 << K) - 1)].map((_, m)=>all.filter((c)=>(m + 1) >> c & 1));
    let run = Array(K).fill(0), prev = [];
    const hist = [], rows = [];
    for(let i = 0; i < o.count; i++){
        const N = o.seq[i % o.seq.length], low = Math.min(...use);
        const overlap = (s)=>s.filter((c)=>prev.includes(c)).length;
        let row = [], best = Infinity;
        for(let n = N; n > 0 && !row.length; n--)for (const s of sets){
            if (s.length !== n || s.some((c)=>run[c] >= o.len)) continue;
            const key = s.join(""), flip = s.map((c)=>K - 1 - c).reverse().join("");
            const repeat = hist.reduce((v, x, k)=>v + (x === key ? 20 + k : x === flip ? 5 : 0), 0);
            const score = Math.abs(overlap(s) - Math.min(o.jack, n)) * 100 + repeat + s.reduce((v, c)=>v + use[c] - low, 0) * 0.7 + rnd() * 14;
            if (score < best) {
                best = score;
                row = s;
            }
        }
        row.forEach((c)=>use[c]++);
        run = run.map((v, c)=>row.includes(c) ? v + 1 : 0);
        prev = row;
        hist.push(row.join(""));
        if (hist.length > 24) hist.shift();
        rows.push(row);
    }
    return rows;
}
$("patOpen").onclick = ()=>{
    engine.pause();
    $("patOpen").blur();
    $("pat").hidden = false;
};
$("pCancel").onclick = ()=>{
    $("pat").hidden = true;
};
$("pat").addEventListener("keydown", (e)=>{
    if (e.key === "Escape") $("pat").hidden = true;
});
$("pOk").onclick = ()=>{
    const K = tl.s.keyCount;
    const seq = $("pSeq").value.split(/[^0-9]+/).filter(Boolean).map(Number);
    const bars = Number($("pBars").value), len = Math.floor(Number($("pLen").value));
    if (!seq.length || seq.some((v)=>v < 1 || v > K)) return alert(`동시 노트 수는 1~${K} 숫자를 띄어쓰기로 입력해 주세요.`);
    if (!(bars > 0 && bars <= 200 && len >= 1)) return alert("길이(200마디 이하)와 연속 타수를 확인해 주세요.");
    const rows = makeRows({
        keys: K,
        seq,
        len,
        count: Math.round(bars * 4 * tl.s.divisor),
        jack: Math.max(0, Math.floor(Number($("pJack").value) || 0)),
        seed: Number($("pSeed").value) || 0
    });
    let t = tl.snap(Math.max(0, engine.timeMs));
    const neu = [];
    for (const row of rows){
        const time = Math.round(t);
        for (const lane of row)neu.push(newNote(lane, time));
        t = tl.step(t, 1);
    }
    if (!neu.length) return;
    const start = neu[0].time, end = neu[neu.length - 1].time;
    const old = editor.notes.filter((n)=>n.time <= end && (n.endTime ?? n.time) >= start);
    if (old.length && !confirm(`이 구간의 기존 노트 ${old.length}개를 지우고 새 패턴을 넣을까요?`)) return;
    if (!editor.replace(old, neu)) return toast("노트를 넣지 못했어요.");
    setSel(neu);
    $("pat").hidden = true;
    $("pSeed").value = Number($("pSeed").value) + 1;
    const short = rows.filter((r, i)=>r.length < seq[i % seq.length]).length;
    toast(`노트 ${neu.length}개 생성` + (short ? ` · ${short}줄은 연속 타수 제한으로 적게 배치` : ""));
};
const fmt = (ms)=>{
    const s = Math.max(0, ms) / 1000;
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(3).padStart(6, "0")}`;
};
// ===== 스킨(.osk) 미리보기 =====
let skin = null;
let skinVisible = true;
const skinImgCache = new Map();
async function inflateRaw(bytes) {
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([
        bytes
    ]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
}
function parseZip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1;
    for(let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--){
        if (dv.getUint32(i, true) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) throw new Error("zip(.osk) 형식이 아니에요");
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const entries = new Map();
    const dec = new TextDecoder();
    for(let i = 0; i < n; i++){
        if (dv.getUint32(p, true) !== 0x02014b50) break;
        const method = dv.getUint16(p + 10, true);
        const csize = dv.getUint32(p + 20, true);
        const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
        const off = dv.getUint32(p + 42, true);
        const rawName = dec.decode(u8.subarray(p + 46, p + 46 + nlen)).replace(/\\/g, "/");
        const name = rawName.toLowerCase();
        entries.set(name, {
            name: rawName,
            method,
            csize,
            off
        });
        p += 46 + nlen + elen + clen;
    }
    return {
        u8,
        dv,
        entries
    };
}
async function zipRead(z, key) {
    const e = z.entries.get(key);
    if (!e) return null;
    const nlen = z.dv.getUint16(e.off + 26, true), elen = z.dv.getUint16(e.off + 28, true);
    const start = e.off + 30 + nlen + elen;
    const data = z.u8.subarray(start, start + e.csize);
    if (e.method === 0) return data;
    if (e.method === 8) return await inflateRaw(data);
    return null;
}
function parseSkinIni(text) {
    const sections = [];
    let curSec = null;
    for (let line of text.replace(/^\uFEFF/, "").split(/\r?\n/)){
        line = line.trim();
        if (!line || line.startsWith("//")) continue;
        const m = line.match(/^\[(.+)\]$/);
        if (m) {
            curSec = {
                name: m[1].toLowerCase(),
                map: new Map()
            };
            sections.push(curSec);
            continue;
        }
        if (!curSec) continue;
        const i = line.indexOf(":");
        if (i < 0) continue;
        let v = line.slice(i + 1).trim();
        const c = v.indexOf("//");
        if (c >= 0) v = v.slice(0, c).trim();
        curSec.map.set(line.slice(0, i).trim().toLowerCase(), v);
    }
    return sections;
}
function skinImg(name) {
    if (!skin || !name) return null;
    const k = name.replace(/\\/g, "/").toLowerCase();
    let e = skinImgCache.get(k);
    if (e) return e.img;
    e = {
        img: null
    };
    skinImgCache.set(k, e);
    const z = skin.z;
    (async ()=>{
        for (const f of [
            `${k}@2x.png`,
            `${k}.png`,
            `${k}@2x.jpg`,
            `${k}.jpg`,
            k
        ]){
            const bytes = await zipRead(z, f);
            if (!bytes) continue;
            try {
                const bmp = await createImageBitmap(new Blob([
                    bytes
                ]));
                if (skin && skin.z === z) e.img = bmp;
            } catch  {}
            return;
        }
    })();
    return e.img;
}
function skinLaneType(i, k) {
    if (k % 2 === 1 && i === (k - 1) / 2) return "S";
    return Math.min(i, k - 1 - i) % 2 === 0 ? "1" : "2";
}
function skinStage(kc) {
    if (skin.stages.has(kc)) return skin.stages.get(kc);
    const sec = skin.sections.find((s)=>s.name === "mania" && parseInt(s.map.get("keys")) === kc);
    const get = (k)=>sec?.map.get(k.toLowerCase());
    const ws = (get("columnwidth") || "").split(",").map(Number).filter((x)=>x > 0);
    const cw = [];
    for(let i = 0; i < kc; i++)cw.push(ws[i] ?? ws[ws.length - 1] ?? 30);
    const cols = [];
    for(let i = 0; i < kc; i++){
        const c = (get(`colour${i + 1}`) || "0,0,0,200").split(",").map(Number);
        cols.push(`rgba(${c[0] || 0},${c[1] || 0},${c[2] || 0},${(c[3] ?? 255) / 255})`);
    }
    const st = {
        get,
        cw,
        cols,
        hit: (get("hitposition") !== undefined && get("hitposition").trim() !== "" && Number.isFinite(Number(get("hitposition")))) ? Number(get("hitposition")) : 0,
        wfnhs: Number(get("widthfornoteheightscale")) || cw[0],
        line: true
    };
    skin.stages.set(kc, st);
    return st;
}
async function loadSkinBuffer(buf, fileName) {
    const z = parseZip(buf);
    const ini = await zipRead(z, "skin.ini");
    const sections = ini ? parseSkinIni(new TextDecoder().decode(ini)) : [];
    const gen = sections.find((s)=>s.name === "general");
    skinImgCache.clear();
    skin = {
        name: gen?.map.get("name") || fileName.replace(/\.(osk|zip)$/i, ""),
        z,
        sections,
        stages: new Map()
    };
}
function skinDb() {
    return new Promise((res, rej)=>{
        const r = indexedDB.open("osu-mania-editor", 1);
        r.onupgradeneeded = ()=>r.result.createObjectStore("kv");
        r.onsuccess = ()=>res(r.result);
        r.onerror = ()=>rej(r.error);
    });
}
async function dbOp(mode, fn) {
    const db = await skinDb();
    return new Promise((res, rej)=>{
        const tx = db.transaction("kv", mode);
        const rq = fn(tx.objectStore("kv"));
        tx.oncomplete = ()=>res(rq?.result);
        tx.onerror = ()=>rej(tx.error);
    });
}
$("skinFile").onchange = async (e)=>{
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
        const buf = await f.arrayBuffer();
        await loadSkinBuffer(buf, f.name);
        skinVisible = true;
        $("skinVisible").checked = true;
        toast(`스킨 적용: ${skin.name}`);
        try {
            await dbOp("readwrite", (os)=>os.put({
                    buf,
                    name: f.name
                }, "skin"));
        } catch  {}
    } catch (err) {
        toast(`스킨을 읽지 못했어요: ${err.message}`);
    }
};
$("skinVisible").onchange = ()=>{
    skinVisible = $("skinVisible").checked;
    tl.resize();
};
(async ()=>{
    try {
        const saved = await dbOp("readonly", (os)=>os.get("skin"));
        if (saved?.buf) await loadSkinBuffer(saved.buf, saved.name);
    } catch  {}
})();
function drawSkinPreview(cur) {
    if (!skin || !skinVisible) return;
    const g = tl.g, kc = tl.s.keyCount;
    const st = skinStage(kc);
    const { lx, lanesW } = tl.layout();
    const px0 = lx + lanesW + 14 + MARK_W * 2 + 4 + -60;
    const totalW = st.cw.reduce((a, b)=>a + b, 0);
    const scale = Math.min(tl.h / 480, (tl.w - px0 - 12) / totalW);
    if (!(scale > 0.2)) return;
    const sw = totalW * scale;
    const hitY = Math.min(tl.h - 8, st.hit * scale);
    const ppm = tl.s.pxPerMs;
    const yOf = (t)=>hitY - (t - cur) * ppm;
    const tTop = cur + hitY / ppm, tBot = cur - (tl.h - hitY) / ppm;
    const xs = [];
    let ax = px0;
    for(let i = 0; i < kc; i++){
        xs.push(ax);
        ax += st.cw[i] * scale;
    }
    g.save();
    g.beginPath();
    g.rect(px0, 0, sw, tl.h);
    g.clip();
    g.imageSmoothingEnabled = true;
    for(let i = 0; i < kc; i++){
        g.fillStyle = st.cols[i];
        g.fillRect(xs[i], 0, st.cw[i] * scale, tl.h);
    }
    const type = (i)=>skinLaneType(i, kc);
    for(let i = 0; i < kc; i++){
        const key = skinImg(st.get(`keyimage${i}`) || `mania-key${type(i)}`);
        if (key) g.drawImage(key, xs[i], hitY, st.cw[i] * scale, tl.h - hitY);
    }
    const hint = st.line ? skinImg(st.get("stagehint") || "mania-stage-hint") : null;
    if (hint) {
        const hintH = hint.height * sw / hint.width;
        g.drawImage(hint, px0, hitY - hintH / 2, sw, hintH);
    }
    const nImg = (i, suf)=>skinImg(st.get(`noteimage${i}${suf}`) || `mania-note${type(i)}${suf}`);
    const hOf = (img, i)=>img.height * (st.wfnhs * scale) / img.width;
    for (const n of editor.notes){
        const end = n.endTime;
        if ((end ?? n.time) < tBot - 200 || n.time > tTop + 200) continue;
        const i = n.lane;
        if (i >= kc) continue;
        const x = xs[i], w = st.cw[i] * scale;
        const yHead = yOf(n.time);
        if (end === undefined) {
            const img = nImg(i, "");
            if (img) {
                const nh = hOf(img, i);
                if (nh >= 0.5) g.drawImage(img, x, yHead - nh, w, nh);
            } else {
                g.fillStyle = tl.laneColor(i);
                g.fillRect(x, yHead - 12, w, 12);
            }
            continue;
        }
        const yEnd = yOf(end);
        const head = nImg(i, "H"), body = nImg(i, "L"), tail = nImg(i, "T");
        const hh = head ? hOf(head, i) : 12, th = tail ? hOf(tail, i) : 0;
        const bTop = yEnd - th / 2, bBot = yHead - hh / 2;
        if (bBot > bTop) {
            if (body) {
                const sc = w / body.width;
                const tileH = body.height * sc;
                if (tileH > 0) {
                    // 몸통 이미지가 롱노트보다 짧으면 세로로 반복해 전체 길이를 채운다.
                    for (let yy = bTop; yy < bBot - 0.01; yy += tileH) {
                        const drawH = Math.min(tileH, bBot - yy);
                        const srcH = drawH / sc;
                        if (drawH > 0 && srcH > 0)
                            g.drawImage(body, 0, 0, body.width, srcH, x, yy, w, drawH);
                    }
                }
            } else {
                g.fillStyle = "rgba(255,255,255,0.4)";
                g.fillRect(x, bTop, w, bBot - bTop);
            }
        }
        if (tail && th >= 0.5) {
            g.save();
            g.translate(x, yEnd);
            g.scale(1, -1);
            g.drawImage(tail, 0, 0, w, th);
            g.restore();
        }
        if (head && hh >= 0.5) g.drawImage(head, x, yHead - hh, w, hh);
        else if (!head) {
            g.fillStyle = tl.laneColor(i);
            g.fillRect(x, yHead - 12, w, 12);
        }
    }
    g.restore();
    g.font = "11px system-ui, sans-serif";
    g.textBaseline = "top";
    g.fillStyle = "#8a8aa0";
    g.fillText(`스킨: ${skin.name}`, px0, 6);
}
function bgFromSession() {
    if (!session) return null;
    for (const l of session.baseMap.events){
        const m = l.match(/^\s*0\s*,\s*0\s*,\s*"([^"]+)"/);
        if (!m) continue;
        const low = m[1].toLowerCase();
        const f = session.files.find((x)=>x.name.toLowerCase() === low);
        if (f) return {
            name: f.name,
            data: f.data
        };
    }
    return null;
}
let bgUrl = "";
function updateBgThumb() {
    const img = $("bgThumb");
    if (bgUrl) URL.revokeObjectURL(bgUrl);
    bgUrl = "";
    if (!bgImage) {
        img.hidden = true;
        return;
    }
    const type = /\.png$/i.test(bgImage.name) ? "image/png" : "image/jpeg";
    bgUrl = URL.createObjectURL(new Blob([
        bgImage.data
    ], {
        type
    }));
    img.src = bgUrl;
    img.title = `배경: ${bgImage.name} (클릭하면 배경 제거)`;
    img.hidden = false;
}
async function setBackground(file) {
    const ext = (file.name.match(/\.(png|jpe?g)$/i)?.[1] ?? "").toLowerCase().replace("jpeg", "jpg");
    if (!ext) {
        toast("배경은 .png 또는 .jpg 이미지만 쓸 수 있어요.");
        return;
    }
    bgImage = {
        name: `bg.${ext}`,
        data: new Uint8Array(await file.arrayBuffer())
    };
    bgDirty = true;
    updateBgThumb();
    try {
        await dbOp("readwrite", (os)=>os.put(bgImage, "bg"));
    } catch  {}
    toast(`배경을 ${bgImage.name}(으)로 적용했어요. 저장하면 .osz에 들어가요.`);
}
$("bgThumb").onclick = async ()=>{
    if (!confirm("이 난이도의 배경 사진을 제거할까요?")) return;
    bgImage = null;
    bgDirty = true;
    updateBgThumb();
    try {
        await dbOp("readwrite", (os)=>os.put({
                removed: true
            }, "bg"));
    } catch  {}
};
let dragDepth = 0;
const hasFiles = (e)=>[
        ...e.dataTransfer?.types ?? []
    ].includes("Files");
addEventListener("dragenter", (e)=>{
    if (!hasFiles(e)) return;
    dragDepth++;
    document.body.classList.add("dragging");
});
addEventListener("dragleave", (e)=>{
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.body.classList.remove("dragging");
});
addEventListener("dragover", (e)=>{
    if (hasFiles(e)) e.preventDefault();
});
addEventListener("drop", (e)=>{
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove("dragging");
    const f = e.dataTransfer.files[0];
    if (f) void setBackground(f);
});
async function restoreBg() {
    try {
        const b = await dbOp("readonly", (os)=>os.get("bg"));
        if (b?.removed) {
            bgImage = null;
            bgDirty = true;
        } else if (b?.data) {
            bgImage = {
                name: b.name,
                data: b.data
            };
            bgDirty = true;
        } else if (session) bgImage = bgFromSession();
        updateBgThumb();
    } catch  {}
}
async function restoreSession() {
    try {
        const o = pendingSess ? await dbOp("readonly", (os)=>os.get("osz")) : null;
        if (o?.buf) {
            const parsed = await readOsz(o.buf);
            const diff = parsed.diffs.find((x)=>x.name === pendingSess);
            if (diff) {
                session = {
                    files: parsed.files,
                    osuName: diff.name,
                    baseMap: diff.map,
                    handle: null,
                    fileName: o.name
                };
                await loadSessionAudio();
                await restoreBg();
                return;
            }
        }
        const a = await dbOp("readonly", (os)=>os.get("audio"));
        if (a?.bytes) {
            await engine.loadBytes(a.bytes.slice().buffer, a.name);
            audioName = a.name;
        }
        await restoreBg();
    } catch  {}
}

// ===== 실제 테스트 플레이 =====
const testPlay = {
    active: false, finished: false, savedTime: 0, notes: [], pending: [], held: new Set(),
    localOffsetMs: 0, lastClickError: null, score: 0, combo: 0, maxCombo: 0, counts: { PERFECT_BLUE: 0, PERFECT_YELLOW: 0, GREAT: 0, GOOD: 0, BAD: 0, MISS: 0 },
    feedback: "READY", feedbackUntil: 0, feedbackJudgeImage: null, hitErrors: [], startAt: 0, scrollSpeed: 1, laneKeys: [], autoplay: false, autoSoundCursor: 0, canvas: $("testPlayCanvas"), ctx: $("testPlayCanvas").getContext("2d"),
    keyMap: {
        4: ["KeyD","KeyF","KeyJ","KeyK"],
        5: ["KeyD","KeyF","Space","KeyJ","KeyK"],
        6: ["KeyS","KeyD","KeyF","KeyJ","KeyK","KeyL"],
        7: ["KeyS","KeyD","KeyF","Space","KeyJ","KeyK","KeyL"],
        8: ["KeyA","KeyS","KeyD","KeyF","KeyJ","KeyK","KeyL","Semicolon"],
        9: ["KeyA","KeyS","KeyD","KeyF","Space","KeyJ","KeyK","KeyL","Semicolon"]
    }
};
function testPlayNoteTime(n) { return n.time + testPlay.localOffsetMs; }
function testPlayNoteEndTime(n) { return n.endTime === undefined ? undefined : n.endTime + testPlay.localOffsetMs; }
function testPlayUpdateBottomStats() {
    const offsetEl = $("tpBottomOffset"), errorEl = $("tpBottomError");
    if (offsetEl) offsetEl.textContent = `${testPlay.localOffsetMs > 0 ? "+" : ""}${testPlay.localOffsetMs} ms`;
    if (errorEl) {
        if (testPlay.lastClickError == null) errorEl.textContent = "—";
        else {
            const error = Math.round(testPlay.lastClickError);
            errorEl.textContent = `${error > 0 ? "+" : ""}${error} ms`;
        }
    }
}
function testPlaySetOffset(value) {
    const v = Math.max(-500, Math.min(500, Math.round(Number(value) || 0)));
    testPlay.localOffsetMs = v;
    const input = $("tpLocalOffset"); if (input) input.value = String(v);
    const label = $("tpLocalOffsetValue"); if (label) label.textContent = `${v > 0 ? "+" : ""}${v} ms`;
    testPlayUpdateBottomStats();
}
const TP_KEY_STORAGE = "osu-mania-testplay-keymaps-v1";
let tpKeyMaps = {};
try { tpKeyMaps = JSON.parse(localStorage.getItem(TP_KEY_STORAGE) || "{}") || {}; } catch { tpKeyMaps = {}; }
let tpKeyCaptureLane = null;
function testPlayDefaultKeys(kc) {
    if (testPlay.keyMap[kc]) return testPlay.keyMap[kc].slice();
    const pool = ["KeyA","KeyS","KeyD","KeyF","KeyG","KeyH","KeyJ","KeyK","KeyL","Semicolon","Quote","KeyQ","KeyW","KeyE","KeyR","KeyT","KeyY","KeyU"];
    return pool.slice(0, kc);
}
function testPlayKeys(kc) {
    const saved = tpKeyMaps[kc];
    return Array.isArray(saved) && saved.length === kc ? saved.slice() : testPlayDefaultKeys(kc);
}
function tpKeyName(code) {
    if (code === "Space") return "SPACE";
    if (code === "Semicolon") return ";";
    if (code === "Quote") return "'";
    if (code === "Backslash") return "\\";
    if (code === "Comma") return ",";
    if (code === "Period") return ".";
    if (code === "Slash") return "/";
    if (code === "Minus") return "-";
    if (code === "Equal") return "=";
    if (code.startsWith("Key")) return code.slice(3);
    if (code.startsWith("Digit")) return code.slice(5);
    if (code.startsWith("Numpad")) return "Num" + code.slice(6);
    return code;
}
function tpRenderKeyConfig() {
    const kc = tl.s.keyCount, keys = testPlayKeys(kc), grid = $("tpKeyGrid");
    $("tpKeyConfigTitle").textContent = `${kc}K 키 설정`;
    grid.innerHTML = "";
    keys.forEach((code, lane) => {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = `${lane + 1}번 · ${tpKeyName(code)}`;
        if (tpKeyCaptureLane === lane) { b.classList.add("waiting"); b.textContent = `${lane + 1}번 · 입력 대기…`; }
        b.addEventListener("click", () => { tpKeyCaptureLane = lane; tpRenderKeyConfig(); $("tpKeyHint").textContent = `${lane + 1}번 레인에 사용할 키를 눌러주세요. (Esc 취소)`; });
        grid.appendChild(b);
    });
    $("tpKeyHint").textContent = tpKeyCaptureLane === null ? "키 설정은 키 개수별로 자동 저장됩니다." : `${tpKeyCaptureLane + 1}번 레인에 사용할 키를 눌러주세요. (Esc 취소)`;
}
function tpSaveKeyMap() {
    try { localStorage.setItem(TP_KEY_STORAGE, JSON.stringify(tpKeyMaps)); } catch {}
}
function tpCaptureKey(e) {
    if (tpKeyCaptureLane === null) return false;
    if (e.code === "Escape") { tpKeyCaptureLane = null; tpRenderKeyConfig(); e.preventDefault(); return true; }
    if (e.code === "Tab" || e.code.startsWith("Shift") || e.code.startsWith("Control") || e.code.startsWith("Alt") || e.code.startsWith("Meta")) { e.preventDefault(); return true; }
    const kc = tl.s.keyCount, keys = testPlayKeys(kc);
    if (keys.some((k, i) => i !== tpKeyCaptureLane && k === e.code)) {
        $("tpKeyHint").textContent = "이미 다른 레인에 지정된 키예요. 다른 키를 선택하세요.";
        e.preventDefault(); return true;
    }
    keys[tpKeyCaptureLane] = e.code;
    tpKeyMaps[kc] = keys; tpSaveKeyMap();
    testPlay.laneKeys = keys.slice();
    tpKeyCaptureLane = null; tpRenderKeyConfig();
    e.preventDefault(); return true;
}
function testPlayWindows() {
    // 맵 정보(meta.od)의 OD를 기준으로 osu!mania 판정 범위를 계산한다.
    const od = Number.isFinite(Number(meta?.od)) ? Number(meta.od) : 8;
    return {
        perfectBlue: 16,
        perfectYellow: Math.max(0, 64 - 3 * od),
        great: Math.max(0, 97 - 3 * od),
        good: Math.max(0, 127 - 3 * od),
        bad: Math.max(0, 151 - 3 * od)
    };
}
function testPlayJudge(delta) {
    const a = Math.abs(delta), w = testPlayWindows();
    if (a <= w.perfectBlue) return "PERFECT_BLUE";
    if (a <= w.perfectYellow) return "PERFECT_YELLOW";
    if (a <= w.great) return "GREAT";
    if (a <= w.good) return "GOOD";
    if (a <= w.bad) return "BAD";
    return null;
}
function testPlayRate() {
    const c = testPlay.counts;
    const judged = c.PERFECT_BLUE + c.PERFECT_YELLOW + c.GREAT + c.GOOD + c.BAD + c.MISS;
    return judged ? ((c.PERFECT_BLUE + c.PERFECT_YELLOW + c.GREAT * .8 + c.GOOD * .5 + c.BAD * .1) / judged * 100) : 0;
}
function testPlayUpdateStats() {
    const c = testPlay.counts;
    $("tpCountPerfectBlue").textContent = String(c.PERFECT_BLUE);
    $("tpCountPerfectYellow").textContent = String(c.PERFECT_YELLOW);
    $("tpCountGreat").textContent = String(c.GREAT);
    $("tpCountGood").textContent = String(c.GOOD);
    $("tpCountBad").textContent = String(c.BAD);
    $("tpCountMiss").textContent = String(c.MISS);
    $("tpRate").textContent = `${testPlayRate().toFixed(2)}%`;
}
function testPlayRecord(judge, offsetMs = 0) {
    if (!judge) return;
    const countJudge = judge === "PERFECT" ? "PERFECT_BLUE" : judge;
    testPlay.counts[countJudge]++;
    const scoreTable = {
        PERFECT_BLUE: { base:320, bonus:32, combo:2 },
        PERFECT_YELLOW: { base:300, bonus:32, combo:1 },
        GREAT: { base:200, bonus:16, combo:-8 },
        GOOD: { base:100, bonus:8, combo:-24 },
        BAD: { base:50, bonus:4, combo:-44 },
        MISS: { base:0, bonus:0, combo:-100 }
    };
    const scoring = scoreTable[countJudge] || scoreTable.MISS;
    testPlay.comboBonus = Math.max(0, Math.min(100, (testPlay.comboBonus ?? 100) + scoring.combo));
    const totalUnits = Math.max(1, testPlay.totalScoreUnits || editor.notes.length || 1);
    const noteMax = 1000000 / totalUnits;
    const baseRatio = scoring.base / 320;
    const comboRatio = (scoring.bonus * Math.sqrt(testPlay.comboBonus)) / 320;
    testPlay.score += noteMax * (0.5 * baseRatio + 0.5 * comboRatio);
    if (judge.startsWith("PERFECT") || judge === "GREAT" || judge === "GOOD") {
        testPlay.combo++;
        testPlay.maxCombo = Math.max(testPlay.maxCombo, testPlay.combo);
    } else testPlay.combo = 0;
    testPlay.feedback = countJudge;
    testPlay.hitErrors.push({ offset: Number(offsetMs) || 0, judge, at: performance.now() });
    if (testPlay.hitErrors.length > 120) testPlay.hitErrors.splice(0, testPlay.hitErrors.length - 120);
    testPlay.feedbackColor = countJudge === "PERFECT_BLUE" ? "#8feaff" : countJudge === "PERFECT_YELLOW" ? "#ffe36e" : countJudge === "MISS" ? "#ff6f83" : "#ffe18a";
    testPlay.feedbackUntil = performance.now() + 450;
    const judgeAsset = { PERFECT_BLUE:"mania-hit300g", PERFECT_YELLOW:"mania-hit300", GREAT:"mania-hit200", GOOD:"mania-hit100", BAD:"mania-hit50", MISS:"mania-hit0" }[countJudge];
    testPlay.feedbackJudgeImage = judgeAsset ? skinImg(judgeAsset) : null;
    $("tpScore").textContent = String(Math.min(1000000, Math.round(testPlay.score))).padStart(7,"0");
    $("tpCombo").textContent = String(testPlay.combo);
    testPlayUpdateStats();
}
function testPlaySetupTitleMarquee() {
    const wrap = $("tpStatsTitleWrap"), track = $("tpStatsTitleTrack"), title = $("tpStatsTitle");
    if (!wrap || !track || !title) return;
    track.classList.remove("marquee");
    const oldClone = $("tpStatsTitleClone");
    if (oldClone) oldClone.remove();
    requestAnimationFrame(()=>{
        const titleWidth = title.scrollWidth;
        if (titleWidth > wrap.clientWidth + 8) {
            const clone = title.cloneNode(true);
            clone.id = "tpStatsTitleClone";
            clone.setAttribute("aria-hidden", "true");
            track.appendChild(clone);
            // 한 바퀴 이동하면 복제된 제목의 처음이 원래 제목의 처음 위치에 이어져 자연스럽게 순환해요.
            track.style.setProperty("--tp-marquee-duration", `${Math.max(14, (titleWidth + 56) / 18)}s`);
            track.classList.add("marquee");
        } else {
            track.style.removeProperty("--tp-marquee-duration");
        }
    });
}
window.addEventListener("resize", testPlaySetupTitleMarquee);
function testPlayResize() {
    const c = testPlay.canvas, rect = c.getBoundingClientRect(), dpr = Math.max(1, Math.min(2, devicePixelRatio || 1));
    c.width = Math.max(1, Math.round(rect.width * dpr));
    c.height = Math.max(1, Math.round(rect.height * dpr));
    testPlay.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function testPlayStart() {
    // 테스트플레이를 시작할 때 UI 입력값을 내부 오프셋 상태와 동기화한다.
    testPlaySetOffset($("tpLocalOffset")?.value ?? testPlay.localOffsetMs);
    if (!engine.buffer) { toast("먼저 음원을 불러와 주세요."); return; }
    if (!editor.notes.length) { toast("플레이할 노트가 없습니다."); return; }
    testPlay.savedTime = engine.timeMs;
    if (engine.playing) engine.pause();
    const playFrom = Math.max(0, Math.min(testPlay.savedTime, engine.durationMs || testPlay.savedTime));
    testPlay.active = true;
    testPlay.finished = false;
    // 재생 시작 지점보다 앞에 있는 노트는 이미 지나간 것으로 처리
    testPlay.notes = editor.notes.map((n,i)=>({ ...n, _id:i, _head:false, _done:testPlayNoteTime(n) < playFrom, _failed:false, _holdResult:false }));
    testPlay.pending = testPlay.notes.slice();
    testPlay.autoSoundCursor = testPlay.notes.findIndex(n=>testPlayNoteTime(n) >= playFrom);
    if (testPlay.autoSoundCursor < 0) testPlay.autoSoundCursor = testPlay.notes.length;
    testPlay.held.clear();
    testPlay.hitErrors = [];
    testPlay.lastClickError = null;
    testPlayUpdateBottomStats();
    testPlay.score = 0; testPlay.combo = 0; testPlay.maxCombo = 0; testPlay.comboBonus = 100;
    testPlay.totalScoreUnits = editor.notes.reduce((sum,n)=>sum + (n.endTime !== undefined ? 2 : 1), 0);
    testPlay.counts = { PERFECT_BLUE:0, PERFECT_YELLOW:0, GREAT:0, GOOD:0, BAD:0, MISS:0 };
    $("tpStatsTitle").textContent = [meta.title || audioName || "제목 없음", meta.artist].filter(Boolean).join(" - ");
    $("tpStatsVersion").textContent = `${meta.version || "난이도 미지정"} · ${meta.creator || "제작자 미지정"}`;
    requestAnimationFrame(testPlaySetupTitleMarquee);
    testPlayUpdateStats();
    testPlay.feedback = "READY"; testPlay.feedbackUntil = 0;
    testPlay.laneKeys = testPlayKeys(tl.s.keyCount);
    testPlay.scrollSpeed = Number($("tpSpeed").value) || 30;
    $("tpSpeedValue").textContent = `${testPlay.scrollSpeed}`;
    $("testPlaySkin").textContent = `스킨: ${skin ? skin.name : "기본"}`;
    $("testPlayResult").classList.remove("show");
    $("testPlayView").classList.add("active");
    testPlayResize();
    engine.seek(playFrom);
    engine.play();
    testPlay.startAt = performance.now();
    $("tpScore").textContent = "0000000";
    $("tpCombo").textContent = "0";
    testPlay.canvas.focus?.();
}
function testPlayExit(restore=true) {
    if (!testPlay.active) return;
    if (engine.playing) engine.pause();
    testPlay.active = false;
    testPlay.held.clear();
    $("testPlayView").classList.remove("active");
    if (restore) engine.seek(testPlay.savedTime);
    tl.resize();
}
function testPlayFinish() {
    if (testPlay.finished) return;
    testPlay.finished = true;
    if (engine.playing) engine.pause();
    const c = testPlay.counts;
    const total = testPlay.notes.length;
    const judged = c.PERFECT_BLUE + c.PERFECT_YELLOW + c.GREAT + c.GOOD + c.BAD + c.MISS;
    const accuracy = testPlayRate().toFixed(2);
    $("testPlayResultText").innerHTML = `<p style="font-size:26px;font-weight:700">${accuracy}%</p><p>점수 ${Math.min(1000000, Math.round(testPlay.score)).toLocaleString()}</p><p>최대 콤보 ${testPlay.maxCombo}</p><p>PERFECT ${c.PERFECT_BLUE + c.PERFECT_YELLOW} · GREAT ${c.GREAT} · GOOD ${c.GOOD}<br>BAD ${c.BAD} · MISS ${c.MISS}</p><p style="color:#aab0c4;font-size:12px">총 노트 ${total}</p>`;
    $("testPlayResult").classList.add("show");
}
function testPlayHit(lane) {
    if (!testPlay.active || testPlay.finished || lane < 0 || testPlay.autoplay) return;
    const now = engine.timeMs;
    let best = null, bestAbs = Infinity;
    const windows = testPlayWindows();
    for (const n of testPlay.notes) {
        if (n.lane !== lane || n._head || n._done) continue;
        const d = now - testPlayNoteTime(n), a = Math.abs(d);
        if (a <= windows.bad && a < bestAbs) { best = n; bestAbs = a; }
    }
    if (!best) return;
    const noteTime = testPlayNoteTime(best);
    const judge = testPlayJudge(now - noteTime);
    if (!judge) return;
    testPlay.lastClickError = now - noteTime;
    testPlayUpdateBottomStats();
    best._head = true;
    testPlayRecord(judge, now - noteTime);
    hit.playAt(engine.ctxTimeFor(noteTime), 1);
    if (best.endTime !== undefined) {
        testPlay.held.add(lane);
        best._holding = true;
        best._holdResult = true;
    } else best._done = true;
}
function testPlayRelease(lane) {
    if (!testPlay.active) return;
    testPlay.held.delete(lane);
    const now = engine.timeMs;
    const n = testPlay.notes.find(x=>x.lane===lane && x.endTime!==undefined && x._head && !x._done && x._holding);
    if (!n) return;
    n._holding = false;
    // 키를 놓는 순간 머리 이미지는 즉시 숨긴다.
    n._headReleased = true;

    if (now >= testPlayNoteEndTime(n)) {
        // 롱노트 종료 후 키를 놓으면 남은 이미지도 즉시 제거한다.
        // 종료 시점에 이미 완료 처리된 노트에는 MISS를 추가하지 않는다.
        if (!n._completed) {
            testPlayRecord("MISS");
            n._failed = true;
        }
        n._done = true;
    } else {
        // 중간에 놓은 경우 머리는 숨기고 남은 몸통/꼬리만 50%로,
        // 원래 롱노트 종료 시각까지만 표시한다.
        if (!n._completed) {
            testPlayRecord("MISS");
            n._failed = true;
        }
    }
}

function testPlayUpdate() {
    if (!testPlay.active) return;
    const now = engine.timeMs;
    if (testPlay.autoplay && engine.playing) {
        // 노트 시각보다 미리 AudioContext에 히트사운드를 예약해 프레임 지연을 없앤다.
        const until = now + 120 * engine.rate;
        let i = testPlay.autoSoundCursor;
        while (i < testPlay.notes.length && testPlayNoteTime(testPlay.notes[i]) < until) {
            const t = testPlayNoteTime(testPlay.notes[i]);
            let count = 0;
            while (i < testPlay.notes.length && testPlayNoteTime(testPlay.notes[i]) === t) { count++; i++; }
            if (t >= now - 5) hit.playAt(engine.ctxTimeFor(t), count);
        }
        testPlay.autoSoundCursor = i;
    }
    for (const n of testPlay.notes) {
        if (testPlay.autoplay && !n._head && !n._done && now >= testPlayNoteTime(n)) {
            n._head = true;
            testPlayRecord("PERFECT_BLUE", 0);
            if (n.endTime !== undefined) {
                testPlay.held.add(n.lane);
                n._holding = true;
                n._holdResult = true;
            } else n._done = true;
        }
        if (!n._head && now > testPlayNoteTime(n) + testPlayWindows().bad) {
            n._head = true;
            if (n.endTime === undefined) n._done = true;
            else n._failed = true; // 놓친 롱노트는 50% 투명도로 꼬리까지 남김
            testPlayRecord("MISS");
        }
        if (n.endTime !== undefined && n._head && !n._done && !n._failed && !n._completed && testPlay.held.has(n.lane) && now >= testPlayNoteEndTime(n)) {
            n._completed = true;
            n._completedAt = testPlayNoteEndTime(n);
            testPlayRecord("PERFECT");
            // 롱노트 종료 시각에 도달하면 키를 계속 누르고 있어도 머리 이미지는 숨긴다.
            // 키 해제 여부와 관계없이 종료 시점 이후 머리 이미지가 남지 않도록 한다.
            n._headReleased = true;
        }
        if (n.endTime !== undefined && n._failed && now >= testPlayNoteEndTime(n)) {
            n._done = true;
        }
        if (n.endTime !== undefined && n._head && !n._done && !n._failed && !n._completed && now > testPlayNoteEndTime(n) + testPlayWindows().bad) {
            n._failed = true;
            n._headReleased = true;
            testPlay.held.delete(n.lane);
            testPlayRecord("MISS");
        }
    }
    if (!engine.playing && now >= engine.durationMs - 30) testPlayFinish();
    $("tpTime").textContent = fmt(now);
    testPlayUpdateBottomStats();
}
function testPlayDraw() {
    if (!testPlay.active) return;
    const c = testPlay.canvas, g = testPlay.ctx, w = c.clientWidth, h = c.clientHeight, kc = tl.s.keyCount;
    if (!w || !h) return;
    const st = skin ? skinStage(kc) : null;
    const rawWidths = st ? st.cw : Array(kc).fill(64);
    const totalRaw = rawWidths.reduce((a,b)=>a+b,0);
    // 스킨 미리보기(drawSkinPreview)와 동일한 480px 기준 좌표계를 사용한다.
    // HitPosition은 화면 비율로 환산하지 않고, 스킨 픽셀 좌표에 stage scale을 곱한다.
    const scale = Math.min((w-24)/totalRaw, h/480);
    const totalW = totalRaw * scale, x0 = (w-totalW)/2;
    const hitY = st ? Math.min(h - 8, st.hit * scale) : h * 0.84;
    const stageHint = st && st.line ? skinImg(st.get("stagehint") || "mania-stage-hint") : null;
    const hintH = stageHint ? stageHint.height * totalW / stageHint.width : 0;
    // 스크롤 속도 1~40: HitPosition으로 계산된 실제 판정선 높이까지의 낙하 시간.
    // 0=중앙이므로 화면 높이 비율(hitY/h)을 사용해 0에서도 낙하 시간이 0이 되지 않게 한다.
    const fallTimeMs = 13720 * (hitY / h) / testPlay.scrollSpeed;
    const speed = hitY / Math.max(1, fallTimeMs);
    const now = engine.timeMs;
    g.clearRect(0,0,w,h);
    g.fillStyle = "#080a12"; g.fillRect(0,0,w,h);
    const maniaSec = skin?.sections.find(sec => sec.name === "mania" && parseInt(sec.map.get("keys")) === kc);
    const generalSec = skin?.sections.find(sec => sec.name === "fonts");
    const comboPrefix = (maniaSec?.map.get("fontcombo") || generalSec?.map.get("comboprefix") || "combo").replace(/\\/g, "/");
    const comboDigits = String(Math.max(0, testPlay.combo)).split("").map(d => skinImg(`${comboPrefix}-${d}`));
    const comboReady = !!skin && comboDigits.length > 0 && comboDigits.every(img => img && img.width && img.height);
    const xs=[]; let xx=x0;
    for(let i=0;i<kc;i++){ xs.push(xx); xx += rawWidths[i]*scale; }
    for(let i=0;i<kc;i++){
        const lw=rawWidths[i]*scale;
        g.fillStyle = st ? st.cols[i] : (i%2 ? "#202635" : "#293143");
        g.fillRect(xs[i],0,lw,h);
        if (st) {
            const type=skinLaneType(i,kc);
            const key=skinImg(st.get(`keyimage${i}`)||`mania-key${type}`);
            if(key) g.drawImage(key,xs[i],hitY,lw,h-hitY);
            if(testPlay.held.has(i)) {
                const down=skinImg(st.get(`keyimage${i}d`)||`mania-key${type}D`);
                if(down) g.drawImage(down,xs[i],hitY,lw,h-hitY);
                else { g.fillStyle="rgba(255,255,255,.28)"; g.fillRect(xs[i],hitY,lw,h-hitY); }
            }
        } else if(testPlay.held.has(i)) { g.fillStyle="rgba(255,255,255,.28)"; g.fillRect(xs[i],hitY,lw,h-hitY); }
    }
    if(stageHint) g.drawImage(stageHint,x0,hitY-hintH/2,totalW,hintH);
    const noteType=i=>skinLaneType(i,kc);
    const noteImg=(i,suf)=>st && skinImg(st.get(`noteimage${i}${suf}`)||`mania-note${noteType(i)}${suf}`);
    const noteH=(img,i)=>img ? img.height*(st.wfnhs*scale)/img.width : 14;
    for(const n of testPlay.notes){
        // 판정이 끝난 노트는 즉시 화면에서 제거
        if(n._done) continue;
        // 롱노트 머리를 판정한 뒤에는 노트 시작 시각 기준 좌표로 화면 밖 판정하지 않는다.
        // 누르고 있는 동안 머리는 판정선에 고정되고, 꼬리만 종료 시각을 향해 이동한다.
        const noteTime = testPlayNoteTime(n);
        const noteEndTime = testPlayNoteEndTime(n);
        const headY=hitY-(noteTime-now)*speed;
        const isAnchoredLong = n.endTime !== undefined && n._head;
        if(!isAnchoredLong && (headY < -100 || headY > h+200)) continue;
        const i=n.lane, x=xs[i], lw=rawWidths[i]*scale;
        g.save();
        if (n._failed) g.globalAlpha = 0.5;
        if(n.endTime!==undefined){
            // 롱노트 시작 판정을 받으면 누르고 있는 동안 머리를 판정선에 고정한다.
            // 시간이 흐르며 꼬리가 판정선 쪽으로 내려와 몸통이 위쪽부터 줄어든다.
            const visualHeadY = n._head ? hitY : headY;
            const tailY=hitY-(noteEndTime-now)*speed;
            const body=noteImg(i,"L"), tail=noteImg(i,"T"), head=noteImg(i,"H");
            const hh=head ? noteH(head,i) : 12, th=tail ? noteH(tail,i) : 0;
            // 에디터 스킨 미리보기와 같은 방향: 롱노트 머리의 윗부분이 시작점
            const bodyTop=tailY-th/2, bodyBottom=visualHeadY-hh/2;
            if(body && bodyBottom>bodyTop){
                const sc=lw/body.width;
                const tileH=body.height*sc;
                if(tileH>0){
                    // 스킨의 몸통 이미지가 짧으면 세로로 반복해 롱노트 길이만큼 표시한다.
                    for(let yy=bodyTop;yy<bodyBottom-0.01;yy+=tileH){
                        const drawH=Math.min(tileH,bodyBottom-yy);
                        const srcH=drawH/sc;
                        if(drawH>0&&srcH>0) g.drawImage(body,0,0,body.width,srcH,x,yy,lw,drawH);
                    }
                }
            } else if(!body && bodyBottom>bodyTop){
                // 기본 스킨 롱노트: 몸통은 레인 너비의 65%로 유지하고
                // 꼬리 쪽 끝(bodyTop)은 중앙으로 모아 뾰족한 삼각형으로 마감한다.
                const bodyW=lw*.65, bodyX=x+(lw-bodyW)/2;
                const tipH=Math.min(12*scale, Math.max(3*scale, (bodyBottom-bodyTop)*.35));
                g.fillStyle="rgba(235,245,255,.62)";
                g.beginPath();
                g.moveTo(x+lw/2, bodyTop);
                g.lineTo(bodyX+bodyW, bodyTop+tipH);
                g.lineTo(bodyX+bodyW, bodyBottom);
                g.lineTo(bodyX, bodyBottom);
                g.lineTo(bodyX, bodyTop+tipH);
                g.closePath();
                g.fill();
            }
            if(tail && th>=.5){
                g.save(); g.translate(x,tailY); g.scale(1,-1); g.drawImage(tail,0,0,lw,th); g.restore();
            }
            // 롱노트를 누르고 있는 동안에도 머리 이미지를 판정선에 계속 표시한다.
            // 누르는 순간 사라지던 기존 조건을 제거하고, visualHeadY(hitY)에 고정해 그린다.
            if(!n._headReleased) {
                if(head) g.drawImage(head,x,visualHeadY-hh,lw,hh);
                else { g.fillStyle="#eafaff"; g.fillRect(x+1,visualHeadY-7,lw-2,14); }
            }
        } else {
            const img=noteImg(i,"");
            if(img) { const nh=noteH(img,i); g.drawImage(img,x,headY-nh,lw,nh); }
            else { g.fillStyle="#eafaff"; g.fillRect(x+2,headY-7,lw-4,14); }
        }
        g.restore();
    }
    // 별도 흰색 판정선과 레인별 키 이름 표시는 그리지 않음. 스킨의 stage-hint만 표시.
    // skin.ini 위치 값은 화면 위쪽을 0으로 하여 값이 커질수록 아래로 이동한다.
    // 콤보는 레인/노트/판정선 위에 그려 불투명하게 표시한다.
    if (comboReady) {
        const comboOverlap = Number(generalSec?.map.get("combooverlap") ?? 0) || 0;
        const digitH = Math.max(16, 32 * scale);
        const widths = comboDigits.map(img => img.width * digitH / img.height);
        const totalDigitW = widths.reduce((a,b)=>a+b,0) - Math.max(0, comboDigits.length-1) * comboOverlap * scale;
        let dx = (w-totalDigitW)/2;
        const comboPos = Number(maniaSec?.map.get("comboposition"));
        const comboY = Number.isFinite(comboPos) ? comboPos * scale : Math.max(12, hitY - 110 * scale);
        const drawY = Math.max(4, Math.min(h-digitH-4, comboY-digitH/2));
        g.globalAlpha = 1;
        comboDigits.forEach((img,i)=>{ const dw=widths[i]; g.drawImage(img,dx,drawY,dw,digitH); dx += dw-comboOverlap*scale; });
    }
    if(performance.now()<testPlay.feedbackUntil){
        const ji = testPlay.feedbackJudgeImage || skinImg(({PERFECT_BLUE:"mania-hit300g",PERFECT_YELLOW:"mania-hit300",GREAT:"mania-hit200",GOOD:"mania-hit100",BAD:"mania-hit50",MISS:"mania-hit0"})[testPlay.feedback === "PERFECT" ? "PERFECT_YELLOW" : testPlay.feedback] || "");
        if (ji) {
            const maxW = Math.min(148, w * 0.27), maxH = 54;
            const sc = Math.min(maxW / ji.width, maxH / ji.height);
            const jw = ji.width * sc, jh = ji.height * sc;
            g.globalAlpha = Math.max(0, 1 - (performance.now() - (testPlay.feedbackUntil - 450)) / 450);
            const corePos = Number(maniaSec?.map.get("coreposition"));
            const judgeY = Number.isFinite(corePos) ? corePos * scale : Math.max(12, hitY - 76);
            g.drawImage(ji, (w-jw)/2, Math.max(4, Math.min(h-jh-4, judgeY-jh/2)), jw, jh);
            g.globalAlpha = 1;
        } else {
            g.font="bold 21px system-ui,sans-serif"; g.textAlign="center"; g.textBaseline="middle";
            g.fillStyle=testPlay.feedbackColor || (testPlay.feedback==="PERFECT"?"#8fffe0":testPlay.feedback==="MISS"?"#ff6f83":"#ffe18a");
            g.fillText(testPlay.feedback,w/2,Math.max(30,hitY-58));
        }
    }
    // osu! 스타일 Hit Error Bar: 중앙은 정확한 타이밍, 왼쪽은 EARLY, 오른쪽은 LATE.
    const barW = Math.min(460, Math.max(220, w * 0.58)), barH = 8;
    const barX = (w - barW) / 2, barY = h - 30, centerX = w / 2;
    g.fillStyle = "rgba(8,12,22,.88)"; g.fillRect(barX - 10, barY - 13, barW + 20, 34);
    const win = testPlayWindows(), maxErr = Math.max(1, win.bad);
    const bands = [
        { edge: win.perfectBlue, color: "#39c9e9" },
        { edge: win.perfectYellow, color: "#e8b936" },
        { edge: win.great, color: "#36b879" },
        { edge: win.good, color: "#398bea" },
        { edge: win.bad, color: "#a855d8" }
    ];
    let prev = 0;
    for (const band of bands) {
        const x1 = Math.min(barW / 2, prev / maxErr * (barW / 2));
        const x2 = Math.min(barW / 2, band.edge / maxErr * (barW / 2));
        if (x2 > x1) {
            g.globalAlpha = .62;
            g.fillStyle = band.color;
            g.fillRect(centerX - x2, barY, x2 - x1, barH);
            g.fillRect(centerX + x1, barY, x2 - x1, barH);
            g.globalAlpha = 1;
        }
        prev = band.edge;
    }
    g.fillStyle = "rgba(255,255,255,.12)";
    g.fillRect(barX, barY, Math.max(0, centerX - barX - (win.bad / maxErr * barW/2)), barH);
    g.fillRect(centerX + win.bad / maxErr * (barW/2), barY, Math.max(0, barX + barW - (centerX + win.bad / maxErr * (barW/2))), barH);
    g.fillStyle = "#fff"; g.fillRect(centerX - 1, barY - 4, 2, barH + 8);
    const errNow = performance.now();
    const judgeColors = {
        PERFECT_BLUE: "57,201,233", PERFECT_YELLOW: "232,185,54",
        GREAT: "54,184,121", GOOD: "57,139,234", BAD: "168,85,216", MISS: "220,69,69"
    };
    for (const ev of testPlay.hitErrors) {
        const age = errNow - ev.at;
        if (age > 2200) continue;
        const px = centerX + Math.max(-1, Math.min(1, ev.offset / maxErr)) * (barW/2);
        const alpha = Math.max(0, 1 - age/2200);
        const col = judgeColors[ev.judge] || "255,255,255";
        g.fillStyle = `rgba(${col},${alpha})`;
        g.fillRect(px - 1.5, barY - 7, 3, barH + 14);
    }
    g.font = "10px system-ui,sans-serif"; g.textAlign = "left"; g.textBaseline = "bottom"; g.fillStyle = "#aab4c9";
    g.fillText("EARLY", barX, barY - 4); g.textAlign = "right"; g.fillText("LATE", barX + barW, barY - 4);
}
// AudioBufferSourceNode 종료는 AudioEngine 내부에서 처리하고, 테스트 플레이는 아래 업데이트 루프에서 종료를 감지한다.
$("testPlayStart").onclick = testPlayStart;
$("tpAutoplay").addEventListener("change", e=>{
    testPlay.autoplay = !!e.target.checked;
    if (testPlay.autoplay) testPlay.held.clear();
});
$("tpKeyConfigToggle").addEventListener("click", () => {
    const panel = $("tpKeyConfig"); panel.hidden = !panel.hidden;
    if (!panel.hidden) { tpKeyCaptureLane = null; tpRenderKeyConfig(); }
});
$("tpKeyConfigClose").addEventListener("click", () => { tpKeyCaptureLane = null; $("tpKeyConfig").hidden = true; });
$("tpKeyReset").addEventListener("click", () => {
    delete tpKeyMaps[tl.s.keyCount]; tpSaveKeyMap(); tpKeyCaptureLane = null;
    testPlay.laneKeys = testPlayKeys(tl.s.keyCount); tpRenderKeyConfig();
});
$("tpSpeed").addEventListener("input", ()=>{
    testPlay.scrollSpeed = Number($("tpSpeed").value) || 30;
    $("tpSpeedValue").textContent = `${testPlay.scrollSpeed}`;
});
$("tpLocalOffset").addEventListener("change", ()=>testPlaySetOffset($("tpLocalOffset").value));
$("tpLocalOffset").addEventListener("keydown", e=>{ if(e.key==="Enter"){ e.preventDefault(); testPlaySetOffset($("tpLocalOffset").value); e.target.blur(); } });
$("tpOffsetMinus5").onclick = ()=>testPlaySetOffset(testPlay.localOffsetMs-5);
$("tpOffsetMinus1").onclick = ()=>testPlaySetOffset(testPlay.localOffsetMs-1);
$("tpOffsetPlus1").onclick = ()=>testPlaySetOffset(testPlay.localOffsetMs+1);
$("tpOffsetPlus5").onclick = ()=>testPlaySetOffset(testPlay.localOffsetMs+5);
$("tpOffsetReset").onclick = ()=>testPlaySetOffset(0);
$("testPlayExit").onclick = ()=>testPlayExit(true);
$("testPlayResultExit").onclick = ()=>testPlayExit(true);
$("testPlayAgain").onclick = ()=>{ const back=testPlay.savedTime; testPlay.active=false; $("testPlayView").classList.remove("active"); engine.seek(back); testPlayStart(); };
addEventListener("resize",()=>{ if(testPlay.active) testPlayResize(); });
addEventListener("keydown",e=>{
    if(!testPlay.active && e.code === "KeyP") {
        const target = e.target;
        const typing = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
        if (!typing && !e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); testPlayStart(); }
        return;
    }
    if(!testPlay.active) return;
    e.stopImmediatePropagation();
    if (!$("tpKeyConfig").hidden && tpCaptureKey(e)) return;
    if(e.code==="Escape"){ e.preventDefault(); testPlayExit(true); return; }
    const lane=testPlay.laneKeys.indexOf(e.code);
    if(lane>=0){ e.preventDefault(); if(!e.repeat && !testPlay.autoplay){ testPlay.held.add(lane); testPlayHit(lane); } }
},true);
addEventListener("keyup",e=>{
    if(!testPlay.active) return;
    e.stopImmediatePropagation();
    const lane=testPlay.laneKeys.indexOf(e.code);
    if(lane>=0){ e.preventDefault(); if(!testPlay.autoplay) testPlayRelease(lane); }
},true);

restoreSession();
let playShown = null;
let lastFrameAt = performance.now();
const EDGE_PX = 70;
const EDGE_SPEED = 1400;
function autoScrollBox() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastFrameAt) / 1000);
    lastFrameAt = now;
    if (!box || !mouse) return;
    let dir = 0, k = 0;
    if (mouse.y < EDGE_PX) {
        dir = 1;
        k = Math.min(1.5, (EDGE_PX - mouse.y) / EDGE_PX);
    } else if (mouse.y > tl.h - EDGE_PX) {
        dir = -1;
        k = Math.min(1.5, (mouse.y - (tl.h - EDGE_PX)) / EDGE_PX);
    }
    if (!dir) return;
    if (engine.playing) engine.pause();
    const dms = dir * k * EDGE_SPEED * dt / tl.s.pxPerMs;
    engine.seek(Math.max(0, engine.timeMs + dms));
}
function frame() {
    autoScrollBox();
    testPlayUpdate();
    testPlayDraw();
    const t = engine.timeMs;
    tl.durationMs = engine.durationMs;
    if (!testPlay.active) scheduleHits();
    const ghosts = [];
    if (mouse && !box && !scrub) {
        if (stretch && stretch.moved) {
            const minEnd = stretch.start + tl.tickAt(stretch.start) / 2;
            const previewEnd = stretch.end >= minEnd ? stretch.end : undefined;
            ghosts.push({
                ...stretch.note,
                endTime: previewEnd,
                // Mark the source note so draw() can replace it visually
                // throughout the drag, including when the tail gets shorter.
                _replaceNote: stretch.note
            });
        } else if (moving) {
            const { dl, dt } = moveDelta(t);
            if (dl || dt) for (const n of moving.base)ghosts.push(shifted(n, dl, dt));
        } else if (drag) {
            const p = tl.pick(mouse.x, mouse.y, t);
            drag.end = tl.snapDown(p.time);
            const [s, en] = dragRange(drag.start, drag.end);
            ghosts.push({
                lane: drag.lane,
                time: s,
                endTime: isLN(s, en) ? en : undefined
            });
        } else if (mode === "note") {
            const p = tl.pick(mouse.x, mouse.y, t);
            if (p.inLanes && !tl.timingAt(mouse.x, mouse.y, t)) ghosts.push({
                lane: p.lane,
                time: tl.snapDown(p.time)
            });
        }
    }
    const drawBox = box ? {
        x0: box.x0,
        x1: box.x1,
        y0: tl.layout().judgeY - (box.t0 - t) * tl.s.pxPerMs,
        y1: box.y1
    } : undefined;
    tl.draw(t, engine.peaks, AudioEngine.PEAK_MS, ghosts, drawBox);
    drawSkinPreview(t);
    const r0 = editor.reds[0];
    if (document.activeElement !== bpmEl) bpmEl.value = bpmOf(r0).toFixed(2);
    if (document.activeElement !== offEl) offEl.value = String(Math.round(r0.time));
    $("time").textContent = fmt(t);
    $("count").textContent = `노트 ${editor.notes.length}${sel.size ? ` (선택 ${sel.size})` : ""}`;
    if (playShown !== engine.playing) {
        playShown = engine.playing;
        $("play").innerHTML = playShown ? '<span class="ic">\u25A0\uFE0E</span>정지 (Space)' : '<span class="ic">\u25B6\uFE0E</span>재생 (Space)';
    }
    if (editor.version !== savedVer && performance.now() - lastSave > 800) {
        try {
            localStorage.setItem(KEY, JSON.stringify({
                keyCount: tl.s.keyCount,
                divisor: tl.s.divisor,
                notes: editor.notes,
                timing: editor.timing,
                meta,
                sess: session ? session.osuName : null
            }));
        } catch  {}
        savedVer = editor.version;
        lastSave = performance.now();
    }
    requestAnimationFrame(frame);
}
frame();


})();
