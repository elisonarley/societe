/* =====================================================================
 * SOCIÉTÉ AUDIO DSP — Engine Web Audio Surround (Dolby Car / DTS 5.1 / 3D HRTF / Bass LFE)
 * Processamento 100% client-side em 32-bit float com fallback seguro para streams sem CORS
 * ===================================================================== */
(function () {
    'use strict';

    const DSP_PREF_KEY = 'societe_dsp_mode_v1';

    const PRESETS = {
        off: {
            id: 'off',
            label: 'Estéreo',
            short: 'Off',
            gains: [0, 0, 0, 0, 0, 0, 0],
            width: 0,
            haasMs: 0,
            reverbMix: 0,
            reverbSec: 0.2,
            compThresh: -6,
            lfoPan: false
        },
        car: {
            id: 'car',
            label: 'Dolby Car Cabin',
            short: 'Dolby',
            gains: [4.5, 1.8, -0.5, 1.2, 3.2, 2.4, 2.6],
            width: 0.30,
            haasMs: 11,
            reverbMix: 0.08,
            reverbSec: 0.18,
            compThresh: -14,
            lfoPan: false
        },
        dts: {
            id: 'dts',
            label: 'DTS 5.1 Cinema',
            short: 'DTS 5.1',
            gains: [5.5, 2.2, -1.6, 0.8, 2.8, 3.4, 3.8],
            width: 0.55,
            haasMs: 16,
            reverbMix: 0.18,
            reverbSec: 0.52,
            compThresh: -16,
            lfoPan: false
        },
        '3d': {
            id: '3d',
            label: 'Spatial 3D Stage',
            short: '3D',
            gains: [3.5, 1.2, 0, 1.5, 2.5, 3.6, 3.0],
            width: 0.65,
            haasMs: 18,
            reverbMix: 0.16,
            reverbSec: 0.42,
            compThresh: -15,
            lfoPan: true
        },
        bass: {
            id: 'bass',
            label: 'Sub-Bass LFE+',
            short: 'Bass+',
            gains: [7.5, 4.2, -1.0, 0.5, 2.2, 1.8, 1.6],
            width: 0.25,
            haasMs: 9,
            reverbMix: 0.06,
            reverbSec: 0.16,
            compThresh: -18,
            lfoPan: false
        }
    };

    const EQ_BANDS = [
        { freq: 60, type: 'lowshelf', q: 0.7 },
        { freq: 170, type: 'peaking', q: 1.1 },
        { freq: 400, type: 'peaking', q: 1.1 },
        { freq: 1000, type: 'peaking', q: 1.1 },
        { freq: 3000, type: 'peaking', q: 1.1 },
        { freq: 6000, type: 'peaking', q: 1.1 },
        { freq: 12000, type: 'highshelf', q: 0.7 }
    ];

    const KNOWN_CORS_PATTERNS = [
        /^blob:/i,
        /^data:/i,
        /itunes\.apple\.com/i,
        /mzstatic\.com/i,
        /audius/i,
        /somafm\.com/i
    ];

    const corsCache = new Map();

    const AudioSurroundDSP = {
        mode: 'off',
        ctx: null,
        sourceNode: null,
        attachedEl: null,
        filters: [],
        dryGain: null,
        wideGain: null,
        haasDelay: null,
        convolver: null,
        reverbGain: null,
        compressor: null,
        panner: null,
        lfoOsc: null,
        lfoGain: null,
        analyser: null,
        freqBuf: null,

        loadMode() {
            try {
                const saved = localStorage.getItem(DSP_PREF_KEY);
                if (saved && PRESETS[saved]) this.mode = saved;
            } catch {}
            return this.mode;
        },

        saveMode() {
            try {
                localStorage.setItem(DSP_PREF_KEY, this.mode);
            } catch {}
        },

        getPreset(id = this.mode) {
            return PRESETS[id] || PRESETS.off;
        },

        buildImpulseBuffer(ctx, durationSec = 0.4) {
            const rate = ctx.sampleRate || 44100;
            const len = Math.max(256, Math.floor(rate * durationSec));
            const buf = ctx.createBuffer(2, len, rate);
            for (let ch = 0; ch < 2; ch++) {
                const data = buf.getChannelData(ch);
                for (let i = 0; i < len; i++) {
                    const env = Math.pow(1 - i / len, 2.8);
                    data[i] = (Math.random() * 2 - 1) * env * 0.45;
                }
            }
            return buf;
        },

        ensureGraph(audioEl) {
            if (!audioEl) return false;
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return false;

            if (!this.ctx) {
                this.ctx = new Ctx();
            }
            if (this.ctx.state === 'suspended') {
                this.ctx.resume().catch(() => {});
            }
            if (this.attachedEl === audioEl && this.sourceNode) {
                return true;
            }

            const ctx = this.ctx;
            this.attachedEl = audioEl;
            this.sourceNode = ctx.createMediaElementSource(audioEl);

            // Cadeia EQ Paramétrica 7 Bandas em Série
            this.filters = EQ_BANDS.map((b) => {
                const f = ctx.createBiquadFilter();
                f.type = b.type;
                f.frequency.value = b.freq;
                f.Q.value = b.q;
                f.gain.value = 0;
                return f;
            });

            let head = this.sourceNode;
            for (const f of this.filters) {
                head.connect(f);
                head = f;
            }

            // Matrix Mid/Side Widening + Haas Surround Delay
            const splitter = ctx.createChannelSplitter(2);
            const merger = ctx.createChannelMerger(2);
            head.connect(splitter);

            const lDry = ctx.createGain();
            const rDry = ctx.createGain();
            const invL = ctx.createGain();
            const invR = ctx.createGain();
            this.wideGain = ctx.createGain();
            this.haasDelay = ctx.createDelay(0.1);
            this.haasDelay.delayTime.value = 0.012;

            lDry.gain.value = 1;
            rDry.gain.value = 1;
            invL.gain.value = -0.5;
            invR.gain.value = -0.5;
            this.wideGain.gain.value = 0;

            // Direto L/R
            splitter.connect(lDry, 0);
            splitter.connect(rDry, 1);
            lDry.connect(merger, 0, 0);
            rDry.connect(merger, 0, 1);

            // Side diferencial cruzado + atraso psicoacústico Haas
            splitter.connect(this.wideGain, 0);
            splitter.connect(invR, 1);
            invR.connect(this.wideGain);
            this.wideGain.connect(merger, 0, 0);

            const sideRight = ctx.createGain();
            sideRight.gain.value = -1;
            this.wideGain.connect(sideRight);
            sideRight.connect(this.haasDelay);
            this.haasDelay.connect(merger, 0, 1);

            // Convolver Sala Acústica + Wet Gain
            this.convolver = ctx.createConvolver();
            this.convolver.buffer = this.buildImpulseBuffer(ctx, 0.4);
            this.reverbGain = ctx.createGain();
            this.reverbGain.gain.value = 0;
            this.dryGain = ctx.createGain();
            this.dryGain.gain.value = 1;

            merger.connect(this.dryGain);
            merger.connect(this.convolver);
            this.convolver.connect(this.reverbGain);

            // Panner espacial suave para preset 3D
            this.panner = ctx.createStereoPanner();
            this.panner.pan.value = 0;
            this.lfoOsc = ctx.createOscillator();
            this.lfoGain = ctx.createGain();
            this.lfoOsc.frequency.value = 0.14;
            this.lfoGain.gain.value = 0;
            this.lfoOsc.connect(this.lfoGain);
            this.lfoGain.connect(this.panner.pan);
            this.lfoOsc.start();

            // Compressor Master (evita clipping com Bass Boost)
            this.compressor = ctx.createDynamicsCompressor();
            this.compressor.threshold.value = -14;
            this.compressor.knee.value = 12;
            this.compressor.ratio.value = 4;
            this.compressor.attack.value = 0.003;
            this.compressor.release.value = 0.18;

            // Analyser FFT Real para o Visualizador Winamp
            this.analyser = ctx.createAnalyser();
            this.analyser.fftSize = 64;
            this.analyser.smoothingTimeConstant = 0.78;
            this.freqBuf = new Uint8Array(this.analyser.frequencyBinCount);

            this.dryGain.connect(this.panner);
            this.reverbGain.connect(this.panner);
            this.panner.connect(this.compressor);
            this.compressor.connect(this.analyser);
            this.analyser.connect(ctx.destination);

            this.applyPreset(this.mode);
            return true;
        },

        applyPreset(modeId = this.mode) {
            const p = this.getPreset(modeId);
            this.mode = p.id;
            this.saveMode();
            if (!this.ctx || !this.filters.length) return;

            const t = this.ctx.currentTime;
            this.filters.forEach((f, idx) => {
                f.gain.setTargetAtTime(p.gains[idx] || 0, t, 0.03);
            });
            if (this.wideGain) this.wideGain.gain.setTargetAtTime(p.width || 0, t, 0.04);
            if (this.haasDelay) this.haasDelay.delayTime.setTargetAtTime((p.haasMs || 0) / 1000, t, 0.04);
            if (this.reverbGain) this.reverbGain.gain.setTargetAtTime(p.reverbMix || 0, t, 0.05);
            if (this.convolver && p.reverbSec > 0 && this._lastRevSec !== p.reverbSec) {
                this._lastRevSec = p.reverbSec;
                this.convolver.buffer = this.buildImpulseBuffer(this.ctx, p.reverbSec);
            }
            if (this.compressor) {
                this.compressor.threshold.setTargetAtTime(p.compThresh || -10, t, 0.04);
            }
            if (this.lfoGain) {
                this.lfoGain.gain.setTargetAtTime(p.lfoPan ? 0.28 : 0, t, 0.08);
            }
        },

        async canUseCors(url) {
            if (!url) return false;
            try {
                if (url.startsWith(window.location.origin) || KNOWN_CORS_PATTERNS.some((rx) => rx.test(url))) {
                    return true;
                }
                if (corsCache.has(url)) return corsCache.get(url);
                const res = await fetch(url, { method: 'HEAD', mode: 'cors', signal: AbortSignal.timeout(1300) });
                const ok = Boolean(res.ok || res.type === 'cors');
                corsCache.set(url, ok);
                return ok;
            } catch {
                corsCache.set(url, false);
                return false;
            }
        },

        markCorsBlocked(url) {
            if (url) corsCache.set(url, false);
        },

        getSpectrumBars(count = 22) {
            if (!this.analyser || !this.freqBuf || this.mode === 'off') return null;
            this.analyser.getByteFrequencyData(this.freqBuf);
            let sum = 0;
            for (let i = 0; i < this.freqBuf.length; i++) sum += this.freqBuf[i];
            if (sum < 8) return null; // Stream silencioso / sem CORS
            const out = new Array(count);
            for (let i = 0; i < count; i++) {
                const bin = Math.min(this.freqBuf.length - 1, Math.floor((i / count) * (this.freqBuf.length * 0.85)));
                out[i] = this.freqBuf[bin] / 255;
            }
            return out;
        },

        nextPresetId() {
            const keys = ['off', 'car', 'dts', '3d', 'bass'];
            return keys[(keys.indexOf(this.mode) + 1) % keys.length];
        }
    };

    AudioSurroundDSP.loadMode();
    window.AudioSurroundDSP = AudioSurroundDSP;
})();
