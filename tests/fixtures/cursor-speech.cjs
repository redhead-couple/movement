// A six-second mono WAV with separated bursts and a silent tail. No codecs,
// microphones, external recordings or network access required.
module.exports = function sampleNarration() {
    const rate=12000,n=rate*6,wav=Buffer.alloc(44+n*2);
    wav.write('RIFF');wav.writeUInt32LE(36+n*2,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
    wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(n*2,40);
    for(let i=0;i<n;i++){
        const t=i/rate;
        if(t<.35||t>5.7||(t>1.4&&t<1.9)||(t>3.4&&t<3.8))continue;
        const level=Math.max(0,Math.sin(t*19)+.4*Math.sin(t*48)+.5);
        wav.writeInt16LE(Math.round(600*level*Math.sin(i*.08)),44+i*2);
    }
    return wav;
};
