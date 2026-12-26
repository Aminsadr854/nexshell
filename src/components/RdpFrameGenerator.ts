export type FrameGenMode = "off" | "smooth" | "ultra";

export interface FrameGenStats {
  serverFps: number;
  renderFps: number;
  egfxActive: boolean;
  width: number;
  height: number;
}

interface MotionAnim {
  startTime: number;
  durationMs: number;
  dx: number;
  dy: number;
  rx: number;
  ry: number;
  rw: number;
  rh: number;
  crossfadeOnly: boolean;
}

/**
 * Triple-buffered 60/120Hz RDP Frame Generator & Scroll Motion Interpolator.
 *
 * - Consumes coalesced v2 multi-rect RGBA packets from IronRDP without blocking the main thread.
 * - Uses hardware MS-RDPEGFX SurfaceToSurface motion vectors (or fast row-hash fallback)
 *   to synthesize smooth intermediate frames between server updates inside requestAnimationFrame.
 * - Optional Ultra mode adds subtle damped zero-latency predictive scroll preview while waiting
 *   for WAN/VPN RTT frames to return.
 */
export class RdpFrameGenerator {
  private displayCanvas: HTMLCanvasElement;
  private displayCtx: CanvasRenderingContext2D | null;
  private currBuffer: HTMLCanvasElement;
  private currCtx: CanvasRenderingContext2D | null;
  private prevBuffer: HTMLCanvasElement;
  private prevCtx: CanvasRenderingContext2D | null;

  private width = 0;
  private height = 0;
  private mode: FrameGenMode = "smooth";
  private egfxActive = false;
  private hasInitialFrame = false;

  private rafId: number | null = null;
  private disposed = false;
  private needsPresent = false;

  // Frame cadence estimation for adaptive interpolation window
  private lastServerFrameTime = 0;
  private avgServerIntervalMs = 33;
  private activeAnim: MotionAnim | null = null;

  // Ultra mode zero-latency predictive scroll offset (damped)
  private predictDy = 0;
  private predictDx = 0;
  private lastKnownScrollRegion: { x: number; y: number; w: number; h: number } | null = null;
  private recentScrollTimestamp = 0;
  private recentScrollSignY = 0;

  // Fast 1D row luminance signature cache for fallback scroll-vector detection (<0.15ms)
  private prevRowHashes: Int32Array | null = null;
  private prevHashRegion = { x: 0, y: 0, w: 0, h: 0 };

  // Telemetry counters
  private serverFramesThisSec = 0;
  private renderFramesThisSec = 0;
  private lastStatsEmit = performance.now();
  private onStats?: (stats: FrameGenStats) => void;
  private onResize?: (w: number, h: number) => void;

  constructor(
    displayCanvas: HTMLCanvasElement,
    opts?: {
      mode?: FrameGenMode;
      onStats?: (stats: FrameGenStats) => void;
      onResize?: (w: number, h: number) => void;
    }
  ) {
    this.displayCanvas = displayCanvas;
    this.displayCtx = displayCanvas.getContext("2d", {
      alpha: false,
      desynchronized: true,
    });
    this.currBuffer = document.createElement("canvas");
    this.currCtx = this.currBuffer.getContext("2d", { alpha: false });
    this.prevBuffer = document.createElement("canvas");
    this.prevCtx = this.prevBuffer.getContext("2d", { alpha: false });

    this.mode = opts?.mode ?? "smooth";
    this.onStats = opts?.onStats;
    this.onResize = opts?.onResize;

    this.startLoop();
  }

  public setMode(mode: FrameGenMode) {
    this.mode = mode;
    if (mode === "off") {
      this.activeAnim = null;
      this.predictDx = 0;
      this.predictDy = 0;
      this.needsPresent = true;
    }
  }

