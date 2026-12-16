/** テスト信号: 1 kHz の正弦波を既知のレベルで、左右別にオン/オフして鳴らす */

const FREQ_HZ = 1000;

const toggle = document.getElementById("toggle") as HTMLButtonElement;
const statusOut = document.getElementById("status") as HTMLOutputElement;
const chL = document.getElementById("chL") as HTMLInputElement;
const chR = document.getElementById("chR") as HTMLInputElement;

let ctx: AudioContext | null = null;
let osc: OscillatorNode | null = null;
let level: GainNode | null = null;
let gainL: GainNode | null = null;
let gainR: GainNode | null = null;

function selectedDb(): number {
  const el = document.querySelector<HTMLInputElement>('input[name="level"]:checked');
  return Number(el?.value ?? -6);
}

function apply(): void {
  if (!ctx || !level || !gainL || !gainR) return;
  const t = ctx.currentTime;
  level.gain.setValueAtTime(10 ** (selectedDb() / 20), t);
  gainL.gain.setValueAtTime(chL.checked ? 1 : 0, t);
  gainR.gain.setValueAtTime(chR.checked ? 1 : 0, t);
  const chs = [chL.checked ? "L" : "", chR.checked ? "R" : ""].filter(Boolean).join("+") || "なし";
  statusOut.value = `再生中: ${FREQ_HZ} Hz / ${selectedDb()} dBFS / ${chs} / ${ctx.sampleRate} Hz`;
}

async function start(): Promise<void> {
  ctx = new AudioContext();
  osc = new OscillatorNode(ctx, { type: "sine", frequency: FREQ_HZ });
  level = new GainNode(ctx, { gain: 0 });
  gainL = new GainNode(ctx, { gain: 0 });
  gainR = new GainNode(ctx, { gain: 0 });
  const merger = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
  osc.connect(level);
  level.connect(gainL).connect(merger, 0, 0);
  level.connect(gainR).connect(merger, 0, 1);
  merger.connect(ctx.destination);
  osc.start();
  await ctx.resume();
  apply();
  toggle.textContent = "止める";
}

async function stop(): Promise<void> {
  osc?.stop();
  await ctx?.close();
  ctx = osc = level = gainL = gainR = null;
  statusOut.value = "停止中";
  toggle.textContent = "鳴らす";
}

// 曲の情報（Media Session）。拡張の content script がこれを読んで、メーターの窓に出す
const SONGS = {
  a: { title: "テスト信号 1 kHz", artist: "mametech", album: "SPCT-1000 テストトーン集", art: "art-a.svg" },
  b: {
    title: "とても長い曲名のテスト — ドットマトリクスの表示で枠に収まらないときに横へ流れるかを確かめるための曲名 (Extended Mix)",
    artist: "テスト・アーティスト feat. 長い名前のゲスト・ボーカリスト",
    album: "長いアルバム名の確認用 Deluxe Edition (Remastered 2026)",
    art: "art-b.svg",
  },
} as const;

function applySong(): void {
  const v = document.querySelector<HTMLInputElement>('input[name="song"]:checked')?.value ?? "a";
  const song = v === "a" || v === "b" ? SONGS[v] : null;
  navigator.mediaSession.metadata = song
    ? new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: song.album,
        artwork: [{ src: new URL(song.art, location.href).href, sizes: "640x640", type: "image/svg+xml" }],
      })
    : null;
  const noState = document.querySelector<HTMLInputElement>("#noState")?.checked ?? false;
  navigator.mediaSession.playbackState = noState ? "none" : ctx ? "playing" : "paused";
}

toggle.addEventListener("click", () => void (ctx ? stop() : start()).then(applySong));
document.querySelectorAll<HTMLInputElement>('input[name="song"], #noState').forEach((el) => el.addEventListener("change", applySong));
applySong();

// メディアキーなどからの操作（Spotify と同じく Media Session に登録する）。拡張の操作ボタンの確認用
const songRadios = () => [...document.querySelectorAll<HTMLInputElement>('input[name="song"]')];
function stepSong(dir: 1 | -1): void {
  const list = songRadios();
  const i = list.findIndex((r) => r.checked);
  const next = list[(i + dir + list.length) % list.length]!;
  next.checked = true;
  applySong();
}
navigator.mediaSession.setActionHandler("play", () => void (ctx ? Promise.resolve() : start()).then(applySong));
navigator.mediaSession.setActionHandler("pause", () => void (ctx ? stop() : Promise.resolve()).then(applySong));
navigator.mediaSession.setActionHandler("nexttrack", () => stepSong(1));
navigator.mediaSession.setActionHandler("previoustrack", () => stepSong(-1));
document.querySelectorAll("input").forEach((el) => el.addEventListener("change", apply));

export {};
