/**
 * テープシミュレータの音声グラフ。Web Audio の標準ノードだけで組む。
 *
 *   input ─┬─ 遅延（基準分） ───────────────────────────────────────────── dry ─┬─ output
 *          └─ 録音レベル → (間違えたドルビー: エンコードだけ) → 飽和 → 低域のふくらみ → 高域の落ち方
 *                  → 速度むら（ワウ・フラッター、スクレープ、ピンチローラー、速度の漂い、リール）
 *                  (+ 変調ノイズ) → ヘッドアジマス (+ ヒス) → ドロップアウト
 *                  (+ アンプのノイズ + モーターのノイズ) → (間違えたドルビー: デコードだけ) → 再生レベル ─ wet ─┘
 *
 * ヒスはアジマスの後ろで足す。アジマスで高域が落ちるのは、トラックの幅方向にそろって記録された
 * 信号が打ち消し合うから。ヒス（磁性体の粒子のばらつき）は幅方向にそろっていないので、
 * ヘッドが傾いても読む時刻がずれるだけで、量も音色もほとんど変わらない。
 * ドロップアウト（テープがヘッドから浮く）は粒子 1 つ 1 つの信号も弱めるので、ヒスにもかける。
 *
 * 各段は「そのまま」と「加工」を短いクロスフェードで切り替える。
 * テープの加工は常に行い、出力（OUTPUT）とメーター（METER）は、それぞれ SOURCE（テープを通さない音）か
 * TAPE（テープを通した音）かを別々に選ぶ（3ヘッドデッキのモニターと同じ）。
 */
import {
  BUTTERWORTH_Q_DB,
  hissRms,
  hissTiltDb,
  saturationCoeffs,
  shaperCurve,
  WOW_SAMPLE_RATE,
  wowDelayCurve,
} from "./model";
import { azimuthLatency } from "./azimuth";
import type { AzimuthMessage } from "./azimuth-worklet";
import type { DropoutMessage } from "./dropout-worklet";
import { TYPE_CHARACTER, baseHissDb, withCharacter } from "./character";
import { BIAS_SHELF_HZ, biasEffect, biasOffsetDb, positionOf, withBias } from "./bias";
import { EQ_TAU_SEC, eqMismatch, eqMismatchIir } from "./playback-eq";
import { eqCornerHz, findPreset } from "./presets";
import { scrapeDelayCurve } from "./scrape";
import type { DolbyMessage, DolbyOptions } from "./dolby-worklet";
import { motorNoise } from "./motor";
import { TAPE_REF_PEAK } from "./model";
import {
  DRIFT_SAMPLE_RATE,
  PINCH_HARMONICS,
  PINCH_ROLLER_HZ,
  REEL_HARMONICS,
  SIDE_SEC,
  driftDelayCurve,
  periodicDelayAmplitude,
  reelDelayAmplitudes,
} from "./speed";
import { WOW_BASE_DELAY_SEC, type TapeSettings } from "./settings";

const FADE_SEC = 0.015;
const HISS_LOOP_SEC = 10;
/** 変調ノイズの揺れの帯域（Hz）。信号の周り ±この幅にノイズが広がる */
const MOD_NOISE_BAND_HZ = 2500;
const LOW_CUT_HZ = 25;

const dbToGain = (db: number) => 10 ** (db / 20);

/** 「そのまま」と「加工」を切り替えられる段 */
class Stage {
  readonly output: GainNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;

  constructor(
    private readonly ctx: BaseAudioContext,
    input: AudioNode,
    chainIn: AudioNode,
    chainOut: AudioNode,
  ) {
    this.output = new GainNode(ctx);
    this.dry = new GainNode(ctx, { gain: 1 });
    this.wet = new GainNode(ctx, { gain: 0 });
    input.connect(this.dry).connect(this.output);
    input.connect(chainIn);
    chainOut.connect(this.wet).connect(this.output);
  }

  set(on: boolean): void {
    const t = this.ctx.currentTime;
    this.dry.gain.setTargetAtTime(on ? 0 : 1, t, FADE_SEC / 3);
    this.wet.gain.setTargetAtTime(on ? 1 : 0, t, FADE_SEC / 3);
  }
}

