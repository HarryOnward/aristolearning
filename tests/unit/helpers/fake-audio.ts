/** A sound context that makes no sound, and remembers what each gain was last told to go to. */
export class FakeParam {
  value = 1;
  /** Where it was last told to go. */
  to = 1;
  setTargetAtTime(v: number) {
    this.to = v;
  }
  setValueAtTime(v: number) {
    this.to = v;
  }
  linearRampToValueAtTime(v: number) {
    this.to = v;
  }
  /** The curves it was told to follow: where each began, where it ended, and over how many seconds. */
  curves: { from: number; to: number; over: number }[] = [];
  setValueCurveAtTime(curve: ArrayLike<number> = [], _at = 0, over = 0) {
    this.curves.push({ from: curve[0] ?? NaN, to: curve[curve.length - 1] ?? NaN, over });
  }
  cancelScheduledValues() {}
}

export class FakeNode {
  gain = new FakeParam();
  frequency = new FakeParam();
  Q = new FakeParam();
  pan = new FakeParam();
  threshold = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
  buffer: unknown = null;
  curve: unknown = null;
  type = "";
  loop = false;
  fftSize = 0;
  started = false;
  next: FakeNode[] = [];
  connect(to: FakeNode) {
    this.next.push(to);
    return to;
  }
  start() {
    this.started = true;
  }
  stop() {}
  getFloatTimeDomainData() {}
}

export class FakeContext {
  currentTime = 0;
  state = "suspended";
  destination = new FakeNode();
  gains: FakeNode[] = [];
  sources: FakeNode[] = [];
  private node = () => new FakeNode();
  createGain = () => {
    const g = new FakeNode();
    this.gains.push(g);
    return g;
  };
  createBufferSource = () => {
    const s = new FakeNode();
    this.sources.push(s);
    return s;
  };
  createDynamicsCompressor = this.node;
  createWaveShaper = this.node;
  createConvolver = this.node;
  createAnalyser = this.node;
  createBiquadFilter = this.node;
  createStereoPanner = this.node;
  createMediaElementSource = this.node;
  createBuffer = (_n: number, length: number, rate: number) => ({ duration: length / rate, copyToChannel() {} });
  async resume() {
    this.state = "running";
  }
  async suspend() {
    this.state = "suspended";
  }
}

export class FakeRecording {
  src = "";
  paused = true;
  ended = false;
  onplaying: (() => void) | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  async play() {
    this.paused = false;
    this.onplaying?.();
  }
  pause() {
    this.paused = true;
  }
}