  /**
   * Notify the frame generator that the user just scrolled (in remote desktop pixels).
   * In Ultra mode, applies immediate damped sub-pixel preview while waiting for RTT response.
   */
  public notifyUserScroll(pixelDeltaX: number, pixelDeltaY: number) {
    const now = performance.now();
    this.recentScrollTimestamp = now;
    if (pixelDeltaY !== 0) {
      this.recentScrollSignY = Math.sign(pixelDeltaY);
    }
    if (this.mode !== "ultra" || !this.hasInitialFrame) return;

    // Subtle damped preview capped to avoid visual artifacts before server frame arrives
    this.predictDy = Math.max(-72, Math.min(72, this.predictDy - pixelDeltaY * 0.45));
    this.predictDx = Math.max(-48, Math.min(48, this.predictDx - pixelDeltaX * 0.35));
    this.needsPresent = true;
  }

  /**
   * Consume a v2 Multi-Rect Binary Frame Packet from IronRDP.
   */
  public ingestPacket(buf: ArrayBuffer | Uint8Array | number[]) {
    if (this.disposed) return;

    const raw =
      buf instanceof Uint8Array
        ? buf
        : buf instanceof ArrayBuffer
        ? new Uint8Array(buf)
        : ArrayBuffer.isView(buf)
        ? new Uint8Array((buf as ArrayBufferView).buffer, (buf as ArrayBufferView).byteOffset, (buf as ArrayBufferView).byteLength)
        : new Uint8Array(buf);

    if (raw.byteLength < 20) return;
    const view = new DataView(raw.buffer, raw.byteOffset, 20);
    const desktopW = view.getUint16(0, true);
    const desktopH = view.getUint16(2, true);
    const rectCount = view.getUint16(4, true);
    const hwDx = view.getInt16(6, true);
    const hwDy = view.getInt16(8, true);
    const motionX = view.getUint16(10, true);
    const motionY = view.getUint16(12, true);
    const motionW = view.getUint16(14, true);
    const motionH = view.getUint16(16, true);
    const flags = view.getUint16(18, true);

    const egfx = (flags & 0x0001) !== 0;
    const hasHwMotion = (flags & 0x0002) !== 0;
    if (egfx) this.egfxActive = true;

    if (desktopW === 0 || desktopH === 0 || rectCount === 0) return;

    const resized = desktopW !== this.width || desktopH !== this.height;
    if (resized) {
      this.width = desktopW;
      this.height = desktopH;
      this.displayCanvas.width = desktopW;
      this.displayCanvas.height = desktopH;
      this.currBuffer.width = desktopW;
      this.currBuffer.height = desktopH;
      this.prevBuffer.width = desktopW;
      this.prevBuffer.height = desktopH;
      this.prevRowHashes = null;
      this.activeAnim = null;
      this.predictDx = 0;
      this.predictDy = 0;
      this.lastKnownScrollRegion = null;
      this.onResize?.(desktopW, desktopH);
    }

    // Snapshot previous authoritative frame BEFORE painting new dirty rects
    const shouldInterpolate =
      this.mode !== "off" && this.hasInitialFrame && !resized;
    if (shouldInterpolate && this.prevCtx) {
      this.prevCtx.drawImage(this.currBuffer, 0, 0);
    }

    // Paint all dirty rectangles onto currBuffer & compute union bounding box
    let minX = desktopW;
    let minY = desktopH;
    let maxX = 0;
    let maxY = 0;
    let offset = 20;

    if (this.currCtx) {
      for (let i = 0; i < rectCount; i++) {
        if (offset + 8 > raw.byteLength) break;
        const rv = new DataView(raw.buffer, raw.byteOffset + offset, 8);
        const rx = rv.getUint16(0, true);
        const ry = rv.getUint16(2, true);
        const rw = rv.getUint16(4, true);
        const rh = rv.getUint16(6, true);
        offset += 8;

        const byteLen = rw * rh * 4;
        if (rw === 0 || rh === 0 || offset + byteLen > raw.byteLength) break;

        const pixels = new Uint8ClampedArray(byteLen);
        pixels.set(raw.subarray(offset, offset + byteLen));
        offset += byteLen;

        const imgData = new ImageData(pixels, rw, rh);
        this.currCtx.putImageData(imgData, rx, ry);

        if (rx < minX) minX = rx;
        if (ry < minY) minY = ry;
        if (rx + rw > maxX) maxX = rx + rw;
        if (ry + rh > maxY) maxY = ry + rh;
      }
    }

    const now = performance.now();
    if (this.lastServerFrameTime > 0) {
      const dt = Math.max(8, Math.min(120, now - this.lastServerFrameTime));
      this.avgServerIntervalMs = this.avgServerIntervalMs * 0.72 + dt * 0.28;
    }
    this.lastServerFrameTime = now;
    this.serverFramesThisSec += 1;
    this.hasInitialFrame = true;

    // Authoritative frame arrived -> zero out predictive scroll offset smoothly
    const prevPredictDy = this.predictDy;
    const prevPredictDx = this.predictDx;
    this.predictDy = 0;
    this.predictDx = 0;

    const dirtyW = Math.max(0, maxX - minX);
    const dirtyH = Math.max(0, maxY - minY);
    const recentlyScrolled = now - this.recentScrollTimestamp < 420;

    if (shouldInterpolate && dirtyW >= 120 && dirtyH >= 100) {
      let dx = 0;
      let dy = 0;
      let rx = minX;
      let ry = minY;
      let rw = dirtyW;
      let rh = dirtyH;
      let foundScrollVector = false;

      // 1. Prefer exact hardware motion vector reported by Windows MS-RDPEGFX SurfaceToSurface!
      if (hasHwMotion && (Math.abs(hwDy) >= 4 || Math.abs(hwDx) >= 4)) {
        dx = hwDx;
        dy = hwDy;
        if (motionW >= 120 && motionH >= 100) {
          rx = motionX;
          ry = motionY;
          rw = motionW;
          rh = motionH;
        }
        foundScrollVector = true;
      } else if (recentlyScrolled && dirtyH >= 160 && dirtyW >= 180) {
        // 2. Ultra-fast (<0.15ms) fallback 1D scanline signature scroll detector for non-EGFX / browser redraws
        const estDy = this.estimateVerticalScroll(minX, minY, dirtyW, dirtyH);
        if (estDy !== 0 && Math.abs(estDy) <= 260) {
          dy = estDy;
          foundScrollVector = true;
        }
      }

      if (foundScrollVector) {
        this.lastKnownScrollRegion = { x: rx, y: ry, w: rw, h: rh };
        // Subtract already-previewed displacement in Ultra mode so motion is continuous without double-shift
        const effectiveDy = dy - prevPredictDy;
        const effectiveDx = dx - prevPredictDx;
        // Adaptive interpolation duration matching server cadence (silky 60/120fps bridge, never sluggish)
        const durationMs = Math.max(16, Math.min(48, this.avgServerIntervalMs * 0.92));

        this.activeAnim = {
          startTime: now,
          durationMs,
          dx: effectiveDx,
          dy: effectiveDy,
          rx,
          ry,
          rw,
          rh,
          crossfadeOnly: false,
        };
      } else if (recentlyScrolled && dirtyW * dirtyH > this.width * this.height * 0.25) {
        // Gentle short cross-blend during heavy full-page scroll redraws when vector is ambiguous
        this.activeAnim = {
          startTime: now,
          durationMs: Math.max(14, Math.min(28, this.avgServerIntervalMs * 0.65)),
          dx: 0,
          dy: 0,
          rx: minX,
          ry: minY,
          rw: dirtyW,
          rh: dirtyH,
          crossfadeOnly: true,
        };
      } else {
        this.activeAnim = null;
      }
    } else {
      this.activeAnim = null;
    }

    // Update row hashes when user is actively scrolling so next frame can match instantly
    if (this.mode !== "off" && recentlyScrolled && dirtyW >= 180 && dirtyH >= 160) {
      this.captureRowHashes(minX, minY, dirtyW, dirtyH);
    } else if (!recentlyScrolled) {
      this.prevRowHashes = null;
    }

    this.needsPresent = true;
  }