export class TapeEngine {
  readonly output: GainNode;
  /** メーターへ送る音（モニターの SOURCE / TAPE、テープがオフなら出力される音） */
  readonly meter: GainNode;
  private readonly meterSource: GainNode;
  private readonly meterTape: GainNode;

  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly rec: GainNode;
  private readonly play: GainNode;

  private readonly satPre: BiquadFilterNode;
  private readonly satDrive: GainNode;
  private readonly satMakeup: GainNode;
  private readonly satPost: BiquadFilterNode;
  private readonly sat: Stage;

  private readonly bumpPeak: BiquadFilterNode;
  private readonly bump: Stage;

  private readonly hfLowpass: BiquadFilterNode;
  /** バイアスのずれによる高域の感度の変化（0 dB で素通し） */
  private readonly biasShelf: BiquadFilterNode;
  /** 再生イコライザー: 食い違いなし / 高域が上がる（70 µs を 120 µs で再生）/ 下がる（120 µs を 70 µs で再生） */
  private readonly eqPass: GainNode;
  private readonly eqBright: GainNode;
  private readonly eqDull: GainNode;
  private readonly hf: Stage;

  private readonly wowDepth: GainNode;
  private readonly scrapeDepth: GainNode;
  private readonly pinchDepth: GainNode;
  private readonly driftDepth: GainNode;
  /** リールの揺れ（供給側、巻き取り側） */
  private readonly reels: Array<{ osc: OscillatorNode; depth: GainNode }>;
  /** リールの揺れの量（%）。テープの位置に合わせて周期を変えるときに使う */
  private reelPct = 0;
  /** リールの周期を進めるタイマー。dispose() で止める */
  private readonly reelTimer: ReturnType<typeof setInterval>;
  /** 片面のどこから始めたことにするか（0〜1） */
  private readonly reelStart = Math.random() * 0.8;
  private readonly ampNoise: NoiseLayer;
  private readonly motorGain: GainNode;
  private readonly dolbyEnc: AudioWorkletNode | null;
  private readonly dolbyDec: AudioWorkletNode | null;
  private readonly azimuth: AudioWorkletNode | null;
  private readonly dropout: AudioWorkletNode | null;
  /** 変調ノイズの深さ（左右） */
  private readonly modDepth: [GainNode, GainNode];
  /** 銘柄のヒス（実測値） */
  private readonly hiss: NoiseLayer;
  /** 種類ごとに足すヒス（演出） */
  private readonly typeHiss: NoiseLayer;
  /** 飽和の係数の計算結果（計算に少し時間がかかるので、条件が同じなら使い回す） */
  private satCache: { key: string; c: ReturnType<typeof saturationCoeffs> } | null = null;

  /**
   * worklets: AudioWorklet（spct-azimuth、spct-dropout、spct-dolby）を読み込めたか。読み込めなければその段を省く
   */
  constructor(
    private readonly ctx: AudioContext,
    input: AudioNode,
    worklets: { azimuth: boolean; dropout: boolean; dolby: boolean },
  ) {
    const worklet = (name: string, ready: boolean, processorOptions?: unknown): AudioWorkletNode | null => {
      if (!ready) return null;
      try {
        return new AudioWorkletNode(ctx, name, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          channelCount: 2,
          channelCountMode: "explicit",
          channelInterpretation: "speakers",
          processorOptions,
        });
      } catch (e) {
        console.error(`[SPCT] ${name} の段を作れませんでした`, e);
        return null;
      }
    };
    const azimuthReady = worklets.azimuth;
    this.output = new GainNode(ctx);

    // テープを通さない経路（揺れの基準遅延と、アジマスの段の固定の遅れをそろえる）
    const azLatency = azimuthReady ? azimuthLatency(ctx.sampleRate) / ctx.sampleRate : 0;
    const dryDelayTime = WOW_BASE_DELAY_SEC + azLatency;
    const dryDelay = new DelayNode(ctx, { delayTime: dryDelayTime, maxDelayTime: dryDelayTime * 2 });
    this.dry = new GainNode(ctx, { gain: 1 });
    input.connect(dryDelay).connect(this.dry).connect(this.output);

