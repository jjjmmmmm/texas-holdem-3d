'use strict';
(function (PK) {
  PK.TRACKS = [
    { id: 'night', name: 'Night on the Docks – Piano', source: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100135' },
    { id: 'forecast', name: 'Local Forecast – Slower', source: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1300011' },
  ];

  PK.TavernAudio = class {
    constructor(sfx, settings) {
      this.sfx = sfx;
      this.settings = settings;
      this.song = PK.TRACKS[settings.song] ? settings.song : 0;
      this.urls = new Map();
      this.track = new Audio();
      this.track.loop = true;
      this.track.preload = 'none';
      this.activated = false;
      this.apply();
    }

    start() {
      this.sfx.ensure();
      if (this.activated) return;
      this.activated = true;
      this.apply();
    }

    get volume() {
      return PK.clamp(Number.isFinite(this.settings.volume) ? this.settings.volume : .34, 0, 1);
    }

    apply() {
      this.sfx.on = this.settings.effects;
      this.track.volume = this.volume;
      if (!this.settings.music || !this.activated) {
        this.track.pause();
        return;
      }
      const song = PK.TRACKS[this.song];
      if (this.current !== song.id) {
        if (!this.urls.has(song.id)) {
          const buffer = PK.decodeBase64(AUDIO_B64[song.id]);
          this.urls.set(song.id, URL.createObjectURL(new Blob([buffer], { type: 'audio/ogg' })));
        }
        this.track.src = this.urls.get(song.id);
        this.current = song.id;
      }
      if (this.track.paused) this.track.play().catch(() => {});
    }

    selectSong(index) {
      if (!PK.TRACKS[index]) return;
      this.song = index;
      this.settings.song = index;
      this.settings.music = true;
      this.apply();
    }

    duck() {
      if (this.track.paused) return;
      this.track.volume = this.volume * .60;
      clearTimeout(this.duckTimer);
      this.duckTimer = setTimeout(() => { this.track.volume = this.volume; }, 580);
    }
  };
})(globalThis.PK);