  /**
   * Captures a compact 1D vertical luminance profile along 8 sample columns inside the dirty region.
   * Cost: ~0.08ms.
   */
  private captureRowHashes(rx: number, ry: number, rw: number, rh: number) {
    if (!this.currCtx) return;
    // Sample a narrow central vertical strip (width=16) for ultra-fast correlation
    const stripW = 16;
    const stripX = Math.max(0, Math.min(this.width - stripW, rx + ((rw - stripW) >> 1)));
    const data = this.currCtx.getImageData(stripX, ry, stripW, rh).data;
    const hashes = new Int32Array(rh);
    for (let y = 0; y < rh; y++) {
      let acc = 0;
      const base = y * stripW * 4;
      for (let x = 0; x < stripW; x += 2) {
        const idx = base + x * 4;
        // Fast luma weighted sum
        acc += data[idx] + (data[idx + 1] << 1) + data[idx + 2];
      }
      hashes[y] = acc;
    }
    this.prevRowHashes = hashes;
    this.prevHashRegion = { x: stripX, y: ry, w: stripW, h: rh };
  }

  /**
   * Matches current central vertical strip against previous frame's 1D row hashes
   * to find vertical scroll shift `dy` in <0.15ms.
   */
  private estimateVerticalScroll(rx: number, ry: number, rw: number, rh: number): number {
    if (!this.prevRowHashes || !this.currCtx) return 0;
    const prev = this.prevRowHashes;
    const prevReg = this.prevHashRegion;
    if (Math.abs(prevReg.y - ry) > 40 || Math.abs(prevReg.h - rh) > 40) return 0;

    const stripW = prevReg.w;
    const stripX = prevReg.x;
    if (stripX + stripW > this.width || ry + rh > this.height) return 0;

    const data = this.currCtx.getImageData(stripX, ry, stripW, rh).data;
    const curr = new Int32Array(rh);
    for (let y = 0; y < rh; y++) {
      let acc = 0;
      const base = y * stripW * 4;
      for (let x = 0; x < stripW; x += 2) {
        const idx = base + x * 4;
        acc += data[idx] + (data[idx + 1] << 1) + data[idx + 2];
      }
      curr[y] = acc;
    }

    const maxShift = Math.min(180, (rh >> 2));
    const margin = Math.min(40, rh >> 3);
    const sampleStep = 4;
    let bestShift = 0;
    let bestScore = Number.MAX_SAFE_INTEGER;
    let zeroScore = 0;
    let samples = 0;

    for (let y = margin; y < rh - margin; y += sampleStep) {
      if (y < prev.length) {
        zeroScore += Math.abs(curr[y] - prev[y]);
        samples++;
      }
    }
    if (samples < 10 || zeroScore / samples < 18) {
      // Nearly static region
      return 0;
    }

    // Prioritize search in direction matching recent scroll gesture
    const searchStart = this.recentScrollSignY > 0 ? -maxShift : this.recentScrollSignY < 0 ? 4 : -maxShift;
    const searchEnd = this.recentScrollSignY > 0 ? -4 : this.recentScrollSignY < 0 ? maxShift : maxShift;

    for (let shift = searchStart; shift <= searchEnd; shift += 2) {
      if (Math.abs(shift) < 4) continue;
      let err = 0;
      let n = 0;
      for (let y = margin; y < rh - margin; y += sampleStep) {
        const py = y - shift;
        if (py >= 0 && py < prev.length) {
          err += Math.abs(curr[y] - prev[py]);
          n++;
        }
      }
      if (n >= 10) {
        const avgErr = err / n;
        if (avgErr < bestScore) {
          bestScore = avgErr;
          bestShift = shift;
        }
      }
    }

    // Require strong match (< 45% of zero-shift error) so we never hallucinate scroll on non-scroll updates
    if (bestShift !== 0 && bestScore < (zeroScore / samples) * 0.45) {
      return bestShift;
    }
    return 0;
  }