    // 録音レベル
    this.rec = new GainNode(ctx);
    input.connect(this.rec);

    // 間違えたドルビー（エンコードだけ）: 録音のときにかかる。信号の単位はテープの上のレベル
    const dolbyOpts: DolbyOptions = { refPeak: TAPE_REF_PEAK };
    this.dolbyEnc = worklet("spct-dolby", worklets.dolby, dolbyOpts);
    this.dolbyDec = worklet("spct-dolby", worklets.dolby, dolbyOpts);
    const recorded: AudioNode = this.dolbyEnc ? this.rec.connect(this.dolbyEnc) : this.rec;

    // メーターへ送る音の切り替え（3ヘッドデッキのモニター）。SOURCE は録音レベルをかけた直後（ドルビーの前）、
    // TAPE は再生レベルで戻す前。どちらも −10 dBFS（波高値）がドルビーレベルなので、メーターの 0 dB がそのままドルビーレベルになる
    this.meter = new GainNode(ctx);
    this.meterSource = new GainNode(ctx, { gain: 0 });
    this.meterTape = new GainNode(ctx, { gain: 0 });
    this.rec.connect(this.meterSource).connect(this.meter);

    // 飽和: 高域を持ち上げる → 飽和 → 高域を戻す（録音・再生イコライザーの代わり）
    this.satPre = new BiquadFilterNode(ctx, { type: "highshelf" });
    this.satDrive = new GainNode(ctx);
    const shaper = new WaveShaperNode(ctx, { curve: shaperCurve(), oversample: "4x" });
    this.satMakeup = new GainNode(ctx);
    this.satPost = new BiquadFilterNode(ctx, { type: "highshelf" });
    this.satPre.connect(this.satDrive).connect(shaper).connect(this.satMakeup).connect(this.satPost);
    this.sat = new Stage(ctx, recorded, this.satPre, this.satPost);

    // 低域のふくらみ（ヘッドバンプ）と、その下の低域の減衰
    const lowCut = new BiquadFilterNode(ctx, { type: "highpass", frequency: LOW_CUT_HZ, Q: BUTTERWORTH_Q_DB });
    this.bumpPeak = new BiquadFilterNode(ctx, { type: "peaking", Q: 1.2 });
    lowCut.connect(this.bumpPeak);
    this.bump = new Stage(ctx, this.sat.output, lowCut, this.bumpPeak);

    // 高域の落ち方（小信号時の周波数特性）
    this.hfLowpass = new BiquadFilterNode(ctx, { type: "lowpass", Q: BUTTERWORTH_Q_DB });
    this.hf = new Stage(ctx, this.bump.output, this.hfLowpass, this.hfLowpass);

    // ワウ・フラッター: 遅延時間を揺らす
    const delay = new DelayNode(ctx, { delayTime: WOW_BASE_DELAY_SEC, maxDelayTime: WOW_BASE_DELAY_SEC * 2 });
    const curve = wowDelayCurve();
    const wowBuf = new AudioBuffer({ length: curve.length, sampleRate: WOW_SAMPLE_RATE, numberOfChannels: 1 });
    wowBuf.copyToChannel(curve, 0);
    const wowSrc = new AudioBufferSourceNode(ctx, { buffer: wowBuf, loop: true });
    this.wowDepth = new GainNode(ctx, { gain: 0 });
    wowSrc.connect(this.wowDepth).connect(delay.delayTime);
    wowSrc.start();

    // スクレープフラッター: 同じ遅延時間に、数 kHz の速い揺れを足す（左右共通）
    const scrape = scrapeDelayCurve(ctx.sampleRate);
    const scrapeBuf = new AudioBuffer({ length: scrape.length, sampleRate: ctx.sampleRate, numberOfChannels: 1 });
    scrapeBuf.copyToChannel(scrape, 0);
    const scrapeSrc = new AudioBufferSourceNode(ctx, { buffer: scrapeBuf, loop: true });
    this.scrapeDepth = new GainNode(ctx, { gain: 0 });
    scrapeSrc.connect(this.scrapeDepth).connect(delay.delayTime);
    scrapeSrc.start();

