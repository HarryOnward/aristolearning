// Runs on the sound thread. Passes the microphone's sound to the page 50 ms at a time.
const PIECE = 800;

class Ears extends AudioWorkletProcessor {
  constructor() {
    super();
    this.held = new Float32Array(PIECE);
    this.n = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.held[this.n++] = channel[i];
        if (this.n === PIECE) {
          this.port.postMessage(this.held.slice());
          this.n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("ears", Ears);