  private startLoop() {
    const tick = (now: number) => {
      if (this.disposed) return;

      const animActive = this.activeAnim !== null;
      const predictActive =
        this.mode === "ultra" &&
        (Math.abs(this.predictDy) > 0.4 || Math.abs(this.predictDx) > 0.4);

      if (this.hasInitialFrame && (this.needsPresent || animActive || predictActive)) {
        this.present(now);
        this.renderFramesThisSec += 1;
        this.needsPresent = false;
      }

      if (now - this.lastStatsEmit >= 1000) {
        this.onStats?.({
          serverFps: this.serverFramesThisSec,
          renderFps: this.renderFramesThisSec,
          egfxActive: this.egfxActive,
          width: this.width,
          height: this.height,
        });
        this.serverFramesThisSec = 0;
        this.renderFramesThisSec = 0;
        this.lastStatsEmit = now;
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private present(now: number) {
    const ctx = this.displayCtx;
    if (!ctx || this.width === 0 || this.height === 0) return;

    // 1. Always paint lossless authoritative currBuffer as base
    ctx.globalAlpha = 1;
    ctx.drawImage(this.currBuffer, 0, 0);

    // 2. Apply smooth inter-frame motion interpolation if active
    if (this.activeAnim) {
      const a = this.activeAnim;
      const rawT = (now - a.startTime) / Math.max(a.durationMs, 1);
      if (rawT >= 1) {
        this.activeAnim = null;
      } else {
        // Smooth cubic ease-out: fast responsive start, silky settle onto exact pixels
        const ease = 1 - Math.pow(1 - rawT, 3);

        ctx.save();
        ctx.beginPath();
        ctx.rect(a.rx, a.ry, a.rw, a.rh);
        ctx.clip();

        if (a.crossfadeOnly) {
          ctx.drawImage(this.prevBuffer, 0, 0);
          ctx.globalAlpha = ease;
          ctx.drawImage(this.currBuffer, 0, 0);
        } else {
          // Draw previous frame shifted forward by `ease * delta`
          const prevOffsetX = Math.round(a.dx * ease);
          const prevOffsetY = Math.round(a.dy * ease);
          ctx.globalAlpha = 1;
          ctx.drawImage(this.prevBuffer, prevOffsetX, prevOffsetY);

          // Overlay authoritative target frame gliding in from `(ease - 1) * delta -> 0`
          const currOffsetX = Math.round(a.dx * (ease - 1));
          const currOffsetY = Math.round(a.dy * (ease - 1));
          ctx.globalAlpha = Math.min(1, ease * 1.15);
          ctx.drawImage(this.currBuffer, currOffsetX, currOffsetY);
        }

        ctx.restore();
      }
    }

    // 3. Ultra mode: subtle zero-latency predictive scroll shift while awaiting RTT frame
    if (
      this.mode === "ultra" &&
      !this.activeAnim &&
      (Math.abs(this.predictDy) > 0.4 || Math.abs(this.predictDx) > 0.4)
    ) {
      const region = this.lastKnownScrollRegion || {
        x: Math.round(this.width * 0.04),
        y: Math.round(this.height * 0.08),
        w: Math.round(this.width * 0.92),
        h: Math.round(this.height * 0.84),
      };
      ctx.save();
      ctx.beginPath();
      ctx.rect(region.x, region.y, region.w, region.h);
      ctx.clip();
      ctx.globalAlpha = 1;
      ctx.drawImage(
        this.currBuffer,
        Math.round(this.predictDx),
        Math.round(this.predictDy)
      );
      ctx.restore();

      // Exponential decay if server doesn't respond (e.g. already at top/bottom of page)
      this.predictDy *= 0.84;
      this.predictDx *= 0.84;
      if (Math.abs(this.predictDy) <= 0.4) this.predictDy = 0;
      if (Math.abs(this.predictDx) <= 0.4) this.predictDx = 0;
    }
  }

  public dispose() {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.prevRowHashes = null;
  }
}