    // ピンチローラーの劣化: ローラー 1 回転ごとの規則正しい揺れ（高調波つき）
    const pinchOsc = new OscillatorNode(ctx, { frequency: PINCH_ROLLER_HZ, periodicWave: harmonicWave(ctx, PINCH_HARMONICS) });
    this.pinchDepth = new GainNode(ctx, { gain: 0 });
    pinchOsc.connect(this.pinchDepth).connect(delay.delayTime);
    pinchOsc.start();

    // 速度の漂い: 数秒〜数十秒のゆっくりした揺れ（粗く作って、線形補間で細かくする）
    const drift = upsample(driftDelayCurve(), DRIFT_SAMPLE_RATE, WOW_SAMPLE_RATE);
    const driftBuf = new AudioBuffer({ length: drift.length, sampleRate: WOW_SAMPLE_RATE, numberOfChannels: 1 });
    driftBuf.copyToChannel(drift, 0);
    const driftSrc = new AudioBufferSourceNode(ctx, { buffer: driftBuf, loop: true });
    this.driftDepth = new GainNode(ctx, { gain: 0 });
    driftSrc.connect(this.driftDepth).connect(delay.delayTime);
    driftSrc.start();

    // リールに連動したワウ: 供給側と巻き取り側。周期はテープの位置に合わせて少しずつ変える
    this.reels = [0, 1].map(() => {
      const osc = new OscillatorNode(ctx, { frequency: 0.5, periodicWave: harmonicWave(ctx, REEL_HARMONICS) });
      const depth = new GainNode(ctx, { gain: 0 });
      osc.connect(depth).connect(delay.delayTime);
      osc.start();
      return { osc, depth };
    });
    this.updateReels();
    this.reelTimer = setInterval(() => this.updateReels(), 1000);

    // バイアスのずれ: 高域の感度が変わる（浅いと持ち上がり、深いと落ちる）
    this.biasShelf = new BiquadFilterNode(ctx, { type: "highshelf", frequency: BIAS_SHELF_HZ, gain: 0 });
    this.hf.output.connect(this.biasShelf).connect(delay);

    const tapeSum = new GainNode(ctx);
    delay.connect(tapeSum);

    // 変調ノイズ: 信号に、帯域を絞ったノイズを掛けたものを足す（左右は独立）
    const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    const merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    const modL = new GainNode(ctx, { gain: 0 });
    const modR = new GainNode(ctx, { gain: 0 });
    delay.connect(split);
    split.connect(modL, 0).connect(merge, 0, 0);
    split.connect(modR, 1).connect(merge, 0, 1);
    merge.connect(tapeSum);
    this.modDepth = [new GainNode(ctx, { gain: 0 }), new GainNode(ctx, { gain: 0 })];
    this.modDepth[0].connect(modL.gain);
    this.modDepth[1].connect(modR.gain);
    void this.startModNoise();

    // ヘッドアジマス (+ ヒス) → ドロップアウト → 再生レベルで録音レベルの分を戻す。
    // ヒスはアジマスの影響を受けず、ドロップアウトの影響は受ける（冒頭の説明を参照）
    const noiseSum = new GainNode(ctx);
    this.hiss = new NoiseLayer(ctx, noiseSum);
    this.typeHiss = new NoiseLayer(ctx, noiseSum);
    this.play = new GainNode(ctx);
    this.dropout = worklet("spct-dropout", worklets.dropout);
    this.azimuth = worklet("spct-azimuth", azimuthReady);
    (this.azimuth ? tapeSum.connect(this.azimuth) : tapeSum).connect(noiseSum);

    // 再生アンプのノイズとモーターのノイズ: テープと関係なく、ヘッドの後ろで入る（ドロップアウトの影響を受けない）
    const deckSum = new GainNode(ctx);
    const fromHead: AudioNode = this.dropout ? noiseSum.connect(this.dropout) : noiseSum;

