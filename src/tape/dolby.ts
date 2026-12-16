/**
 * 「間違えたドルビー」（純粋な計算。AudioWorklet と単体テストで共用する）。
 *
 * ドルビーB の一般的な振る舞いを真似た近似で、本物の回路ではない。
 * 録音時は小さい音の高域を最大 10 dB 持ち上げ（エンコード）、再生時に同じだけ下げて（デコード）ヒスを減らす。
 * 片方だけかかると、高域の量が音の大きさで変わる「変なコンプ」になる。
 *   - encodeOnly: ドルビーで録ったテープを、ドルビーを切って再生（派手でシャリシャリ、小さい音ほど高域が出る）
 *   - decodeOnly: ドルビーなしで録ったテープを、ドルビーを入れて再生（こもる、小さい音ほど高域が沈む。ヒスも減る）
 */

export type DolbyMode = "off" | "encodeOnly" | "decodeOnly";

/** 高域を分ける周波数（Hz）。ここより上を持ち上げ/下げる */
export const DOLBY_SPLIT_HZ = 1500;
/** 最大の持ち上げ量（dB） */
export const DOLBY_MAX_DB = 10;
/** 高域の大きさの追従（秒）。戻りを遅めにして、高域の「息つき」が聞こえるようにする */
export const DOLBY_ATTACK_SEC = 0.002;
export const DOLBY_RELEASE_SEC = 0.08;
/** 切り替えをなめらかにする時間（秒） */
const BLEND_SEC = 0.05;

/**
 * 高域の大きさ（dB、ドルビーレベル比）に対する持ち上げ量（dB）。
 * ドルビーレベルでは 0、−40 dB 以下で最大。その間は直線で近似する。
 */
export function dolbyBoostDb(levelDb: number): number {
  return Math.min(DOLBY_MAX_DB, Math.max(0, -levelDb / 4));
}

/** 1 チャンネル分の処理 */
export class DolbyChannel {
  private lp = 0;
  private env = 0;
  private blend = 0;
  private readonly aLp: number;
  private readonly aAtt: number;
  private readonly aRel: number;
  private readonly aBlend: number;

  constructor(
    sampleRate: number,
    /** ドルビーレベルの正弦波の波高値（この段の信号の単位で） */
    private readonly refPeak: number,
  ) {
    this.aLp = 1 - Math.exp((-2 * Math.PI * DOLBY_SPLIT_HZ) / sampleRate);
    this.aAtt = 1 - Math.exp(-1 / (DOLBY_ATTACK_SEC * sampleRate));
    this.aRel = 1 - Math.exp(-1 / (DOLBY_RELEASE_SEC * sampleRate));
    this.aBlend = 1 - Math.exp(-1 / (BLEND_SEC * sampleRate));
  }

  /** input を処理して output に書く（同じ配列でもよい）。mode が off なら（なめらかに）そのまま */
  process(input: ArrayLike<number> | null, output: Float32Array | Float64Array, mode: DolbyMode): void {
    const sign = mode === "encodeOnly" ? 1 : mode === "decodeOnly" ? -1 : 0;
    const target = sign === 0 ? 0 : 1;
    const dir = sign === 0 ? (this.lastSign ?? 0) : sign;
    for (let i = 0; i < output.length; i++) {
      const x = input ? input[i]! : 0;
      this.lp += (x - this.lp) * this.aLp;
      const hp = x - this.lp;
      const a = Math.abs(hp);
      this.env += (a - this.env) * (a > this.env ? this.aAtt : this.aRel);
      this.blend += (target - this.blend) * this.aBlend;
      if (this.blend < 1e-4 && target === 0) {
        output[i] = x;
        continue;
      }
      const levelDb = 20 * Math.log10(Math.max(this.env, 1e-9) / this.refPeak);
      const g = 10 ** ((dir * dolbyBoostDb(levelDb) * this.blend) / 20);
      output[i] = x + (g - 1) * hp;
    }
    if (sign !== 0) this.lastSign = sign;
  }

  /** オフに切り替えたとき、元の向きのままなめらかに戻すために覚えておく */
  private lastSign: number | null = null;
}
