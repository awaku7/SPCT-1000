/**
 * FL管風メーターの描画。
 * 静止部分と点灯セグメントは大きさが変わったときだけ別の Canvas に描き、
 * 毎フレームは画像の合成だけを行う（shadowBlur は事前描画でだけ使う）。
 */
import { COLORS, FONT_STACK, LAYOUT, MAX_DPR, THRESHOLDS_DB } from "./meter-config";
import { isRedSegment } from "./meter-logic";

const { width: W, height: H, segX0: X0, segPitch: PITCH, segW: SW, segH: SH, rowYL: YL, rowYR: YR, glowPad: PAD } = LAYOUT;

/** 目盛りの数字（マイナスは U+2212） */
function scaleLabel(t: number): string {
  return t > 0 ? `+${t}` : t < 0 ? `−${-t}` : "0";
}

export class MeterRenderer {
  private readonly g: CanvasRenderingContext2D;
  private k = 0;
  private base: HTMLCanvasElement | null = null;
  private lit: [HTMLCanvasElement, HTMLCanvasElement] | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext("2d")!;
  }

  private layer(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement("canvas");
    c.width = Math.ceil(w * this.k);
    c.height = Math.ceil(h * this.k);
    const x = c.getContext("2d")!;
    x.scale(this.k, this.k);
    return [c, x];
  }

  /** 細い縦線の網目 */
  private static mesh(x: CanvasRenderingContext2D, X: number, Y: number): void {
    x.fillStyle = "rgba(0,0,0,.2)";
    for (let i = 1.6; i < SW; i += 1.6) x.fillRect(X + i, Y, 0.45, SH);
  }

  /** 表示の大きさに合わせて静止部分と点灯セグメントを描き直す */
  build(): void {
    // 窓の大きさに合わせて筐体ごと拡大縮小（CSS の zoom）するので、画面上の実寸で解像度を決める
    const cssW = this.canvas.getBoundingClientRect().width;
    this.k = (cssW * Math.min(window.devicePixelRatio || 1, MAX_DPR)) / W;
    if (!this.k) return;
    this.canvas.width = Math.round(W * this.k);
    this.canvas.height = Math.round(H * this.k);
    const k = this.k;

    // 背景は FL 管の領域（HTML）の色を透かす。点灯したセグメントのにじみが周りの表示に重なってもよいように
    const [base, x] = this.layer(W, H);

    const text = (s: string, X: number, Y: number, size: number, col: string, align: CanvasTextAlign = "center", alpha = 0.85, maxW = 200) => {
      x.globalAlpha = alpha;
      x.font = `600 ${size}px ${FONT_STACK}`;
      x.textAlign = align;
      x.textBaseline = "middle";
      x.fillStyle = col;
      x.shadowColor = col;
      x.shadowBlur = 3 * k;
      x.fillText(s, X, Y, maxW);
      x.shadowBlur = 0;
      x.globalAlpha = 1;
    };

    // 常時点灯の表示
    text("PEAK LEVEL", X0, LAYOUT.labelY, 11.5, COLORS.blue, "left", 0.75);
    text("dB", X0 + PITCH * THRESHOLDS_DB.length - 3, LAYOUT.labelY, 11.5, COLORS.blue, "right", 0.75);
    text("L", 20, YL + SH / 2, 17, COLORS.blue);
    text("R", 20, YR + SH / 2, 17, COLORS.blue);

    // 消灯中のセグメントと目盛りの数字
    THRESHOLDS_DB.forEach((t, i) => {
      const X = X0 + i * PITCH;
      const c = isRedSegment(i) ? COLORS.red : COLORS.blue;
      for (const Y of [YL, YR]) {
        x.globalAlpha = COLORS.unlitAlpha;
        x.fillStyle = c;
        x.fillRect(X, Y, SW, SH);
        x.globalAlpha = 1;
        MeterRenderer.mesh(x, X, Y);
      }
      text(scaleLabel(t), X + SW / 2, LAYOUT.scaleY, t === 0 ? LAYOUT.scaleZeroSize : LAYOUT.scaleSize, c, "center", 0.85, 31);
    });

    // −3 と 0 の間の小さなひし形（独自の飾り）
    const firstRed = THRESHOLDS_DB.findIndex((_, i) => isRedSegment(i));
    const mx = X0 + firstRed * PITCH - 1.5;
    const my = LAYOUT.scaleY;
    x.fillStyle = COLORS.blue;
    x.globalAlpha = 0.8;
    x.beginPath();
    x.moveTo(mx, my - 4);
    x.lineTo(mx + 3, my);
    x.lineTo(mx, my + 4);
    x.lineTo(mx - 3, my);
    x.fill();
    x.globalAlpha = 1;
    this.base = base;

    // 点灯セグメント（にじみ、中央がわずかに明るい階調、網目）
    const litSprite = (c: string): HTMLCanvasElement => {
      const [s, y] = this.layer(SW + PAD * 2, SH + PAD * 2);
      y.fillStyle = c;
      y.shadowColor = c;
      y.shadowBlur = 6 * k;
      y.fillRect(PAD, PAD, SW, SH);
      y.shadowBlur = 0;
      const q = y.createLinearGradient(0, PAD, 0, PAD + SH);
      q.addColorStop(0, "rgba(255,255,255,.12)");
      q.addColorStop(0.5, "rgba(255,255,255,.32)");
      q.addColorStop(1, "rgba(255,255,255,.08)");
      y.fillStyle = q;
      y.fillRect(PAD, PAD, SW, SH);
      MeterRenderer.mesh(y, PAD, PAD);
      return s;
    };
    this.lit = [litSprite(COLORS.blue), litSprite(COLORS.red)];
  }

  /** glows[ch][segment] は各セグメントの明るさ（0〜1） */
  draw(glows: readonly (readonly number[])[]): void {
    const g = this.g;
    if (!this.base || !this.lit) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    // 背景を透かしているので、前のフレームを消してから重ねる
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.base, 0, 0);
    g.scale(this.k, this.k);
    glows.forEach((glow, n) => {
      const Y = n ? YR : YL;
      glow.forEach((a, i) => {
        if (a < 0.02) return;
        g.globalAlpha = a;
        g.drawImage(this.lit![isRedSegment(i) ? 1 : 0], X0 + i * PITCH - PAD, Y - PAD, SW + PAD * 2, SH + PAD * 2);
      });
    });
    g.globalAlpha = 1;
  }
}