    // 再生イコライザーの食い違い（テープの上のヒスやドロップアウトも一緒に変わる）。係数は作った後に変えられないので、
    // 2 通りのフィルターを並べておき、切り替える
    const eqIir = (tauRec: number, tauPlay: number) => new IIRFilterNode(ctx, eqMismatchIir(tauRec, tauPlay, ctx.sampleRate));
    this.eqPass = new GainNode(ctx, { gain: 1 });
    this.eqBright = new GainNode(ctx, { gain: 0 });
    this.eqDull = new GainNode(ctx, { gain: 0 });
    fromHead.connect(this.eqPass).connect(deckSum);
    fromHead.connect(eqIir(EQ_TAU_SEC.II, EQ_TAU_SEC.I)).connect(this.eqBright).connect(deckSum);
    fromHead.connect(eqIir(EQ_TAU_SEC.I, EQ_TAU_SEC.II)).connect(this.eqDull).connect(deckSum);
    this.ampNoise = new NoiseLayer(ctx, deckSum);
    this.ampNoise.update({ key: "amp", rmsDb: 0, lowCutHz: 20, tiltDb: 0, tiltHz: 3000, lowpassHz: 20000 });
    const motor = motorNoise(ctx.sampleRate);
    const motorBuf = new AudioBuffer({ length: motor.length, sampleRate: ctx.sampleRate, numberOfChannels: 1 });
    motorBuf.copyToChannel(motor, 0);
    const motorSrc = new AudioBufferSourceNode(ctx, { buffer: motorBuf, loop: true });
    // モーターの音は左右にほぼ同じに入る
    this.motorGain = new GainNode(ctx, { gain: 0, channelCount: 2, channelCountMode: "explicit", channelInterpretation: "speakers" });
    motorSrc.connect(this.motorGain).connect(deckSum);
    motorSrc.start();

    // 間違えたドルビー（デコードだけ）: 再生のときにかかる。ヒスやアンプのノイズも下がる
    const fromTape = this.dolbyDec ? deckSum.connect(this.dolbyDec) : deckSum;
    fromTape.connect(this.play);
    fromTape.connect(this.meterTape).connect(this.meter);

