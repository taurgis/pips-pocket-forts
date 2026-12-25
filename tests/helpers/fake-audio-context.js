// A Web Audio stand-in for node: it keeps what was made and scheduled, and renders nothing.

function param() {
  const calls = [];
  const note = (name) => (...args) => calls.push([name, ...args]);
  return {
    value: 0, calls,
    setValueAtTime: note('setValueAtTime'), linearRampToValueAtTime: note('linearRampToValueAtTime'),
    exponentialRampToValueAtTime: note('exponentialRampToValueAtTime'), setTargetAtTime: note('setTargetAtTime'),
    cancelScheduledValues: note('cancelScheduledValues'),
  };
}

export function fakeAudioContext({ sampleRate = 11025 } = {}) {
  const ctx = { currentTime: 0, sampleRate, nodes: [], buffersMade: 0, destination: {} };
  const make = (kind) => () => {
    const node = {
      kind, gain: param(), frequency: param(), detune: param(), Q: param(), pan: param(), playbackRate: param(),
      connect() {}, disconnect() {}, start() {}, stop() {},
    };
    ctx.nodes.push(node);
    return node;
  };
  ctx.createGain = make('gain');
  ctx.createOscillator = make('osc');
  ctx.createBiquadFilter = make('filter');
  ctx.createStereoPanner = make('panner');
  ctx.createChannelMerger = make('merger');
  ctx.createConvolver = make('convolver');
  ctx.createBufferSource = make('source');
  ctx.createBuffer = (channels, length, rate) => {
    ctx.buffersMade += 1;
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, sampleRate: rate, getChannelData: (c = 0) => data[c] };
  };
  return ctx;
}
