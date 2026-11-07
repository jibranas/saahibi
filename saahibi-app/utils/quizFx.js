import { createAudioPlayer } from 'expo-audio';

import { isRecitationPlaying } from './audioPlayer';

/**
 * The quiz's small sound cues. Each cue has its own player so a chime can
 * overlap the tail of the previous one, and none of them ever plays over
 * recitation — a word being recited always wins.
 */
const SOURCES = {
  chime: require('../assets/sfx/chime.wav'),
  soft: require('../assets/sfx/soft.wav'),
  round: require('../assets/sfx/round.wav'),
  unlock: require('../assets/sfx/unlock.wav'),
};

const players = new Map();

function playerFor(name) {
  let player = players.get(name);
  if (!player) {
    try {
      player = createAudioPlayer(SOURCES[name]);
      player.volume = 0.6;
      players.set(name, player);
    } catch (e) {
      console.warn('[quiz-fx] player failed:', e?.message || e);
      return null;
    }
  }
  return player;
}

export function playFx(name) {
  if (!SOURCES[name] || isRecitationPlaying()) return;
  const player = playerFor(name);
  if (!player) return;
  try {
    player.seekTo(0);
    player.play();
  } catch {}
}

export const fxCorrect = () => playFx('chime');
export const fxMiss = () => playFx('soft');
export const fxRound = () => playFx('round');
export const fxUnlock = () => playFx('unlock');