    this.wet = new GainNode(ctx, { gain: 0 });
    this.play.connect(this.wet).connect(this.output);
  }

  /** 後始まり。リールのタイマーを止める（窓側の stop() から呼ぶ） */
  dispose(): void {
    clearInterval(this.reelTimer);
  }

  apply(s: TapeSettings): void {
    const t = this.ctx.currentTime;
    const ramp = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, FADE_SEC / 3);
    const measured = findPreset(s.presetId);
    // 種類ごとのキャラクター（演出）を強調の度合いに応じて上乗せした特性
    // バイアスのずれ（ポジションの選び間違いとつまみの分）を、さらに上乗せする
    const bias = biasOffsetDb(measured.type, s.tapePosition, s.biasDb);
    const tape = withBias(withCharacter(measured, s.typeCharacter), bias);
    ramp(this.biasShelf.gain, biasEffect(bias).hfShelfDb);
    // 再生のポジションが録音と違うときの、再生イコライザーの食い違い
    const mm = eqMismatch(positionOf(measured.type, s.tapePosition), s.playPosition);
    ramp(this.eqPass.gain, mm ? 0 : 1);
    ramp(this.eqBright.gain, mm && mm.tauPlay > mm.tauRec ? 1 : 0);
    ramp(this.eqDull.gain, mm && mm.tauPlay < mm.tauRec ? 1 : 0);

    // OUTPUT: enabled が TAPE（テープを通した音）、そうでなければ SOURCE
    ramp(this.dry.gain, s.enabled ? 0 : 1);
    ramp(this.wet.gain, s.enabled ? 1 : 0);
    // METER: 出力とは別に選ぶ
    this.meterSource.gain.setValueAtTime(s.meterSource === "source" ? 1 : 0, t);
    this.meterTape.gain.setValueAtTime(s.meterSource === "tape" ? 1 : 0, t);

    const rec = dbToGain(s.recLevelDb);
    ramp(this.rec.gain, rec);
    ramp(this.play.gain, 1 / rec);

    const satKey = `${tape.id}|${tape.mol400Db}|${tape.sol10kDb}|${this.ctx.sampleRate}`;
    if (this.satCache?.key !== satKey) this.satCache = { key: satKey, c: saturationCoeffs(tape, this.ctx.sampleRate) };
    const c = this.satCache.c;
    for (const [f, g] of [
      [this.satPre, c.hfEmphasisDb],
      [this.satPost, -c.hfEmphasisDb],
    ] as const) {
      ramp(f.frequency, c.hfEmphasisHz);
      ramp(f.gain, g);
    }
    ramp(this.satDrive.gain, c.drive);
    ramp(this.satMakeup.gain, c.makeup);
    this.sat.set(s.saturation);

    ramp(this.bumpPeak.frequency, tape.bumpHz);
    ramp(this.bumpPeak.gain, tape.bumpDb);
    this.bump.set(s.headBump);

    ramp(this.hfLowpass.frequency, Math.min(tape.hfCutoffHz, this.ctx.sampleRate * 0.45));
    this.hf.set(s.hfLoss);

    ramp(this.wowDepth.gain, s.wowFlutter ? s.wowFlutterPct / 100 : 0);
    ramp(this.scrapeDepth.gain, s.scrapeFlutter ? s.scrapeFlutterPct / 100 : 0);
    ramp(
      this.pinchDepth.gain,
      s.pinchRoller ? periodicDelayAmplitude(s.pinchRollerPct, PINCH_ROLLER_HZ, PINCH_HARMONICS) : 0,
    );
    ramp(this.driftDepth.gain, s.speedDrift ? s.speedDriftPct / 100 : 0);
    this.reelPct = s.reelWow ? s.reelWowPct : 0;
    this.updateReels();

    const az: AzimuthMessage =
      s.azimuth ? { arcmin: s.azimuthArcmin, wanderArcmin: s.azimuthWanderArcmin } : { arcmin: 0, wanderArcmin: 0 };
    this.azimuth?.port.postMessage(az);

    const mod = s.modNoise ? dbToGain(s.modNoiseDb + tape.modNoiseOffsetDb) : 0;
    for (const g of this.modDepth) ramp(g.gain, mod);

    const dropout: DropoutMessage =
      s.dropout ? { perMinute: s.dropoutPerMinute, maxSpacingUm: s.dropoutMaxUm } : { perMinute: 0, maxSpacingUm: 0 };
    this.dropout?.port.postMessage(dropout);

    // ヒスはテープの上の大きさで決まり、録音レベルとは関係ない。再生レベルで録音レベルの分を戻すので、
    // 録音レベルを下げると曲に対してヒスが大きく、上げると小さく聞こえる
    const hissOn = s.hiss;
    const trim = dbToGain(s.hissTrimDb);
    // 銘柄のヒスは実測値のまま（スペクトルも演出前の特性で作る）
    this.hiss.update({
      key: measured.id,
      rmsDb: measured.noiseDb,
      lowCutHz: 80,
      tiltDb: hissTiltDb(measured),
      tiltHz: eqCornerHz(measured.type),
      lowpassHz: measured.hfCutoffHz,
    });
    ramp(this.hiss.gain.gain, hissOn ? trim : 0);
    // 種類ごとのヒスは強調 100% の量で作り、強調の度合いで振幅を変える
    const tc = TYPE_CHARACTER[measured.type];
    this.typeHiss.update({
      key: measured.type,
      rmsDb: tc.baseHissDb,
      lowCutHz: tc.baseHissLowCutHz,
      tiltDb: tc.baseHissTiltDb,
      tiltHz: tc.baseHissTiltHz,
      lowpassHz: tc.hfCutoffHz,
    });
    const typeAmp = Number.isFinite(baseHissDb(measured.type, s.typeCharacter)) ? Math.min(1, Math.max(0, s.typeCharacter)) : 0;
    ramp(this.typeHiss.gain.gain, hissOn ? trim * typeAmp : 0);

    // デッキのノイズ（再生側で入るので、ヒスと同じく録音レベルとは関係ない）
    ramp(this.ampNoise.gain.gain, s.ampNoise ? dbToGain(s.ampNoiseDb) : 0);
    ramp(this.motorGain.gain, s.motorNoise ? hissRms(s.motorNoiseDb) : 0);

    const dolby = s.dolbyMode;
    const enc: DolbyMessage = { mode: dolby === "encodeOnly" ? "encodeOnly" : "off" };
    const dec: DolbyMessage = { mode: dolby === "decodeOnly" ? "decodeOnly" : "off" };
    this.dolbyEnc?.port.postMessage(enc);
    this.dolbyDec?.port.postMessage(dec);
  }

  /** 片面の中のテープの位置（0〜1）。再生を始めてからの時間で進め、片面の終わりで始めに戻る */
  get reelPosition(): number {
    return (this.reelStart + this.ctx.currentTime / SIDE_SEC) % 1;
  }

  /** リールの回転の周期と揺れの大きさを、テープの位置に合わせる */
  private updateReels(): void {
    const r = reelDelayAmplitudes(this.reelPct, this.reelPosition);
    const t = this.ctx.currentTime;
    const [supply, takeUp] = this.reels as [(typeof this.reels)[0], (typeof this.reels)[0]];
    supply.osc.frequency.setTargetAtTime(r.supplyHz, t, 0.3);
    takeUp.osc.frequency.setTargetAtTime(r.takeUpHz, t, 0.3);
    supply.depth.gain.setTargetAtTime(r.supply, t, FADE_SEC / 3);
    takeUp.depth.gain.setTargetAtTime(r.takeUp, t, FADE_SEC / 3);
  }

  /** 変調ノイズの元になるノイズ（実効値 1、左右独立）を作って流し始める */
  private async startModNoise(): Promise<void> {
    try {
      const buf = await renderModNoise(this.ctx.sampleRate);
      if (this.ctx.state === "closed") return;
      const src = new AudioBufferSourceNode(this.ctx, { buffer: buf, loop: true });
      const split = new ChannelSplitterNode(this.ctx, { numberOfOutputs: 2 });
      src.connect(split);
      split.connect(this.modDepth[0], 0);
      split.connect(this.modDepth[1], 1);
      src.start();
    } catch (e) {
      console.warn("[SPCT] 変調ノイズを作れませんでした", e);
    }
  }

}

