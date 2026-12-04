// Character ramps — dark → bright ordering, indexed linearly by brightness.
// Conventions follow the ascii-shader-tsx (Codeptor/Glyph) + neethanwu/ascii-art
// skill references: space is darkest, last char is brightest.

export const CHARSETS = {
  standard: ' .:-=+*#%@',
  blocks: ' ░▒▓█',
  minimal: ' ·░█',
  binary: ' .01',
  detailed:
    " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  letters: ' ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  symbols: ' !@#$%^&*()+-=[]{}|;:,.<>?/',
  braille: ' ⠁⠉⠋⠛⠟⠿⡿⣿',
  katakana: ' ・ｦｧｨｩｪｫｬｭｮｯｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ',
  runes: ' ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ',
  dots: ' ∙·•●',
  shades: ' ░▒▒▓▓█',
  misc: ' ▪◦°˚▒▓█',
};

export function charsetList() {
  return Object.keys(CHARSETS);
}

// Map a normalized brightness [0,1] to a character index in `ramp`.
export function rampIndex(bright, len) {
  const b = bright <= 0 ? 0 : bright >= 1 ? 1 : bright;
  return Math.min(len - 1, Math.floor(b * len));
}

export function rampChar(bright, ramp) {
  return ramp[rampIndex(bright, ramp.length)];
}