/** ヒスノイズの作り方 */
interface NoiseSpec {
  /** 作り直すかどうかの判定に使う */
  key: string;
  /** 無補正の実効値（ドルビーレベルの正弦波の実効値に対する dB） */
  rmsDb: number;
  lowCutHz: number;
  /** 高域の持ち上げ（dB）と転換周波数 */
  tiltDb: number;
  tiltHz: number;
  /** 高域の限界 */
  lowpassHz: number;
}

/** 繰り返し再生するヒスノイズの層。作り方が変わったときだけ作り直す */
class NoiseLayer {
  readonly gain: GainNode;
  private source: AudioBufferSourceNode | null = null;
  /** 古い作成結果で上書きしないための番号 */
  private token = 0;
  private key = "";

  constructor(
    private readonly ctx: AudioContext,
    dest: AudioNode,
  ) {
    this.gain = new GainNode(ctx, { gain: 0 });
    this.gain.connect(dest);
  }

  update(spec: NoiseSpec): void {
    const key = `${spec.key}@${this.ctx.sampleRate}`;
    if (key === this.key) return;
    this.key = key;
    const token = ++this.token;
    renderHiss(spec, this.ctx.sampleRate)
      .then((buf) => {
        if (token !== this.token || this.ctx.state === "closed") return;
        const src = new AudioBufferSourceNode(this.ctx, { buffer: buf, loop: true });
        src.connect(this.gain);
        src.start();
        this.source?.stop(this.ctx.currentTime + FADE_SEC);
        this.source = src;
      })
      .catch((e: unknown) => {
        console.warn("[SPCT] ヒスノイズを作れませんでした", e);
        this.key = "";
      });
  }
}

/**
 * 左右で独立したヒスノイズを作る。白色雑音に、高域の持ち上がり（再生イコライザーなど）と
 * テープの高域の限界を付け、無補正の実効値を指定の量（ドルビーレベル比）に合わせる。
 */
async function renderHiss(spec: NoiseSpec, sampleRate: number): Promise<AudioBuffer> {
  const length = Math.round(HISS_LOOP_SEC * sampleRate);
  const off = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate });
  const white = off.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = white.getChannelData(ch);
    for (let i = 0; i < length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = new AudioBufferSourceNode(off, { buffer: white });
  const hp = new BiquadFilterNode(off, { type: "highpass", frequency: spec.lowCutHz, Q: BUTTERWORTH_Q_DB });
  const tilt = new BiquadFilterNode(off, { type: "highshelf", frequency: spec.tiltHz, gain: spec.tiltDb });
  const lp = new BiquadFilterNode(off, { type: "lowpass", frequency: Math.min(spec.lowpassHz, sampleRate * 0.45), Q: BUTTERWORTH_Q_DB });
  src.connect(hp).connect(tilt).connect(lp).connect(off.destination);
  src.start();
  const out = await off.startRendering();

  // フィルターの立ち上がりを避けて実効値を測り、目標に合わせる
  const skip = Math.round(0.1 * sampleRate);
  let sum = 0;
  let n = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = out.getChannelData(ch);
    for (let i = skip; i < length; i++) sum += d[i]! * d[i]!;
    n += length - skip;
  }
  const k = hissRms(spec.rmsDb) / Math.sqrt(sum / n);
  for (let ch = 0; ch < 2; ch++) {
    const d = out.getChannelData(ch);
    for (let i = 0; i < length; i++) d[i]! *= k;
    // 先頭のフィルターの立ち上がり部分は、落ち着いた後の部分で置き換える
    d.copyWithin(0, skip, skip * 2);
  }
  return out;
}

/** 変調ノイズ用のノイズ。低域ほど強い帯域制限ノイズで、左右それぞれ実効値 1 に正規化する */
async function renderModNoise(sampleRate: number): Promise<AudioBuffer> {
  const length = Math.round(HISS_LOOP_SEC * sampleRate);
  const off = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate });
  const white = off.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = white.getChannelData(ch);
    for (let i = 0; i < length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = new AudioBufferSourceNode(off, { buffer: white });
  const hp = new BiquadFilterNode(off, { type: "highpass", frequency: 20, Q: BUTTERWORTH_Q_DB });
  const lp1 = new BiquadFilterNode(off, { type: "lowpass", frequency: MOD_NOISE_BAND_HZ / 4, Q: BUTTERWORTH_Q_DB });
  const lp2 = new BiquadFilterNode(off, { type: "lowpass", frequency: MOD_NOISE_BAND_HZ, Q: BUTTERWORTH_Q_DB });
  // 低域寄りの成分と、帯域いっぱいの成分を混ぜる
  const mixLow = new GainNode(off, { gain: 1 });
  const mixWide = new GainNode(off, { gain: 0.5 });
  src.connect(hp);
  hp.connect(lp1).connect(mixLow).connect(off.destination);
  hp.connect(lp2).connect(mixWide).connect(off.destination);
  src.start();
  const out = await off.startRendering();
  const skip = Math.round(0.1 * sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = out.getChannelData(ch);
    d.copyWithin(0, skip, skip * 2);
    let sum = 0;
    for (let i = 0; i < length; i++) sum += d[i]! * d[i]!;
    const k = 1 / Math.sqrt(sum / length);
    for (let i = 0; i < length; i++) d[i]! *= k;
  }
  return out;
}

/** 正弦波の高調波だけの周期波形（振幅は正規化しない） */
function harmonicWave(ctx: BaseAudioContext, harmonics: readonly number[]): PeriodicWave {
  const real = new Float32Array(harmonics.length + 1);
  const imag = new Float32Array(harmonics.length + 1);
  harmonics.forEach((a, i) => (imag[i + 1] = a));
  return new PeriodicWave(ctx, { real, imag, disableNormalization: true });
}

/** 線形補間でサンプルレートを上げる（繰り返して使う波形なので、最後は最初へつなぐ） */
function upsample(x: Float32Array, from: number, to: number): Float32Array<ArrayBuffer> {
  const n = Math.round((x.length * to) / from);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i * from) / to;
    const k = Math.floor(p);
    const f = p - k;
    out[i] = x[k % x.length]! * (1 - f) + x[(k + 1) % x.length]! * f;
  }
  return out;
}
